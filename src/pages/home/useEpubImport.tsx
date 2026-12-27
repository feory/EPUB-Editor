import { Suspense, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AxiosError } from 'axios';
import { BusyOverlay } from '../../components/BusyOverlay';
import ErrorBoundary from '../../components/ErrorBoundary';
import { ebooksApi, type Ebook } from '../../api/ebooks-api';
import { useNotification } from '../../context/NotificationContext';
import { DEFAULT_CSS } from '../../context/StyleContext';
import type { EpubClassInfo } from '../../services/import/epub-legacy';
import type { BookMap, LineBreakSummary } from '../../services/indesign/commands';
import type { Endnotes } from '../../services/indesign/endnotes';
import { EpubMappingModal, IndesignImportModal } from './importModals';
import { conflictMessage, forgetEbookCache } from './newEbook';

/** Importação EPUB 2.0 e InDesign. `element` (seletores de ficheiro, janelas e véu) tem de estar na página que usa o hook. */
export function useEpubImport() {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const { showNotification } = useNotification();

    // Importar EPUB → cria ebook Em Progresso + metadados do OPF + conteúdo/imagens, e abre o editor.
    const epubInputRef = useRef<HTMLInputElement>(null);
    const [scanningEpub, setScanningEpub] = useState(false);
    const [epubMapping, setEpubMapping] = useState<{ file: File; classes: EpubClassInfo[]; into?: string } | null>(null);
    const [importStep, setImportStep] = useState<string | null>(null); // etapa em curso, mostrada no véu
    const importEpubMutation = useMutation({
        // `into`: livro da plataforma antiga que já existe; passa a Em Progresso só depois de o conteúdo estar gravado.
        mutationFn: async ({ file, mapping, into }: { file: File; mapping?: Record<string, string>; into?: string }) => {
            const { importEpub } = await import('../../services/import/import-epub');
            const isbn = await importEpub(file, mapping, ebooksApi, setImportStep, into);
            if (into) await ebooksApi.updateStatus(into, 'in_progress');
            return isbn;
        },
        onSuccess: (isbn) => { forgetEbookCache(queryClient, isbn); queryClient.invalidateQueries({ queryKey: ['ebooks'] }); queryClient.invalidateQueries({ queryKey: ['activity-log'] }); navigate(`/work/${isbn}`); },
        onError: (e: AxiosError<{ error: string }>) => { showNotification('error', conflictMessage(e) ?? 'Erro ao importar o EPUB.', 6000); },
    });
    // Importação InDesign: analisa o EPUB (mapa de estilos sugerido) → modal de revisão → optimiza para os
    // estilos do editor (src/services/indesign) → verifica contra o original → importa como EPUB normal.
    // A mesma lógica corre na CLI do skill .claude/skills/epub-indesign.
    const indesignInputRef = useRef<HTMLInputElement>(null);
    const [indesign, setIndesign] = useState<{ file: File; bytes: Uint8Array; map: BookMap; lineBreaks: LineBreakSummary[]; endnotes: Endnotes | null } | null>(null);
    const [indesignBusy, setIndesignBusy] = useState(false);
    const handleImportIndesign = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        setIndesignBusy(true);
        setImportStep('A analisar o EPUB do InDesign…');
        try {
            const bytes = new Uint8Array(await file.arrayBuffer());
            const { analyzeBook } = await import('../../services/indesign/commands');
            const { default: baseStyles } = await import('../../services/indesign/estilos-base.json');
            const { map, alreadyOptimized, lineBreaks, endnotes } = await analyzeBook(bytes, { baseStyles });
            // já no formato da app (ex. ficheiro de optimizados/): nada a decidir nem a optimizar → importa direto
            if (alreadyOptimized) {
                showNotification('success', 'EPUB já optimizado — importado sem alterações.', 4000);
                importEpubMutation.mutate({ file });
                return;
            }
            setIndesign({ file, bytes, map, lineBreaks, endnotes });
        } catch {
            showNotification('error', 'Não foi possível ler o EPUB do InDesign.');
        } finally {
            setIndesignBusy(false);
        }
    };
    const confirmIndesign = async (map: BookMap, force: boolean, joinLineBreaks: boolean, moveEndnotes: boolean) => {
        if (!indesign) return;
        setIndesignBusy(true);
        setImportStep('A optimizar para os estilos do editor…');
        try {
            const { optimizeBook } = await import('../../services/indesign/commands');
            const { editorExportCss } = await import('../../services/indesign/editor');
            // Política (o que bloqueia / o que só avisa) vive em optimizeBook — igual à CLI.
            const { bytes, problems, warnings } = await optimizeBook(indesign.bytes, map, editorExportCss(DEFAULT_CSS), { joinLineBreaks, moveEndnotes });
            const listed = problems.map(p => p.message).join(' · ');
            if (problems.length && !force) {
                showNotification('error', `Importação InDesign bloqueada: ${listed}`, 10000);
                return;
            }
            // "Importação forçada" (checkbox do modal): importa, mas deixa o aviso do que falhou
            if (problems.length) showNotification('error', `Importado com erros na verificação: ${listed}`, 10000);
            if (warnings.length) showNotification('success', `Optimizado com ${warnings.map(w => w.message).join(' · ')}.`, 6000);
            const file = new File([bytes as Uint8Array<ArrayBuffer>], indesign.file.name, { type: 'application/epub+zip' });
            setIndesign(null);
            importEpubMutation.mutate({ file });
        } catch {
            showNotification('error', 'Erro ao optimizar o EPUB do InDesign.');
        } finally {
            setIndesignBusy(false);
        }
    };
    // EPUB antigo → abre modal de mapeamento de classes; EPUB da app → importa direto.
    const handleImportEpub = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) await startEpubImport(file);
    };
    const startEpubImport = async (file: File, into?: string) => {
        setScanningEpub(true);
        setImportStep('A analisar o EPUB…');
        try {
            const { scanEpubClasses } = await import('../../services/import/epub-importer');
            const { legacy, classes } = await scanEpubClasses(file);
            if (legacy && classes.length) setEpubMapping({ file, classes, into });
            else importEpubMutation.mutate({ file, into });
        } catch {
            importEpubMutation.mutate({ file, into }); // scan falhou → best-effort direto
        } finally {
            setScanningEpub(false);
        }
    };
    // Livro da plataforma antiga (só o ficheiro): o EPUB dele segue o caminho da Importação EPUB 2.0, para o mesmo registo.
    const importLegacyEbook = async ({ ebook_isbn: isbn }: Ebook) => {
        setScanningEpub(true);
        setImportStep('A abrir o EPUB…');
        try {
            const { data } = await ebooksApi.getEpub(isbn);
            await startEpubImport(new File([data], `${isbn}.epub`, { type: 'application/epub+zip' }), isbn);
        } catch {
            showNotification('error', 'Não foi possível abrir o EPUB deste livro.');
        } finally {
            setScanningEpub(false);
        }
    };

    const busy = importEpubMutation.isPending || scanningEpub || indesignBusy;
    const element = (
        <>
            <input type="file" accept=".epub" hidden ref={epubInputRef} onChange={handleImportEpub} />
            <input type="file" accept=".epub" hidden ref={indesignInputRef} onChange={handleImportIndesign} />

            {busy && (
                <BusyOverlay fixed message={importStep ?? 'A importar e processar o EPUB…'} detail="Não feches esta página até terminar." />
            )}

            <ErrorBoundary><Suspense fallback={<BusyOverlay fixed message="A abrir…" />}>
            {indesign && (
                <IndesignImportModal
                    fileName={indesign.file.name}
                    map={indesign.map}
                    lineBreaks={indesign.lineBreaks}
                    endnotes={indesign.endnotes}
                    pending={indesignBusy}
                    onConfirm={confirmIndesign}
                    onClose={() => setIndesign(null)}
                />
            )}
            {epubMapping && (
                <EpubMappingModal
                    fileName={epubMapping.file.name}
                    classes={epubMapping.classes}
                    onClose={() => setEpubMapping(null)}
                    onConfirm={(mapping) => { importEpubMutation.mutate({ file: epubMapping.file, mapping, into: epubMapping.into }); setEpubMapping(null); }}
                />
            )}
            </Suspense></ErrorBoundary>
        </>
    );

    return {
        element,
        busy,
        importing: importEpubMutation.isPending,
        pickEpub: () => epubInputRef.current?.click(),
        pickIndesign: () => indesignInputRef.current?.click(),
        importFile: (file: File) => importEpubMutation.mutate({ file }),
        importLegacyEbook,
    };
}

import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Loader2, Search, X, Trash2 } from 'lucide-react';
import { BusyOverlay } from '../components/BusyOverlay';
import { useAuth } from '../context/AuthContext';
import { ebooksApi } from '../api/ebooks-api';
import type { Ebook } from '../api/ebooks-api';
import type { AxiosError } from 'axios';
import { useNotification } from '../context/NotificationContext';
import { scanEpubClasses } from '../services/import/epub-importer';
import { importEpub } from '../services/import/import-epub';
import type { EpubClassInfo } from '../services/import/epub-importer';
import { MetadataModal } from './work/modals/MetadataModal';
import { CreateEbookModal } from './home/CreateEbookModal';
import { CoverModal } from './home/CoverModal';
import { TrashModal } from './home/TrashModal';
import { ShareModal } from './home/ShareModal';
import { InProgressTable } from './home/InProgressTable';
import { CompletedTable } from './home/CompletedTable';
import { EbookGrid } from './home/EbookGrid';
import { UserMenu } from './home/UserMenu';
import { labelOf } from '../utils/person';
import { NotificationsBell } from './home/NotificationsBell';
import { AccountModal } from './home/AccountModal';
import { EpubMappingModal } from './EpubMappingModal';
import { IndesignImportModal } from './IndesignImportModal';
import { IndesignAssistantPanel } from './indesign-ai/IndesignAssistantPanel';
import { AiLauncher } from './work/components/AiLauncher';
import { analyzeBook, optimizeBook, type BookMap, type LineBreakSummary } from '../services/indesign/commands';
import type { Endnotes } from '../services/indesign/endnotes';
import { editorExportCss } from '../services/indesign/editor';
import baseStyles from '../services/indesign/estilos-base.json';
import { DEFAULT_CSS } from '../context/StyleContext';

type ViewMode = 'table' | 'grid';

export function HomePage() {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const { showNotification } = useNotification();
    const { user: currentUser, logout, setUser } = useAuth();

    const handleLogout = async () => {
        await logout();
        navigate('/login');
    };

    const [isModalOpen, setIsModalOpen] = useState(false);
    const [showMetadataModal, setShowMetadataModal] = useState(false);
    const [selectedEbook, setSelectedEbook] = useState<Ebook | null>(null);
    const [showCoverModal, setShowCoverModal] = useState(false);
    const [coverUrl, setCoverUrl] = useState<string | null>(null);
    const [cropImageUrl, setCropImageUrl] = useState<string | null>(null);
    const [trashOpen, setTrashOpen] = useState(false);
    const [sharingEbook, setSharingEbook] = useState<Ebook | null>(null);
    const [showAccount, setShowAccount] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [ownerFilter, setOwnerFilter] = useState<'all' | 'mine' | 'others'>('all');
    const [searchOpen, setSearchOpen] = useState(false);
    const searchRef = useRef<HTMLDivElement>(null);

    // Clicar fora colapsa a pesquisa (só quando vazia — não destrói um filtro ativo)
    useEffect(() => {
        if (!searchOpen) return;
        const onDown = (e: MouseEvent) => {
            if (searchRef.current && !searchRef.current.contains(e.target as Node) && !searchQuery) {
                setSearchOpen(false);
            }
        };
        document.addEventListener('mousedown', onDown);
        return () => document.removeEventListener('mousedown', onDown);
    }, [searchOpen, searchQuery]);
    const [coverVersions, setCoverVersions] = useState<Record<string, number>>({});
    const [viewMode, setViewMode] = useState<ViewMode>(() => {
        const saved = localStorage.getItem('epub-view-mode');
        return saved === 'grid' ? 'grid' : 'table';
    });
    const [activeTab, setActiveTab] = useState<'in_progress' | 'completed'>('in_progress');

    useEffect(() => {
        localStorage.setItem('epub-view-mode', viewMode);
    }, [viewMode]);

    useEffect(() => {
        if (!showCoverModal) return;
        // Cleanup ao fechar: revoga os blob URLs (recurso do browser, não estado derivado).
        return () => {
            setCoverUrl(prev => { if (prev) URL.revokeObjectURL(prev); return null; });
            setCropImageUrl(prev => { if (prev) URL.revokeObjectURL(prev); return null; });
        };
    }, [showCoverModal]);

    const { data: ebooks = [], isLoading: loading } = useQuery({
        queryKey: ['ebooks'],
        queryFn: async () => (await ebooksApi.getAll()).data.data,
    });
    const { data: trashEbooks = [] } = useQuery({
        queryKey: ['trash'],
        queryFn: async () => (await ebooksApi.getTrash()).data.data,
    });

    const updateMetadataMutation = useMutation({
        mutationFn: ({ isbn, data }: { isbn: string; data: Partial<Ebook> }) => ebooksApi.updateMetadata(isbn, data),
        onSuccess: (_data, variables) => { queryClient.invalidateQueries({ queryKey: ['ebooks'] }); queryClient.invalidateQueries({ queryKey: ['ebook', variables.isbn] }); setShowMetadataModal(false); showNotification('success', 'Metadados atualizados!'); },
        onError: () => { showNotification('error', 'Erro ao atualizar metadados.'); },
    });
    // Ebook acabado de criar (novo ou importado) com o ISBN de um que foi apagado nesta sessão: o cache
    // desse ISBN (conteúdo com staleTime: Infinity, histórico…) é do ebook antigo — o editor mostrava-o e
    // gravava-o por cima da importação nova. Esquecer tudo o que é deste ISBN antes de abrir o editor.
    const forgetEbookCache = (isbn: string) => queryClient.removeQueries({ predicate: q => q.queryKey[1] === isbn });
    const createEbookMutation = useMutation({
        mutationFn: (data: Omit<Ebook, 'status'>) => ebooksApi.create(data),
        onSuccess: (_, variables) => { forgetEbookCache(variables.ebook_isbn); queryClient.invalidateQueries({ queryKey: ['ebooks'] }); queryClient.invalidateQueries({ queryKey: ['activity-log'] }); setIsModalOpen(false); navigate(`/work/${variables.ebook_isbn}`); },
        onError: () => { showNotification('error', 'Erro ao criar ebook. Verifique se o ISBN já existe.'); },
    });

    // Importar EPUB → cria ebook Em Progresso + metadados do OPF + conteúdo/imagens, e abre o editor.
    const epubInputRef = useRef<HTMLInputElement>(null);
    const [scanningEpub, setScanningEpub] = useState(false);
    const [epubMapping, setEpubMapping] = useState<{ file: File; classes: EpubClassInfo[] } | null>(null);
    const [importStep, setImportStep] = useState<string | null>(null); // etapa em curso, mostrada no véu
    const importEpubMutation = useMutation({
        mutationFn: ({ file, mapping }: { file: File; mapping?: Record<string, string> }) => importEpub(file, mapping, ebooksApi, setImportStep),
        onSuccess: (isbn) => { forgetEbookCache(isbn); queryClient.invalidateQueries({ queryKey: ['ebooks'] }); queryClient.invalidateQueries({ queryKey: ['activity-log'] }); navigate(`/work/${isbn}`); },
        onError: (e: AxiosError) => { showNotification('error', e?.response?.status === 409 ? 'Já existe um ebook com este ISBN.' : 'Erro ao importar o EPUB.'); },
    });
    // Importação InDesign: analisa o EPUB (mapa de estilos sugerido) → modal de revisão → optimiza para os
    // estilos do editor (src/services/indesign) → verifica contra o original → importa como EPUB normal.
    // A mesma lógica corre na CLI do skill .claude/skills/epub-indesign.
    const indesignInputRef = useRef<HTMLInputElement>(null);
    const [indesign, setIndesign] = useState<{ file: File; bytes: Uint8Array; map: BookMap; lineBreaks: LineBreakSummary[]; endnotes: Endnotes | null } | null>(null);
    const [indesignBusy, setIndesignBusy] = useState(false);
    const [indesignAi, setIndesignAi] = useState(false); // o mesmo fluxo, em conversa com o assistente (pages/indesign-ai/), pelo botão do Bruno
    const handleImportIndesign = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        setIndesignBusy(true);
        setImportStep('A analisar o EPUB do InDesign…');
        try {
            const bytes = new Uint8Array(await file.arrayBuffer());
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
        if (!file) return;
        setScanningEpub(true);
        setImportStep('A analisar o EPUB…');
        try {
            const { legacy, classes } = await scanEpubClasses(file);
            if (legacy && classes.length) setEpubMapping({ file, classes });
            else importEpubMutation.mutate({ file });
        } catch {
            importEpubMutation.mutate({ file }); // scan falhou → best-effort direto
        } finally {
            setScanningEpub(false);
        }
    };
    const updateStatusMutation = useMutation({
        mutationFn: ({ isbn, status }: { isbn: string; status: Ebook['status']; title: string }) => ebooksApi.updateStatus(isbn, status),
        onSuccess: (_, variables) => {
            queryClient.invalidateQueries({ queryKey: ['ebooks'] });
            queryClient.invalidateQueries({ queryKey: ['ebook', variables.isbn] });
            queryClient.invalidateQueries({ queryKey: ['activity-log'] });
            if (variables.status === 'completed') showNotification('success', `Ebook ${variables.title} concluído!`, 3000);
            else showNotification('success', `Ebook ${variables.title} reaberto.`, 3000);
        },
    });
    const uploadCoverMutation = useMutation({
        mutationFn: ({ isbn, data }: { isbn: string; data: FormData }) => ebooksApi.uploadCover(isbn, data),
        onSuccess: (_, variables) => {
            setCoverVersions(prev => ({ ...prev, [variables.isbn]: Date.now() }));
            queryClient.invalidateQueries({ queryKey: ['ebooks'] });
            showNotification('success', 'Capa atualizada!');
        },
        onError: () => { showNotification('error', 'Erro ao carregar capa.'); },
    });
    const deleteCoverMutation = useMutation({
        mutationFn: (isbn: string) => ebooksApi.deleteCover(isbn),
        onSuccess: (_, isbn) => {
            setCoverVersions(prev => ({ ...prev, [isbn]: Date.now() }));
            queryClient.invalidateQueries({ queryKey: ['ebooks'] });
            showNotification('success', 'Capa removida.');
        },
        onError: () => { showNotification('error', 'Erro ao remover capa.'); },
    });
    const deleteEbookMutation = useMutation({
        mutationFn: (vars: { isbn: string; title: string }) => ebooksApi.deleteEbook(vars.isbn),
        onSuccess: (_data, vars) => { queryClient.invalidateQueries({ queryKey: ['ebooks'] }); queryClient.invalidateQueries({ queryKey: ['trash'] }); queryClient.invalidateQueries({ queryKey: ['activity-log'] }); showNotification('success', `Ebook ${vars.title} movido para a reciclagem.`, 3000); },
        onError: () => { showNotification('error', 'Erro ao eliminar o registo.'); },
    });
    // Ebook partilhado comigo (não sou o dono nem admin): "eliminar" = sair da partilha.
    const isSharedWithMe = (ebook: Ebook) => !!ebook.access?.leave;
    const ownerLabel = (ebook: Ebook): string | null => {
        const relation = ebook.access?.relation;
        if (!relation || relation === 'owner') return null;
        const who = labelOf(ebook.owner_name, ebook.owner_email, 'outro utilizador');
        return relation === 'admin' ? `De ${who}` : `Partilhado por ${who}`;
    };
    const leaveShareMutation = useMutation({
        mutationFn: (vars: { isbn: string; title: string }) => ebooksApi.unshareEbook(vars.isbn, currentUser!.id),
        onSuccess: (_data, vars) => { queryClient.invalidateQueries({ queryKey: ['ebooks'] }); showNotification('success', `Partilha de ${vars.title} removida.`, 3000); },
        onError: () => { showNotification('error', 'Erro ao remover a partilha.'); },
    });
    const removeEbook = (isbn: string) => {
        const ebook = inProgressEbooks.find(e => e.ebook_isbn === isbn);
        const vars = { isbn, title: ebook?.title || '' };
        if (ebook && isSharedWithMe(ebook)) leaveShareMutation.mutate(vars); else deleteEbookMutation.mutate(vars);
    };
    const restoreEbookMutation = useMutation({
        mutationFn: (vars: { isbn: string; title: string }) => ebooksApi.restoreEbook(vars.isbn),
        onSuccess: (_data, vars) => { queryClient.invalidateQueries({ queryKey: ['ebooks'] }); queryClient.invalidateQueries({ queryKey: ['trash'] }); showNotification('success', `Ebook ${vars.title} restaurado.`, 3000); },
        onError: () => { showNotification('error', 'Erro ao restaurar o registo.'); },
    });
    const permanentDeleteMutation = useMutation({
        mutationFn: (isbn: string) => ebooksApi.permanentDelete(isbn),
        onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['trash'] }); queryClient.invalidateQueries({ queryKey: ['activity-log'] }); showNotification('success', 'Ebook eliminado.', 3000); },
        onError: () => { showNotification('error', 'Erro ao eliminar permanentemente.'); },
    });
    const permanentDeleteAllMutation = useMutation({
        mutationFn: (isbns: string[]) => Promise.all(isbns.map((isbn) => ebooksApi.permanentDelete(isbn))),
        onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['trash'] }); queryClient.invalidateQueries({ queryKey: ['activity-log'] }); showNotification('success', 'Reciclagem esvaziada.', 3000); },
        onError: () => { showNotification('error', 'Erro ao esvaziar a reciclagem.'); },
    });
    const toggleStatus = (e: React.MouseEvent, ebook: Ebook) => {
        e.stopPropagation();
        const newStatus = ebook.status === 'in_progress' ? 'completed' : 'in_progress';
        updateStatusMutation.mutate({ isbn: ebook.ebook_isbn, status: newStatus, title: ebook.title });
    };

    const openShareModal = (e: React.MouseEvent, ebook: Ebook) => {
        e.stopPropagation();
        setSharingEbook(ebook);
    };

    const openCoverModal = async (e: React.MouseEvent, ebook: Ebook) => {
        e.stopPropagation();
        setSelectedEbook(ebook);
        setCoverUrl(null);
        setShowCoverModal(true);
        try {
            const res = await ebooksApi.getCover(ebook.ebook_isbn);
            setCoverUrl(prev => { if (prev) URL.revokeObjectURL(prev); return URL.createObjectURL(res.data); });
        } catch { /* no cover */ }
    };

    const handleCoverUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file || !selectedEbook) return;
        event.target.value = '';
        if (file.type === 'application/pdf') {
            try {
                const pdfjsLib = await import('pdfjs-dist');
                pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.mjs', import.meta.url).toString();
                const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
                const page = await pdf.getPage(1);
                const viewport = page.getViewport({ scale: 2 });
                const canvas = document.createElement('canvas');
                canvas.width = viewport.width; canvas.height = viewport.height;
                const ctx = canvas.getContext('2d');
                if (!ctx) return;
                await page.render({ canvas, canvasContext: ctx, viewport }).promise;
                canvas.toBlob((blob) => { if (blob) setCropImageUrl(prev => { if (prev) URL.revokeObjectURL(prev); return URL.createObjectURL(blob); }); }, 'image/jpeg', 0.95);
            } catch (error) { console.error('Error rendering PDF:', error); showNotification('error', 'Erro ao processar o PDF.'); }
        } else {
            setCropImageUrl(prev => { if (prev) URL.revokeObjectURL(prev); return URL.createObjectURL(file); });
        }
    };

    const handleCropSave = (croppedBlob: Blob) => {
        if (!selectedEbook) return;
        setCoverUrl(prev => { if (prev) URL.revokeObjectURL(prev); return URL.createObjectURL(croppedBlob); });
        setCropImageUrl(prev => { if (prev) URL.revokeObjectURL(prev); return null; });
        const fd = new FormData();
        fd.append('cover', croppedBlob, 'cover.jpg');
        uploadCoverMutation.mutate({ isbn: selectedEbook.ebook_isbn, data: fd });
    };

    const handleRemoveCover = () => {
        if (!selectedEbook) return;
        setCoverUrl(prev => { if (prev) URL.revokeObjectURL(prev); return null; });
        deleteCoverMutation.mutate(selectedEbook.ebook_isbn);
    };

    const handleDownloadEpub = async (isbn: string) => {
        try {
            const res = await ebooksApi.getEpub(isbn);
            const url = URL.createObjectURL(res.data);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${isbn}.epub`;
            a.click();
            URL.revokeObjectURL(url);
        } catch {
            showNotification('error', 'Sem EPUB disponível para descarregar.');
        }
    };

    const generateAutoCover = async () => {
        if (!selectedEbook) return;
        const canvas = document.createElement('canvas');
        canvas.width = 600; canvas.height = 800;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.fillStyle = '#475569'; ctx.fillRect(0, 0, 600, 800);
        ctx.strokeStyle = 'rgba(255,255,255,0.1)'; ctx.lineWidth = 2;
        for (let i = 0; i < 800; i += 40) { ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(600, i + 200); ctx.stroke(); }
        ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.font = 'bold 48px Inter, sans-serif';
        const words = selectedEbook.title.split(' ');
        let line = '', y = 300;
        for (let n = 0; n < words.length; n++) {
            const testLine = line + words[n] + ' ';
            if (ctx.measureText(testLine).width > 500 && n > 0) { ctx.fillText(line, 300, y); line = words[n] + ' '; y += 60; } else { line = testLine; }
        }
        ctx.fillText(line, 300, y); ctx.font = 'italic 32px Inter, sans-serif'; ctx.fillText(selectedEbook.author, 300, y + 100);
        canvas.toBlob(async (blob) => {
            if (!blob) return;
            setCoverUrl(prev => { if (prev) URL.revokeObjectURL(prev); return URL.createObjectURL(blob); });
            const fd = new FormData(); fd.append('cover', blob, 'cover.jpg');
            uploadCoverMutation.mutate({ isbn: selectedEbook.ebook_isbn, data: fd });
        }, 'image/jpeg');
    };

    const isMine = (e: Ebook) => e.access?.relation === 'owner';
    const hasOthers = ebooks.some(e => !isMine(e));
    const ownedEbooks = ownerFilter === 'all' ? ebooks : ebooks.filter(e => isMine(e) === (ownerFilter === 'mine'));
    const filteredEbooks = searchQuery.trim()
        ? ownedEbooks.filter(e => {
            const q = searchQuery.toLowerCase();
            return e.ebook_isbn.toLowerCase().includes(q) || e.title.toLowerCase().includes(q) || e.author.toLowerCase().includes(q);
          })
        : ownedEbooks;

    const inProgressEbooks = filteredEbooks.filter(e => e.status !== 'completed');
    const completedEbooks = filteredEbooks.filter(e => e.status === 'completed');

    const searchControl = searchOpen ? (
        <div ref={searchRef} className="relative w-64 animate-in fade-in slide-in-from-right-2 duration-200">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input type="text" autoFocus placeholder="ISBN, título ou autor..." aria-label="Pesquisar por ISBN, título ou autor" value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                onKeyDown={e => { if (e.key === 'Escape') { setSearchQuery(''); setSearchOpen(false); } }}
                className="w-full pl-9 pr-8 h-9 rounded-lg border border-border bg-slate-50 focus:bg-white focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none text-sm transition-all normal-case font-normal"
            />
            <button onClick={() => { setSearchQuery(''); setSearchOpen(false); }} aria-label="Limpar pesquisa" className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-600 transition-colors">
                <X size={14} />
            </button>
        </div>
    ) : (
        <button onClick={() => setSearchOpen(true)} className="inline-flex items-center justify-center w-9 h-9 rounded-lg hover:bg-slate-200 text-text-muted transition-all" title="Pesquisar">
            <Search size={16} />
        </button>
    );

    return (
        <div className="flex flex-col min-h-screen bg-bg-color">
            <nav className="sticky top-0 z-50 bg-surface border-b border-border shadow-sm">
                <div className="max-w-7xl w-full mx-auto px-6 py-3 flex justify-between items-center gap-6">
                    <button type="button" className="flex items-center gap-2 font-bold text-xl text-slate-700 select-none min-w-[200px]" onClick={() => navigate('/')}>
                        <h1>Epub Manager</h1>
                    </button>
                    <div className="flex items-center gap-2">
                        <input type="file" accept=".epub" hidden ref={epubInputRef} onChange={handleImportEpub} />
                        <input type="file" accept=".epub" hidden ref={indesignInputRef} onChange={handleImportIndesign} />

                        <button className="inline-flex items-center justify-center gap-2 bg-slate-100 hover:bg-slate-200 text-slate-600 px-5 h-10 rounded-lg font-semibold text-sm transition-all shadow-sm" onClick={() => setIsModalOpen(true)}>
                            <Plus className="w-4.5 h-4.5" />
                            <span>Novo Ebook</span>
                        </button>

                        {currentUser && <NotificationsBell onOpenEbook={(isbn) => navigate(`/work/${isbn}`)} />}

                        {currentUser && (
                            <UserMenu
                                user={currentUser}
                                viewMode={viewMode}
                                onViewModeChange={setViewMode}
                                onLogout={handleLogout}
                                onOpenAccount={() => setShowAccount(true)}
                                onNavigateDocs={() => navigate('/documentacao')}
                                onNavigatePanel={() => navigate('/painel')}
                                onImportEpub={() => epubInputRef.current?.click()}
                                onImportIndesign={() => indesignInputRef.current?.click()}
                                importPending={importEpubMutation.isPending || scanningEpub || indesignBusy}
                            />
                        )}
                    </div>
                </div>
            </nav>

            <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-10 flex flex-col">
                {loading ? (
                    <div className="flex flex-col items-center justify-center py-20 gap-4 text-text-muted">
                        <Loader2 className="animate-spin" size={40} />
                        <p className="font-medium">A carregar os teus ebooks...</p>
                    </div>
                ) : ebooks.length === 0 && trashEbooks.length === 0 ? (
                    <div className="flex-1 bg-surface rounded-2xl shadow-md border border-border overflow-hidden flex">
                        <div className="flex-1 flex flex-col items-center justify-center px-6 gap-6 text-center">
                            <h3 className="text-2xl font-bold text-slate-600">Ainda não tens ebooks</h3>
                        </div>
                    </div>
                ) : (
                    <div className="flex-1 flex flex-col gap-4">
                        <div className="flex items-center gap-2 border-b border-border">
                            <button
                                onClick={() => setActiveTab('in_progress')}
                                className={`flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px transition-colors ${activeTab === 'in_progress' ? 'border-primary text-primary' : 'border-transparent text-text-muted hover:text-text-main'}`}
                            >
                                Em Progresso
                                <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${activeTab === 'in_progress' ? 'bg-primary/10 text-primary' : 'bg-slate-100 text-text-muted'}`}>{inProgressEbooks.length}</span>
                            </button>
                            <button
                                onClick={() => setActiveTab('completed')}
                                className={`flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px transition-colors ${activeTab === 'completed' ? 'border-primary text-primary' : 'border-transparent text-text-muted hover:text-text-main'}`}
                            >
                                Concluído
                                <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${activeTab === 'completed' ? 'bg-primary/10 text-primary' : 'bg-slate-100 text-text-muted'}`}>{completedEbooks.length}</span>
                            </button>
                            {(hasOthers || ownerFilter !== 'all') && (
                                <select value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value as typeof ownerFilter)} aria-label="Filtrar por dono"
                                    className="ml-auto mb-1 h-8 rounded-lg border border-border bg-white px-2 text-xs text-text-muted outline-none cursor-pointer">
                                    <option value="all">Todos</option>
                                    <option value="mine">Meus</option>
                                    <option value="others">{currentUser?.role === 'admin' ? 'De outros' : 'Partilhados comigo'}</option>
                                </select>
                            )}
                        </div>

                        {activeTab === 'in_progress' && (
                            <div className="flex-1 flex flex-col bg-surface rounded-xl shadow-sm border border-border overflow-visible">
                                {viewMode === 'table' && (
                                    <InProgressTable
                                        searchSlot={searchControl}
                                        ebooks={inProgressEbooks}
                                        onNavigate={(isbn) => navigate(`/work/${isbn}`)}
                                        onOpenMetadata={(_e, ebook) => { setSelectedEbook(ebook); setShowMetadataModal(true); }}
                                        onOpenCover={openCoverModal}
                                        onComplete={toggleStatus}
                                        onShare={openShareModal}
                                        onDelete={removeEbook}
                                        isShared={isSharedWithMe}
                                        ownerLabel={ownerLabel}
                                        isDeleting={deleteEbookMutation.isPending || leaveShareMutation.isPending}
                                        coverVersions={coverVersions}
                                        onDownloadEpub={handleDownloadEpub}
                                    />
                                )}
                                {viewMode === 'grid' && (
                                    <EbookGrid
                                        ebooks={inProgressEbooks}
                                        onNavigate={(isbn) => navigate(`/work/${isbn}`)}
                                        onOpenMetadata={(_e, ebook) => { setSelectedEbook(ebook); setShowMetadataModal(true); }}
                                        onOpenCover={openCoverModal}
                                        onComplete={toggleStatus}
                                        onShare={openShareModal}
                                        onDelete={removeEbook}
                                        isShared={isSharedWithMe}
                                        ownerLabel={ownerLabel}
                                        isDeleting={deleteEbookMutation.isPending || leaveShareMutation.isPending}
                                        coverVersions={coverVersions}
                                        onDownloadEpub={handleDownloadEpub}
                                        emptyMessage="Não há ebooks em progresso no momento."
                                    />
                                )}
                            </div>
                        )}

                        {activeTab === 'completed' && (
                            <div className="flex-1 flex flex-col bg-surface rounded-xl shadow-sm border border-border overflow-visible">
                                {viewMode === 'table' && (
                                    <CompletedTable
                                        searchSlot={searchControl}
                                        ebooks={completedEbooks}
                                        ownerLabel={ownerLabel}
                                        onReopen={toggleStatus}
                                        coverVersions={coverVersions}
                                        onDownloadEpub={handleDownloadEpub}
                                    />
                                )}
                                {viewMode === 'grid' && (
                                    <EbookGrid
                                        ebooks={completedEbooks}
                                        ownerLabel={ownerLabel}
                                        onReopen={toggleStatus}
                                        coverVersions={coverVersions}
                                        onDownloadEpub={handleDownloadEpub}
                                        emptyMessage="Não há ebooks concluídos ainda."
                                    />
                                )}
                            </div>
                        )}
                    </div>
                )}
            </main>

            {showAccount && currentUser && (
                <AccountModal
                    user={currentUser}
                    onClose={() => setShowAccount(false)}
                    onSaved={(u) => { setUser(u); queryClient.invalidateQueries(); setShowAccount(false); showNotification('success', 'Conta atualizada.', 3000); }}
                />
            )}

            {(importEpubMutation.isPending || scanningEpub || indesignBusy) && (
                <BusyOverlay fixed message={importStep ?? 'A importar e processar o EPUB…'} detail="Não feches esta página até terminar." />
            )}

            <button
                className="fixed bottom-7 right-24 z-40 flex items-center gap-2 bg-white hover:bg-slate-50 border border-border text-text-muted hover:text-rose-600 px-3 h-11 rounded-full shadow-lg transition-all"
                onClick={() => setTrashOpen(true)} title="Reciclagem"
            >
                <Trash2 size={16} />
                {trashEbooks.length > 0 && (
                    <span className="bg-rose-500 text-white text-xs font-bold w-5 h-5 rounded-full flex items-center justify-center">{trashEbooks.length}</span>
                )}
            </button>

            <TrashModal
                isOpen={trashOpen}
                onClose={() => setTrashOpen(false)}
                trashEbooks={trashEbooks}
                onRestore={(isbn) => restoreEbookMutation.mutate({ isbn, title: trashEbooks.find(e => e.ebook_isbn === isbn)?.title || '' })}
                onPermanentDelete={(isbn) => permanentDeleteMutation.mutate(isbn)}
                onPermanentDeleteAll={(isbns) => permanentDeleteAllMutation.mutate(isbns)}
                isRestoring={restoreEbookMutation.isPending}
                isDeleting={permanentDeleteMutation.isPending}
                isDeletingAll={permanentDeleteAllMutation.isPending}
            />

            {sharingEbook && (
                <ShareModal ebook={sharingEbook} onClose={() => setSharingEbook(null)} />
            )}

            {showCoverModal && selectedEbook && (
                <CoverModal
                    isOpen={showCoverModal}
                    onClose={() => setShowCoverModal(false)}
                    ebook={selectedEbook}
                    coverUrl={coverUrl}
                    cropImageUrl={cropImageUrl}
                    onFileUpload={handleCoverUpload}
                    onCropSave={handleCropSave}
                    onCropCancel={() => setCropImageUrl(null)}
                    onRemoveCover={handleRemoveCover}
                    onGenerateAutoCover={generateAutoCover}
                />
            )}

            <CreateEbookModal
                isOpen={isModalOpen}
                onClose={() => setIsModalOpen(false)}
                onSubmit={(data) => createEbookMutation.mutate(data)}
                isSubmitting={createEbookMutation.isPending}
            />

            {showMetadataModal && selectedEbook && (
                <MetadataModal
                    ebook={selectedEbook}
                    onClose={() => setShowMetadataModal(false)}
                    onSave={(data) => updateMetadataMutation.mutate({ isbn: selectedEbook.ebook_isbn, data })}
                />
            )}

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
            {indesignAi
                ? <IndesignAssistantPanel importing={importEpubMutation.isPending} onImport={(file) => importEpubMutation.mutate({ file })} onClose={() => setIndesignAi(false)} />
                : <AiLauncher onOpen={() => setIndesignAi(true)} prompts={[]} />}
            {epubMapping && (
                <EpubMappingModal
                    fileName={epubMapping.file.name}
                    classes={epubMapping.classes}
                    onClose={() => setEpubMapping(null)}
                    onConfirm={(mapping) => { importEpubMutation.mutate({ file: epubMapping.file, mapping }); setEpubMapping(null); }}
                />
            )}
        </div>
    );
}

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ebooksApi } from '../../../api/ebooks-api';
import { printPdfs } from '../printPdfs';
import { extractFile, finalizeImport, type ImportDecisions } from '../../../services/import/import-file';
import { useStyles, DEFAULT_CSS } from '../../../context/StyleContext';
import type { DocxStyleMapping } from '../../../services/import/document-importer';
import type { ImportOptions } from '../../../utils/html-cleaner';
import type { ImageSettings } from '../../../components/MarginPreview';
import type { NotificationType } from '../../../context/NotificationContext';
import { bustImageSrcs } from '../../../utils/book-image';
import { createCustomStyle } from '../../../utils/book-css';

interface UseEbookImportOptions {
    isbn: string | undefined;
    onImport: (html: string) => void;
    showNotification: (type: NotificationType, message: string) => void;
}

/** CSS de partida do livro importado: o do editor + os estilos novos que o mapeamento (sugestão da IA no IDML) escolheu. */
export function withCustomStyles(css: string, mapping: DocxStyleMapping | undefined): string {
    for (const entry of Object.values(mapping ?? {})) {
        if (!entry.custom) continue;
        const res = createCustomStyle(css, entry.custom.cls, entry.custom.body);
        if ('css' in res) css = res.css; // o mesmo estilo em dois estilos do IDML: a 2.ª vez já existe
    }
    return css;
}

export function useEbookImport({ isbn, onImport, showNotification }: UseEbookImportOptions) {
    const queryClient = useQueryClient();
    const [importStep, setImportStep] = useState<string | null>(null); // etapa em curso, mostrada no véu
    const { setCustomCss } = useStyles();

    // Importar dentro de um projeto = recomeçar do zero: imagens, comentários e CSS antigos saem. A lista do que havia tira-se
    // ANTES, mas só se apaga no FIM, com tudo já enviado: um ficheiro inválido ou um envio recusado (413) não estraga o livro.
    // Só se apagam as imagens que NÃO voltaram a ser enviadas: apagar e re-subir o mesmo id deixava uma janela de 404 em que o
    // editor pedia o URL, e o browser guardava a falha — as imagens novas ficavam partidas até recarregar a página.
    const importFromScratch = async (file: File, decisions: ImportDecisions) => {
        setImportStep('A ler e converter o ficheiro…');
        const extracted = await extractFile(file, decisions);
        const [oldImages, oldComments] = await Promise.all([ebooksApi.listImages(isbn!), ebooksApi.getComments(isbn!)]);
        setImportStep('A enviar as imagens e a limpar o texto…');
        const sent = new Set(extracted.images.keys());
        const result = await finalizeImport(extracted, decisions, {
            isbn: isbn!,
            uploadImages: async (fd) => {
                const { data } = await ebooksApi.uploadImages(isbn!, fd);
                for (const { id } of data.saved) sent.add(id); // o nome com que o servidor guardou
            },
        });
        // Mesmo id = mesmo src: o editor reaproveitava da memória as imagens do import anterior (e só recarregar
        // mostrava as novas). `?v=` força o pedido — o mesmo cache-bust do editor ao cortar/substituir imagens.
        result.html = bustImageSrcs(result.html);
        setImportStep('A guardar…');
        const css = withCustomStyles(DEFAULT_CSS, decisions.styleMapping);
        await ebooksApi.saveStyle(isbn!, css);
        setCustomCss(css);
        setImportStep('A limpar o projeto anterior…');
        await Promise.allSettled([
            ...oldImages.data.images.filter(i => !sent.has(i.id)).map(i => ebooksApi.deleteImage(isbn!, i.id)),
            // o servidor só deixa apagar os próprios comentários (admin: todos); as respostas saem com a raiz
            ...oldComments.data.comments.filter(c => c.parent_id === null).map(c => ebooksApi.deleteComment(isbn!, c.id)),
        ]);
        queryClient.invalidateQueries({ queryKey: ['ebook-comments', isbn] });
        return result;
    };

    const importPdfMutation = useMutation({
        mutationFn: async ({ file, headerMargin, footerMargin, imageSettings, options }: {
            file: File;
            headerMargin: number;
            footerMargin: number;
            imageSettings: ImageSettings;
            options: ImportOptions;
        }) => importFromScratch(file, { options, pdf: { headerMargin, footerMargin, imageSettings } }),
        onSuccess: ({ html }) => {
            onImport(html);
            showNotification('success', 'PDF importado com sucesso!');
        },
        onError: (error) => {
            console.error(error);
            showNotification('error', 'Erro ao importar PDF.');
        },
    });

    const importDocumentMutation = useMutation({
        mutationFn: async ({ file, options, styleMapping, epubClassMapping }: { file: File; options: ImportOptions; styleMapping?: DocxStyleMapping; epubClassMapping?: Record<string, string> }) => {
            const result = await importFromScratch(file, { options, styleMapping, epubClassMapping });
            // Fire-and-forget: PDF de impressão do zip IDML, para o viewer lado a lado no editor.
            if (result.printPdf) printPdfs.save(isbn!, result.printPdf).catch(() => {});
            return result;
        },
        onSuccess: ({ html, pageBreaks, figuresPlaced }) => {
            onImport(html);
            showNotification('success', 'Documento importado com sucesso!');
            if (pageBreaks) {
                showNotification('info', `Page-list: ${pageBreaks.inserted} de ${pageBreaks.total} páginas marcadas.`);
            }
            if (figuresPlaced) {
                showNotification('info', `${figuresPlaced} figura(s) colocada(s) com legenda.`);
            }
        },
        onError: (error) => {
            console.error(error);
            showNotification('error', 'Erro ao importar documento.');
        },
    });

    return { importPdfMutation, importDocumentMutation, importStep };
}

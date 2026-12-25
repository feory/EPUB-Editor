import { useState, useCallback } from 'react';
import { ebooksApi } from '../../../api/ebooks-api';
import { generateEpub, generateEpubBlob } from '../../../services/export/epub-service';
import { collectImageIds, fetchImages, twice } from './fetchEpubImages';
import type { NotificationType } from '../../../context/NotificationContext';

interface EbookMeta {
    title?: string;
    author?: string;
    description?: string;
    publisher?: string;
    language?: string;
    subjects?: string;
    pub_date?: string;
    physical_isbn?: string;
    ebook_isbn?: string;
}

interface UseEbookExportOptions {
    isbn: string | undefined;
    ebook: EbookMeta | undefined;
    getLatestHtmlContent: () => string;
    customCss: string;
    showNotification: (type: NotificationType, message: string, duration?: number) => void;
}

export function useEbookExport({
    isbn,
    ebook,
    getLatestHtmlContent,
    customCss,
    showNotification,
}: UseEbookExportOptions) {
    const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);
    const [isPreviewing, setIsPreviewing] = useState(false);

    const prepareEpubAssets = useCallback(async (html: string) => {
        const ids = collectImageIds(html);
        let coverFailed = false;
        const [imageMap, coverBlob] = await Promise.all([
            fetchImages(ids, async (id) => (await ebooksApi.getImage(isbn!, id)).data),
            (async () => {
                try {
                    const coverRes = await twice(() => ebooksApi.getCover(isbn!));
                    return coverRes.data;
                } catch (error) {
                    coverFailed = (error as { response?: { status?: number } }).response?.status !== 404; // 404 = livro sem capa
                    return null;
                }
            })(),
        ]);

        const metadata = {
            title: ebook?.title || '',
            author: ebook?.author || '',
            description: ebook?.description || '',
            publisher: ebook?.publisher || '',
            language: ebook?.language || 'pt',
            subjects: ebook?.subjects || '',
            pub_date: ebook?.pub_date || '',
            cover: coverBlob,
            images: imageMap,
            isbn,
            physical_isbn: ebook?.physical_isbn || '',
            ebook_isbn: ebook?.ebook_isbn || '',
        };

        const missing = [...ids.filter((id) => !imageMap.has(id)), ...(coverFailed ? ['capa'] : [])];
        return { metadata, imageMap, coverBlob, missing };
    }, [isbn, ebook]);

    const handlePreview = useCallback(async () => {
        try {
            setIsPreviewing(true);
            const html = getLatestHtmlContent();
            const { metadata } = await prepareEpubAssets(html);
            const blob = await generateEpubBlob(html, metadata, customCss);
            setPreviewBlob(blob);
        } catch (error) {
            console.error(error);
            showNotification('error', 'Falha ao gerar pré-visualização.');
        } finally {
            setIsPreviewing(false);
        }
    }, [getLatestHtmlContent, prepareEpubAssets, customCss, showNotification]);

    const handleExport = useCallback(async () => {
        try {
            const html = getLatestHtmlContent();
            const { metadata, missing } = await prepareEpubAssets(html);
            const blob = await generateEpubBlob(html, metadata, customCss);
            await generateEpub(html, metadata, blob, customCss);
            if (missing.length) showNotification('error', `O EPUB foi descarregado, mas falta o que não foi possível carregar: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ` e mais ${missing.length - 5}` : ''}. Exporta outra vez.`, 15000);
            else showNotification('success', 'EPUB gerado e descarregado com sucesso!');
        } catch (error) {
            console.error(error);
            showNotification('error', 'Falha ao processar exportação.');
        }
    }, [getLatestHtmlContent, prepareEpubAssets, customCss, showNotification]);

    return {
        previewBlob,
        isPreviewing,
        prepareEpubAssets,
        handlePreview,
        handleExport,
        closePreview: useCallback(() => setPreviewBlob(null), []),
    };
}

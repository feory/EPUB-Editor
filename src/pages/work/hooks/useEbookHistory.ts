import { useState, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ebooksApi } from '../../../api/ebooks-api';
import { decompressHtml } from '../../../utils/compression';
import { cleanEditorHtml } from '../../../utils/html-cleaner';
import type { NotificationType } from '../../../context/NotificationContext';

interface UseEbookHistoryOptions {
    isbn: string | undefined;
    readOnly: boolean;
    /** Grava o texto atual (fica como versão no Histórico); `false` = não ficou gravado. */
    saveCurrent: () => Promise<boolean>;
    /** Põe a versão no editor e grava-a; `false` = está no editor mas não ficou gravada. */
    onRestore: (html: string) => Promise<boolean>;
    showNotification: (type: NotificationType, message: string) => void;
}

export function useEbookHistory({
    isbn,
    readOnly,
    saveCurrent,
    onRestore,
    showNotification,
}: UseEbookHistoryOptions) {
    const [isHistoryOpen, setIsHistoryOpen] = useState(false);

    const { data: historyData, refetch: refetchHistory } = useQuery({
        queryKey: ['ebook-history', isbn],
        queryFn: async () => {
            const res = await ebooksApi.getHistory(isbn!);
            return res.data.history;
        },
        enabled: !!isbn && isHistoryOpen,
    });

    const { data: epubHistoryData, refetch: refetchEpubHistory } = useQuery({
        queryKey: ['ebook-epub-history', isbn],
        queryFn: async () => {
            const res = await ebooksApi.getEpubHistory(isbn!);
            return res.data.epubs;
        },
        enabled: !!isbn && isHistoryOpen,
    });

    const handleLoadHistory = useCallback(async (filename: string) => {
        if (readOnly) { showNotification('info', 'Modo leitura: não se pode restaurar uma versão.'); return; }
        if (!window.confirm('Substituir o trabalho atual por esta versão?')) return;

        try {
            const res = await ebooksApi.getContent(isbn!, filename);
            const restored = cleanEditorHtml(decompressHtml(res.data.content));
            if (!(await saveCurrent())) {
                showNotification('error', 'Versão não restaurada: não foi possível guardar primeiro o texto atual. Tenta outra vez.');
                return;
            }
            setIsHistoryOpen(false);
            // Sem sucesso, quem grava já avisou.
            if (await onRestore(restored)) showNotification('success', 'Versão restaurada e guardada. O texto anterior ficou no Histórico.');
        } catch (error) {
            console.error('Erro ao restaurar versão:', error);
            showNotification('error', 'Erro ao restaurar versão.');
        }
    }, [isbn, readOnly, saveCurrent, onRestore, showNotification]);

    // Marca (ou, com texto vazio, desmarca) uma versão; as marcadas nunca são apagadas pela limpeza automática.
    const handleSetLabel = useCallback(async (filename: string, label: string) => {
        try {
            await ebooksApi.setHistoryLabel(isbn!, filename, label);
            await refetchHistory();
        } catch {
            showNotification('error', 'Erro ao marcar a versão.');
        }
    }, [isbn, refetchHistory, showNotification]);

    const handleDownloadEpub = useCallback(async (filename: string) => {
        try {
            const res = await ebooksApi.downloadEpub(isbn!, filename);
            const url = URL.createObjectURL(res.data);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            a.click();
            URL.revokeObjectURL(url);
        } catch {
            showNotification('error', 'Erro ao descarregar EPUB.');
        }
    }, [isbn, showNotification]);

    const fetchHistory = useCallback(() => {
        setIsHistoryOpen(true);
        refetchHistory();
        refetchEpubHistory();
    }, [refetchHistory, refetchEpubHistory]);

    return {
        isHistoryOpen,
        setIsHistoryOpen,
        historyFiles: historyData || [],
        epubFiles: epubHistoryData || [],
        fetchHistory,
        refetchHistory, // carregar a lista sem abrir o modal (ex. separador Histórico da Comparação)
        handleLoadHistory,
        handleSetLabel,
        handleDownloadEpub,
    };
}

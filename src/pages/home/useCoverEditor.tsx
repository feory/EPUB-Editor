import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ebooksApi, type Ebook } from '../../api/ebooks-api';
import { useNotification } from '../../context/NotificationContext';
import { CoverModal } from './CoverModal';

/**
 * Editar a capa de um livro (carregar imagem ou PDF, cortar, gerar automática, remover): a janela e o seu estado.
 * Partilhado pela Home e pelo assistente do editor. `onChanged(isbn)` corre depois de gravar ou remover.
 */
export function useCoverEditor(onChanged?: (isbn: string) => void) {
    const queryClient = useQueryClient();
    const { showNotification } = useNotification();
    const [ebook, setEbook] = useState<Ebook | null>(null);
    const [coverUrl, setCoverUrl] = useState<string | null>(null);
    const [cropImageUrl, setCropImageUrl] = useState<string | null>(null);

    // Troca a capa mostrada, liberta a anterior e invalida um pedido ainda a caminho (de outro livro, ou da capa antiga deste).
    const shown = useRef(0);
    const showCover = (url: string | null) => {
        shown.current++;
        setCoverUrl(prev => { if (prev) URL.revokeObjectURL(prev); return url; });
    };
    const showCrop = (url: string | null) => setCropImageUrl(prev => { if (prev) URL.revokeObjectURL(prev); return url; });

    useEffect(() => {
        if (!ebook) return;
        // Cleanup ao fechar: revoga os blob URLs (recurso do browser, não estado derivado).
        return () => {
            setCoverUrl(prev => { if (prev) URL.revokeObjectURL(prev); return null; });
            setCropImageUrl(prev => { if (prev) URL.revokeObjectURL(prev); return null; });
        };
    }, [ebook]);

    const changed = (isbn: string) => {
        onChanged?.(isbn);
        queryClient.invalidateQueries({ queryKey: ['ebooks'] });
        queryClient.invalidateQueries({ queryKey: ['ebook', isbn] });
    };
    const uploadCoverMutation = useMutation({
        mutationFn: ({ isbn, data }: { isbn: string; data: FormData }) => ebooksApi.uploadCover(isbn, data),
        onSuccess: (_, variables) => { changed(variables.isbn); showNotification('success', 'Capa atualizada!'); },
        onError: () => { showNotification('error', 'Erro ao carregar capa.'); },
    });
    const deleteCoverMutation = useMutation({
        mutationFn: (isbn: string) => ebooksApi.deleteCover(isbn),
        onSuccess: (_, isbn) => { changed(isbn); showNotification('success', 'Capa removida.'); },
        onError: () => { showNotification('error', 'Erro ao remover capa.'); },
    });

    const open = async (target: Ebook) => {
        setEbook(target);
        showCover(null);
        const mine = shown.current;
        try {
            const res = await ebooksApi.getCover(target.ebook_isbn);
            if (shown.current === mine) showCover(URL.createObjectURL(res.data));
        } catch { /* no cover */ }
    };

    const handleCoverUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file || !ebook) return;
        event.target.value = '';
        if (file.type === 'application/pdf') {
            try {
                const { withPdf } = await import('../../services/page-list/pdf-pages');
                const blob = await withPdf({ data: await file.arrayBuffer() }, async (pdf) => {
                    const page = await pdf.getPage(1);
                    const viewport = page.getViewport({ scale: 2 });
                    const canvas = document.createElement('canvas');
                    canvas.width = viewport.width; canvas.height = viewport.height;
                    const ctx = canvas.getContext('2d');
                    if (!ctx) return null;
                    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
                    return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.95));
                });
                if (blob) showCrop(URL.createObjectURL(blob));
            } catch (error) { console.error('Error rendering PDF:', error); showNotification('error', 'Erro ao processar o PDF.'); }
        } else {
            showCrop(URL.createObjectURL(file));
        }
    };

    const handleCropSave = (croppedBlob: Blob) => {
        if (!ebook) return;
        showCover(URL.createObjectURL(croppedBlob));
        showCrop(null);
        const fd = new FormData();
        fd.append('cover', croppedBlob, 'cover.jpg');
        uploadCoverMutation.mutate({ isbn: ebook.ebook_isbn, data: fd });
    };

    const handleRemoveCover = () => {
        if (!ebook) return;
        showCover(null);
        deleteCoverMutation.mutate(ebook.ebook_isbn);
    };

    const generateAutoCover = async () => {
        if (!ebook) return;
        const canvas = document.createElement('canvas');
        canvas.width = 600; canvas.height = 800;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.fillStyle = '#475569'; ctx.fillRect(0, 0, 600, 800);
        ctx.strokeStyle = 'rgba(255,255,255,0.1)'; ctx.lineWidth = 2;
        for (let i = 0; i < 800; i += 40) { ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(600, i + 200); ctx.stroke(); }
        ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.font = 'bold 48px Inter, sans-serif';
        const words = ebook.title.split(' ');
        let line = '', y = 300;
        for (let n = 0; n < words.length; n++) {
            const testLine = line + words[n] + ' ';
            if (ctx.measureText(testLine).width > 500 && n > 0) { ctx.fillText(line, 300, y); line = words[n] + ' '; y += 60; } else { line = testLine; }
        }
        ctx.fillText(line, 300, y); ctx.font = 'italic 32px Inter, sans-serif'; ctx.fillText(ebook.author, 300, y + 100);
        canvas.toBlob(async (blob) => {
            if (!blob) return;
            showCover(URL.createObjectURL(blob));
            const fd = new FormData(); fd.append('cover', blob, 'cover.jpg');
            uploadCoverMutation.mutate({ isbn: ebook.ebook_isbn, data: fd });
        }, 'image/jpeg');
    };

    const element = ebook && (
        <CoverModal
            isOpen
            onClose={() => { showCover(null); setEbook(null); }}
            ebook={ebook}
            coverUrl={coverUrl}
            cropImageUrl={cropImageUrl}
            onFileUpload={handleCoverUpload}
            onCropSave={handleCropSave}
            onCropCancel={() => showCrop(null)}
            onRemoveCover={handleRemoveCover}
            onGenerateAutoCover={generateAutoCover}
        />
    );

    return { open, element };
}

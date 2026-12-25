import React, { useEffect, useRef, useState, useCallback } from 'react';
import { X, FileText, ChevronLeft, ChevronRight, Loader2, Upload, ZoomIn, ZoomOut } from 'lucide-react';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, TextLayer } from 'pdfjs-dist';
import { printPdfs } from '../printPdfs';
import { anchorsFromPages, type PageAnchor } from '../../../services/page-list/pdf-text';
import { useNotification } from '../../../context/NotificationContext';
import { usePdfSync } from '../hooks/usePdfSync';
import 'pdfjs-dist/web/pdf_viewer.css';
import { PanelResizeHandle } from './PanelResizeHandle';

interface PrintPdfSidebarProps {
    isbn: string;
    onClose: () => void;
    syncFolio?: number | null; // folio (nº impresso) visível no editor — salta o viewer para lá
    getEditorFolio?: () => number | null; // folio onde o editor está AGORA — a página que abre com o PDF
    onPageClick?: (folio: number) => void; // clique na página → editor salta para o marcador
    freeMode?: boolean; // modo livre: o viewer não segue o scroll do editor e a navegação no viewer não move o editor
    jump?: ({ pdf: number } | { folio: number }) & { n: number } | null; // pedido do assistente: abrir nesta página (`n` distingue pedidos iguais)
    onPdfUploaded?: (anchors: PageAnchor[]) => void; // PDF acabado de carregar → gerar page-list
    width: number;
    onResize: (width: number) => void;
}

type Status = 'loading' | 'missing' | 'ready' | 'error';

const MIN_SCALE = 0.6;
const MAX_SCALE = 3;
const SCALE_STEP = 0.2;
const MAX_CANVAS_PX = 16_000_000;

export const PrintPdfSidebar: React.FC<PrintPdfSidebarProps> = ({ isbn, onClose, syncFolio, getEditorFolio, onPageClick, jump, freeMode, onPdfUploaded, width, onResize }) => {
    const { showNotification } = useNotification();
    const [status, setStatus] = useState<Status>('loading');
    const [page, setPage] = useState(1);
    const [pageCount, setPageCount] = useState(0);
    const [anchorsReady, setAnchorsReady] = useState(false); // o mapa folio↔página só existe depois de ler o texto do PDF
    const pageCountRef = useRef(0); // para os saltos pedidos de fora, que não podem depender do render
    const [scale, setScale] = useState(1.4);
    const [uploading, setUploading] = useState(false);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const pageBoxRef = useRef<HTMLDivElement>(null);
    const textLayerRef = useRef<HTMLDivElement>(null);
    const pdfRef = useRef<PDFDocumentProxy | null>(null);
    const loadingRef = useRef<PDFDocumentLoadingTask | null>(null); // o PDF aberto no pdfjs: liberta-se ao abrir outro e ao fechar o painel
    const runRef = useRef(0); // abertura em curso; muda ao fechar, e a que ficou a meio desiste
    const fileInputRef = useRef<HTMLInputElement>(null);
    // folio impresso (data-page do editor) → página física do PDF; podem divergir por
    // front-matter sem numeração (ver PageAnchor.pdfPageIndex em page-list.ts).
    const folioMapRef = useRef<Map<number, number>>(new Map());
    const indexToFolioRef = useRef<Map<number, number>>(new Map()); // sentido inverso, p/ clique na página
    // últimas âncoras calculadas (a leitura do PDF (readPdfPages) é um parse O(páginas) do PDF inteiro) —
    // partilhadas com quem carregou o PDF (handleUpload → onPdfUploaded), em vez de o refazer.
    const anchorsRef = useRef<PageAnchor[]>([]);

    // Quem segue quem (editor ↔ PDF): as regras estão em services/page-list/pdf-sync.ts (pura); o hook lê o estado, pede a ação e aplica-a.
    const { send: sync, opened, unlocked } = usePdfSync({
        free: !!freeMode, ready: status === 'ready', mapsReady: anchorsReady, page, pageCountRef, folioToPageRef: folioMapRef, pageToFolioRef: indexToFolioRef,
        setPage, onPageClick, getEditorFolio,
    });

    const loadPdf = useCallback(async () => {
        const run = ++runRef.current;
        setStatus('loading');
        setAnchorsReady(false);
        try {
            const entry = await printPdfs.get(isbn);
            if (run !== runRef.current) return;
            if (!entry) { setStatus('missing'); return; }
            const pdfjsLib = await import('pdfjs-dist');
            if (run !== runRef.current) return;
            pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
            // getDocument neutraliza o ArrayBuffer que recebe: cópia própria para o proxy do viewer (os bytes são partilhados, ver printPdfs).
            void loadingRef.current?.destroy();
            loadingRef.current = pdfjsLib.getDocument({ data: entry.data.slice(0) });
            const pdf = await loadingRef.current.promise;
            if (run !== runRef.current) return;
            pdfRef.current = pdf;
            setPageCount(pdf.numPages);
            pageCountRef.current = pdf.numPages;
            setPage(1);
            setStatus('ready');
            const anchors = anchorsFromPages(await entry.pdf.pages());
            if (run !== runRef.current) return;
            anchorsRef.current = anchors;
            folioMapRef.current = new Map(anchors.map(a => [a.page, a.pdfPageIndex]));
            indexToFolioRef.current = new Map(anchors.map(a => [a.pdfPageIndex, a.page]));
            setAnchorsReady(true);
            // Abre na página mais próxima de onde o editor está (o mapa só existe agora, depois do
            // parse das âncoras — antes ficava sempre na 1.ª e o sync só reagia a scroll).
            opened();
        } catch {
            if (run === runRef.current) setStatus('error');
        }
    }, [isbn, opened]);

    // Fetch-on-mount/isbn-change: setStatus('loading') no arranque de loadPdf é síncrono de
    // propósito (mostra o loading antes do fetch), não estado derivado — sem migração para
    // react-query aqui (canvas/pdfjs/anchors não cabem no modelo de query).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    useEffect(() => { loadPdf(); }, [loadPdf]);
    useEffect(() => () => { runRef.current++; void loadingRef.current?.destroy(); loadingRef.current = null; }, []);

    // Scroll no editor → o PDF mostra a página do folio visível (no modo livre não).
    useEffect(() => { sync({ type: 'editorAt', folio: syncFolio ?? null }); }, [syncFolio, status, sync]);
    // Ao desligar o modo livre voltam a alinhar (ao montar não faz nada: o PDF ainda não está pronto).
    useEffect(() => { if (!freeMode) unlocked(); }, [freeMode, unlocked]);

    // Pedido do assistente (depois do sync com o editor, para o ganhar quando o painel acaba de abrir): o PDF e o editor vão juntos para a página.
    // Corre de novo quando o mapa folio↔página fica pronto (o pedido pode chegar antes); páginas sem folio (front matter) só movem o PDF.
    useEffect(() => { if (jump) sync({ type: 'jump', to: 'folio' in jump ? { folio: jump.folio } : { pdf: jump.pdf } }); }, [jump, status, anchorsReady, sync]);

    useEffect(() => {
        if (status !== 'ready' || !pdfRef.current || !canvasRef.current) return;
        let cancelled = false;
        let textLayer: TextLayer | undefined;
        (async () => {
            const pdfPage = await pdfRef.current!.getPage(page);
            if (cancelled) return;
            const viewport = pdfPage.getViewport({ scale });
            const canvas = canvasRef.current!;
            // Nitidez: o canvas tem píxeis de ECRÃ (devicePixelRatio) e o CSS dá-lhe o tamanho em píxeis CSS; sem isto, num ecrã retina o browser
            // esticava um canvas com metade dos píxeis. O ratio desce para o canvas não passar de MAX_CANVAS_PX (memória: zoom 3× num ecrã 2× são ~17M).
            const ratio = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_CANVAS_PX / (viewport.width * viewport.height)));
            canvas.width = Math.floor(viewport.width * ratio);
            canvas.height = Math.floor(viewport.height * ratio);
            canvas.style.width = `${viewport.width}px`;
            canvas.style.height = `${viewport.height}px`;
            // Caixa do tamanho da página: o canvas pinta, a camada de texto (transparente, por cima)
            // dá a seleção/cópia — o canvas sozinho é só imagem.
            const box = pageBoxRef.current!;
            box.style.width = `${viewport.width}px`;
            box.style.height = `${viewport.height}px`;
            box.style.setProperty('--total-scale-factor', String(scale));
            box.style.setProperty('--scale-factor', String(scale));
            const textDiv = textLayerRef.current!;
            textDiv.replaceChildren();
            const { TextLayer } = await import('pdfjs-dist');
            if (cancelled) return;
            textLayer = new TextLayer({ textContentSource: pdfPage.streamTextContent(), container: textDiv, viewport });
            await Promise.all([pdfPage.render({ canvas, viewport, transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0] }).promise, textLayer.render()]);
        })().catch(() => { /* render cancelado por mudança de página/zoom */ });
        return () => { cancelled = true; textLayer?.cancel(); };
    }, [status, page, scale]);

    // Confirma o nº digitado no campo "ir para página" — fora do intervalo/inválido reverte
    // ao valor atual (o `key={page}` no input remonta-o com o defaultValue certo).
    const commitPageInput = (input: HTMLInputElement) => {
        const target = Math.round(Number(input.value));
        if (Number.isFinite(target) && target >= 1 && target <= pageCount) step(target);
        else input.value = String(page);
    };

    const zoomIn = () => setScale(s => Math.min(MAX_SCALE, +(s + SCALE_STEP).toFixed(2)));
    const zoomOut = () => setScale(s => Math.max(MIN_SCALE, +(s - SCALE_STEP).toFixed(2)));

    // Navegação do utilizador: as setas e o campo de página (stepped) e o clique na própria página (clicked); o que o editor faz é de syncAction.
    const step = (target: number) => sync({ type: 'stepped', page: target });

    const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        setUploading(true);
        try {
            await printPdfs.save(isbn, file);
            await loadPdf(); // já lê o PDF para as âncoras — reaproveitado abaixo, sem reparse
            onPdfUploaded?.(anchorsRef.current);
        } catch (error) {
            console.error('Failed to save the print PDF:', error);
            showNotification('error', 'Não foi possível guardar o PDF. Tenta outra vez.');
        } finally {
            setUploading(false);
        }
    };

    return (
        <aside style={{ width }} className="fixed right-4 top-[calc(var(--wp-header-h,57px)_+_32px)] bottom-8 bg-white shadow-[-10px_0_30px_rgba(0,0,0,0.05)] border border-border rounded-2xl overflow-hidden flex flex-col z-40 animate-in slide-in-from-right duration-300">
            <PanelResizeHandle width={width} onResize={onResize} />
            {/* Oculto por omissão, só aparece com o rato na faixa do topo (mesmo truque da
                paginação em baixo) — liberta a altura toda para o PDF. */}
            <div className="absolute top-0 left-0 right-0 z-10 px-5 pt-4 pb-6 bg-gradient-to-b from-white via-white/95 to-transparent flex items-center justify-between opacity-0 hover:opacity-100 transition-opacity duration-300">
                <div className="flex items-center gap-2.5">
                    <FileText size={16} className="text-primary shrink-0" />
                    <h3 className="font-black text-slate-900 text-sm leading-tight">PDF de Impressão</h3>
                </div>
                <button aria-label="Fechar" title="Fechar" onClick={onClose} className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-500 hover:text-slate-700 transition-all shrink-0">
                    <X size={18} />
                </button>
            </div>

            {/* justify-start (não center): com a página mais alta que o painel, justify-center
                no eixo principal do flex-col criava overflow negativo inalcançável — o topo da
                página (cabeçalho/folio) ficava sempre cortado, mesmo com scroll no topo.
                items-center/m-auto (eixo cruzado) continuam a centrar horizontalmente quando cabe. */}
            <div className="flex-1 overflow-auto bg-slate-50/40 flex flex-col items-center justify-start p-3 pb-0">
                {status === 'loading' && (
                    <div className="flex flex-col items-center gap-3 text-slate-500">
                        <Loader2 size={24} className="animate-spin" />
                        <p className="text-sm font-semibold">A carregar PDF...</p>
                    </div>
                )}
                {status === 'error' && (
                    <p className="text-sm text-rose-500">Erro ao carregar o PDF.</p>
                )}
                {status === 'missing' && (
                    <div className="m-auto flex flex-col items-center gap-3 text-slate-500 text-center px-6">
                        <FileText size={28} />
                        <p className="text-sm font-semibold text-slate-600">Sem PDF guardado</p>
                        <p className="text-xs">Carrega o PDF de impressão deste livro para o ver aqui.</p>
                        <button
                            onClick={() => fileInputRef.current?.click()}
                            disabled={uploading}
                            className="inline-flex items-center gap-2 bg-slate-100 hover:bg-slate-200 text-slate-600 px-4 h-9 rounded-lg font-bold text-sm transition-all disabled:opacity-50"
                        >
                            {uploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                            Carregar PDF
                        </button>
                        <input ref={fileInputRef} type="file" accept="application/pdf" hidden onChange={handleUpload} />
                    </div>
                )}
                {status === 'ready' && (
                    <div
                        ref={pageBoxRef}
                        // Clicar (sem ter selecionado texto) leva o editor a esta página.
                        onClick={() => { if (!window.getSelection()?.toString()) sync({ type: 'clicked', page }); }}
                        title="Ir para esta página no editor"
                        // m-auto (não a centragem do container, items-center/justify-center):
                        // quando a página renderizada é maior que o painel, justify/items-center
                        // do pai deslocava-a para um scroll negativo inalcançável — parecia
                        // cortada mesmo havendo overflow-auto. Margens auto no próprio item
                        // anulam a centragem do pai só quando não há espaço, ficando alcançável.
                        className="relative shadow-md m-auto shrink-0"
                    >
                        <canvas ref={canvasRef} className="block" />
                        <div ref={textLayerRef} className="textLayer" />
                    </div>
                )}

                {/* Paginação: sem espaço próprio (canvas aproveita a altura toda) — oculta por
                    omissão, só aparece com o rato na faixa final do leitor (mesmo truque do
                    toolbar_sticky do editor, ver index.css). opacity-0 mantém pointer-events, por
                    isso o hover dispara mesmo invisível. */}
                {status === 'ready' && (
                    // left-1/2 -translate-x-1/2 (não left-0 right-0): num sticky em fluxo normal
                    // (não absolute), left+right em conflito anulam-se um ao outro — sem stretch
                    // nem sticky horizontal, a barra ficava só centrada pelo items-center do pai
                    // (posição estática) e fugia com o scroll lateral quando o canvas não cabe no
                    // painel encolhido. left-1/2+translate fixa-a centrada no viewport visível.
                    <div className="sticky bottom-0 left-1/2 -translate-x-1/2 pt-6 pb-3 flex items-center gap-3 bg-gradient-to-t from-white via-white/95 to-transparent opacity-0 hover:opacity-100 transition-opacity duration-300">
                        {pageCount > 1 && (
                            <>
                                <button aria-label="Página anterior" title="Página anterior" onClick={() => step(Math.max(1, page - 1))} disabled={page <= 1} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30 transition-colors">
                                    <ChevronLeft size={16} />
                                </button>
                                <span className="flex items-center gap-1 text-xs font-semibold text-slate-600 tabular-nums">
                                    <input aria-label="Ir para a página"
                                        key={page}
                                        type="number"
                                        min={1}
                                        max={pageCount}
                                        defaultValue={page}
                                        onFocus={(e) => e.currentTarget.select()}
                                        onBlur={(e) => commitPageInput(e.currentTarget)}
                                        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                                        title="Ir para a página"
                                        className="w-9 text-center bg-transparent border border-transparent hover:border-slate-200 focus:border-primary rounded outline-none tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                                    />
                                    / {pageCount}
                                </span>
                                <button aria-label="Página seguinte" title="Página seguinte" onClick={() => step(Math.min(pageCount, page + 1))} disabled={page >= pageCount} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30 transition-colors">
                                    <ChevronRight size={16} />
                                </button>
                                <span className="w-px h-4 bg-slate-200 mx-1" />
                            </>
                        )}
                        <button aria-label="Reduzir" title="Reduzir" onClick={zoomOut} disabled={scale <= MIN_SCALE} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30 transition-colors">
                            <ZoomOut size={16} />
                        </button>
                        <span className="text-xs font-semibold text-slate-600 tabular-nums w-10 text-center">{Math.round(scale / 1.4 * 100)}%</span>
                        <button aria-label="Ampliar" title="Ampliar" onClick={zoomIn} disabled={scale >= MAX_SCALE} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30 transition-colors">
                            <ZoomIn size={16} />
                        </button>
                    </div>
                )}
            </div>
        </aside>
    );
};

import { useState, useRef, useCallback, useEffect } from 'react';
import type React from 'react';
import type { DiffItem } from '../../../workers/diff.worker';
import type { WorkEditorRef } from '../components/WorkEditor';
import { useLive } from '../../../hooks/useLive';
import { useNotification } from '../../../context/NotificationContext';
import { extractParagraphs } from '../../../utils/diff-text';

interface UseDiffComparisonOptions {
    htmlContent: string;
    activeChapterIndex: number;
    editorRef: React.RefObject<WorkEditorRef | null>;
    onOpen: () => void;
}

export function useDiffComparison({ htmlContent, activeChapterIndex, editorRef, onOpen }: UseDiffComparisonOptions) {
    const { showNotification } = useNotification();
    const [showDiffSidebar, setShowDiffSidebar] = useState(false);
    const [diffItems, setDiffItems] = useState<DiffItem[]>([]);
    const [diffFileName, setDiffFileName] = useState('');
    const [isDiffLoading, setIsDiffLoading] = useState(false);
    const [isDiffUpdating, setIsDiffUpdating] = useState(false);
    const stopDiffRef = useRef<(() => void) | null>(null); // pára a comparação que está a correr
    const refParagraphsRef = useRef<string[]>([]);
    const diffDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const showDiffSidebarRef = useRef(false);
    const live = useLive({ htmlContent, activeChapterIndex });

    useEffect(() => () => stopDiffRef.current?.(), []);

    /** `false` se uma comparação mais recente tomou o lugar desta. */
    const runDiff = useCallback(async (refParas: string[]): Promise<boolean> => {
        stopDiffRef.current?.(); // a anterior já não interessa: num livro grande demora mais do que a pausa na escrita
        const chapter = live.current.activeChapterIndex;
        const editorParagraphs = extractParagraphs(live.current.htmlContent); // o texto de agora: ler o ficheiro demora
        // Um worker por comparação: só terminando-o se pára a conta a meio, e a memória dela fica livre no fim.
        const worker = new Worker(new URL('../../../workers/diff.worker.ts', import.meta.url), { type: 'module' });
        const result = await new Promise<DiffItem[] | null>((resolve, reject) => {
            const end = () => { clearTimeout(timeout); worker.terminate(); stopDiffRef.current = null; };
            const timeout = setTimeout(() => { end(); reject(new Error('Diff worker timeout')); }, 30000);
            stopDiffRef.current = () => { end(); resolve(null); };
            worker.addEventListener('message', (e: MessageEvent) => {
                end();
                if (e.data.error) reject(new Error(e.data.error));
                else resolve(e.data.result);
            });
            worker.postMessage({ type: 'diff', payload: { editorParagraphs, refParagraphs: refParas }, id: 'diff' });
        });
        if (!result) return false;
        // Outro capítulo aberto entretanto: este resultado já não é do que está no editor.
        if (live.current.activeChapterIndex !== chapter) return true;
        setDiffItems(result);
        // Only highlight if sidebar is still open (race guard)
        if (showDiffSidebarRef.current) {
            editorRef.current?.highlightDiffContent(result);
        }
        return true;
    }, [editorRef, live]);

    const handleCompareFile = useCallback(async (file: File) => {
        setDiffFileName(file.name);
        setIsDiffLoading(true);
        setIsDiffUpdating(false);
        setShowDiffSidebar(true);
        showDiffSidebarRef.current = true;
        editorRef.current?.clearDiffHighlights();
        onOpen();

        try {
            let refText = '';
            const nameLower = file.name.toLowerCase();
            if (nameLower.endsWith('.docx') || nameLower.endsWith('.doc')) {
                const mammoth = await import('mammoth');
                const buffer = await file.arrayBuffer();
                const result = await mammoth.extractRawText({ arrayBuffer: buffer });
                refText = result.value;
            } else if (nameLower.endsWith('.pdf')) {
                const { withPdf } = await import('../../../services/page-list/pdf-pages');
                refText = await withPdf({ data: await file.arrayBuffer() }, async (pdf) => {
                    const pages: string[] = [];
                    for (let p = 1; p <= pdf.numPages; p++) {
                        const page = await pdf.getPage(p);
                        const content = await page.getTextContent();
                        // Use hasEOL to emit paragraph breaks; items without EOL join with space
                        pages.push(content.items.map(item => {
                            if (!('str' in item)) return '';
                            const ti = item as { str: string; hasEOL?: boolean };
                            return ti.str + (ti.hasEOL ? '\n' : ' ');
                        }).join(''));
                    }
                    return pages.join('\n');
                });
            } else {
                refText = await file.text();
            }
            refParagraphsRef.current = refText.split(/\n+/).map(l => l.trim()).filter(l => l.length > 0);
            await runDiff(refParagraphsRef.current);
        } catch (err) {
            console.error('Diff error:', err);
            showNotification('error', 'Erro ao comparar ficheiros.');
            setShowDiffSidebar(false);
            showDiffSidebarRef.current = false;
        } finally {
            setIsDiffLoading(false);
        }
    }, [showNotification, runDiff, editorRef, onOpen]);

    useEffect(() => {
        if (!showDiffSidebar || isDiffLoading || refParagraphsRef.current.length === 0) return;
        if (diffDebounceRef.current) clearTimeout(diffDebounceRef.current);
        diffDebounceRef.current = setTimeout(async () => {
            setIsDiffUpdating(true);
            try {
                if (!await runDiff(refParagraphsRef.current)) return; // a que a substituiu ainda corre
            } catch (err) {
                console.error('Auto-diff error:', err);
            }
            setIsDiffUpdating(false);
        }, 1500);
        return () => { if (diffDebounceRef.current) clearTimeout(diffDebounceRef.current); };
    }, [htmlContent, showDiffSidebar, isDiffLoading, runDiff]);

    const closeDiffSidebar = useCallback(() => {
        // Só limpa se havia comparação aberta: abrir outro painel chama isto sempre e o clear mexia na seleção do utilizador.
        const wasOpen = showDiffSidebarRef.current;
        setShowDiffSidebar(false);
        showDiffSidebarRef.current = false;
        if (wasOpen) editorRef.current?.clearDiffHighlights();
    }, [editorRef]);

    return {
        showDiffSidebar,
        diffItems,
        diffFileName,
        isDiffLoading,
        isDiffUpdating,
        handleCompareFile,
        closeDiffSidebar,
    };
}

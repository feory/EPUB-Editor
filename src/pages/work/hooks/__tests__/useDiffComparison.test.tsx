/**
 * Comparação com um ficheiro: cada pausa na escrita pede uma nova. Num livro grande demora mais do que a pausa, e as antigas
 * continuavam a correr em fila, cada uma com a sua tabela.
 */
import { test, expect } from 'bun:test';
import '../../../../services/indesign/happy-dom'; // DOMParser no bun
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

const win = new Window();
Object.assign(globalThis, { window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true });
const { NotificationProvider } = await import('../../../../context/NotificationContext');
const { useDiffComparison } = await import('../useDiffComparison');

class FakeWorker extends EventTarget {
    static all: FakeWorker[] = [];
    alive = true;
    jobs: string[] = [];
    constructor() { super(); FakeWorker.all.push(this); }
    postMessage(m: { id: string }) { this.jobs.push(m.id); }
    terminate() { this.alive = false; }
    answer(result: unknown[]) { this.dispatchEvent(new MessageEvent('message', { data: { id: this.jobs.at(-1), result } })); }
}
const running = () => FakeWorker.all.filter((w) => w.alive && w.jobs.length);

test('uma comparação nova pára a que ainda corre; só a última conta', async () => {
    const RealWorker = globalThis.Worker;
    globalThis.Worker = FakeWorker as never;
    const shown: unknown[] = [];
    const editor = { current: { clearDiffHighlights: () => {}, highlightDiffContent: (r: unknown) => { shown.push(r); } } } as never;
    const onOpen = () => {};
    let diff!: ReturnType<typeof useDiffComparison>;
    function Harness({ html }: { html: string }) {
        diff = useDiffComparison({ htmlContent: html, activeChapterIndex: 0, editorRef: editor, onOpen });
        return null;
    }
    const root = createRoot(document.createElement('div'));
    const write = (html: string) => act(async () => { root.render(<NotificationProvider><Harness html={html} /></NotificationProvider>); });
    const pause = () => act(async () => { await new Promise((r) => setTimeout(r, 1600)); });
    try {
        await write('<p>um</p>');
        await act(async () => { void diff.handleCompareFile(new File(['um'], 'livro.txt')); await new Promise((r) => setTimeout(r, 20)); });
        await act(async () => { running()[0].answer([]); });
        expect(diff.isDiffLoading).toBe(false);
        await write('<p>dois</p>');
        await pause();
        const [old] = running().slice(-1);
        await write('<p>três</p>');
        await pause();
        expect(old.alive).toBe(false);
        expect(running()).toHaveLength(1);
        expect(diff.isDiffUpdating).toBe(true); // a nova ainda corre
        shown.length = 0;
        await act(async () => { running()[0].answer([{ novo: true }]); });
        expect(shown).toEqual([[{ novo: true }]]);
        expect(diff.isDiffUpdating).toBe(false);
        await act(async () => { root.unmount(); });
        expect(FakeWorker.all.some((w) => w.alive)).toBe(false);
    } finally { globalThis.Worker = RealWorker; }
});

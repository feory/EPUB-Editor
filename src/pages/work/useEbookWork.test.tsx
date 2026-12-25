/** Escrever enquanto corre uma operação longa: quem começou antes tem de ver (e nunca apagar) o que se escreveu entretanto. */
import { test, expect } from 'bun:test';
import { Window } from 'happy-dom';
import '../../services/indesign/happy-dom'; // DOMParser do bun (adaptador)
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ebooksApi } from '../../api/ebooks-api';
import { StyleProvider } from '../../context/StyleContext';
import { NotificationProvider } from '../../context/NotificationContext';

const win = new Window();
Object.assign(globalThis, { window: win, document: win.document, NodeFilter: win.NodeFilter, HTMLAnchorElement: win.HTMLAnchorElement, IS_REACT_ACT_ENVIRONMENT: true });
const { useEbookWork } = await import('./useEbookWork');

const ch = (title: string, body: string) => `<p class="chapter-break-h1" data-title="${title}"></p><h1>${title}</h1><p>${body}</p>`;
const BOOK = ch('Um', 'texto um') + ch('Dois', 'texto dois');
const wait = (ms: number) => act(async () => { await Bun.sleep(ms); });

async function withBook(run: (work: () => ReturnType<typeof useEbookWork>) => Promise<void>, api: Partial<typeof ebooksApi> = {}) {
    const original = { ...ebooksApi };
    const never = () => new Promise<never>(() => {});
    Object.assign(ebooksApi, { get: never, getHistory: never, heartbeat: never, releasePresence: () => {}, saveContent: async () => {}, ...api });
    const client = new QueryClient();
    client.setQueryData(['ebook-content', '978'], { content: BOOK, source: 'saved' });
    let work!: ReturnType<typeof useEbookWork>;
    function Harness() { work = useEbookWork('978'); return null; }
    const root = createRoot(document.createElement('div'));
    act(() => { root.render(<QueryClientProvider client={client}><NotificationProvider><StyleProvider><Harness /></StyleProvider></NotificationProvider></QueryClientProvider>); });
    try {
        await run(() => work);
    } finally {
        act(() => root.unmount());
        client.clear();
        Object.assign(ebooksApi, original);
    }
}

test('operação iniciada antes de se escrever: o texto novo mantém-se quando ela termina', () => withBook(async (work) => {
    act(() => work().setActiveChapterIndex(0));
    const before = work(); // o que uma operação com await (índice pelo PDF, page-list) guardou ao começar
    act(() => work().setHtmlContent(ch('Um', 'texto um NOVO')));
    await wait(900); // o debounce passa a edição ao livro
    act(() => { before.handleReplaceInWholeBook('texto dois', 'texto trocado'); });
    expect(work().fullHtmlContent).toContain('NOVO');
    expect(work().fullHtmlContent).toContain('texto trocado');
}));

test('operação iniciada noutro capítulo: o capítulo aberto não muda quando ela termina', () => withBook(async (work) => {
    act(() => work().setActiveChapterIndex(0));
    const before = work();
    act(() => work().setActiveChapterIndex(1));
    act(() => { before.handleReplaceInWholeBook('texto dois', 'texto trocado'); });
    expect(work().activeChapterIndex).toBe(1);
}));

test('assistente: aplicar é recusado se o livro mudou enquanto se guardava a versão anterior', () => {
    let release!: () => void;
    const saving = new Promise<void>((r) => { release = r; });
    return withBook(async (work) => {
        act(() => work().setActiveChapterIndex(0));
        const applied = work().handleApplyAiPlan({ rules: [], styles: [], edits: [], ops: [{ type: 'rename_chapter', index: 1, title: 'Outro' }] } as never, 'x', { get: () => '', set: () => {} });
        act(() => work().setHtmlContent(ch('Um', 'texto um NOVO')));
        await wait(900);
        await act(async () => { release(); await applied; });
        expect((await applied).status).toBe('invalid');
        expect(work().fullHtmlContent).toContain('NOVO');
        expect(work().fullHtmlContent).not.toContain('Outro');
    }, { saveContent: async () => { await saving; return { data: { filename: 'content_1.html.gz' } }; }, setHistoryLabel: async () => {}, addAiChange: async () => {} } as never);
});

/** Escrever enquanto corre uma operação longa: quem começou antes tem de ver (e nunca apagar) o que se escreveu entretanto. */
import { test, expect } from 'bun:test';
import { Window } from 'happy-dom';
import '../../services/indesign/happy-dom'; // DOMParser do bun (adaptador)
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ebooksApi } from '../../api/ebooks-api';
import { decompressHtml } from '../../utils/compression';
import { drafts } from '../../utils/local-draft';
import { StyleProvider } from '../../context/StyleContext';
import { NotificationProvider } from '../../context/NotificationContext';

const win = new Window();
Object.assign(globalThis, { window: win, document: win.document, NodeFilter: win.NodeFilter, HTMLAnchorElement: win.HTMLAnchorElement, IS_REACT_ACT_ENVIRONMENT: true });
const { useEbookWork } = await import('./useEbookWork');

const ch = (title: string, body: string) => `<p class="chapter-break-h1" data-title="${title}"></p><h1>${title}</h1><p>${body}</p>`;
const BOOK = ch('Um', 'texto um') + ch('Dois', 'texto dois');
const wait = (ms: number) => act(async () => { await Bun.sleep(ms); });

async function withBook(run: (work: () => ReturnType<typeof useEbookWork>, leave: () => void, enter: () => void) => Promise<void>, api: Partial<typeof ebooksApi> = {}, startChapter?: (count: number) => number) {
    const original = { ...ebooksApi };
    const never = () => new Promise<never>(() => {});
    const getContent = async () => ({ data: { content: BOOK, filename: 'v1' } });
    Object.assign(ebooksApi, { getContent, get: never, getHistory: never, heartbeat: never, releasePresence: () => {}, saveContent: async () => {}, ...api });
    const client = new QueryClient();
    let work!: ReturnType<typeof useEbookWork>;
    function Harness() { work = useEbookWork('978', undefined, startChapter); return null; }
    const root = createRoot(document.createElement('div'));
    const enter = () => act(() => { root.render(<QueryClientProvider client={client}><NotificationProvider><StyleProvider><Harness /></StyleProvider></NotificationProvider></QueryClientProvider>); });
    enter();
    await wait(5); // o texto chega do servidor
    try {
        await run(() => work, () => act(() => root.render(null)), enter);
    } finally {
        act(() => root.unmount());
        await Bun.sleep(30); // a gravação da saída e a libertação do livro acabam antes de se repor a API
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

/** Sair com texto por gravar: `log` guarda a ordem dos pedidos; `finish` conclui a gravação. */
function exitApi() {
    const log: string[] = [];
    let finish!: (error?: Error) => void;
    const saving = new Promise<void>((ok, fail) => { finish = (e) => (e ? fail(e) : ok()); });
    const api = { saveContent: async () => { log.push('gravar'); await saving; log.push('gravado'); }, releasePresence: () => { log.push('libertar'); } } as never;
    return { log, finish: (e?: Error) => act(async () => { finish(e); await Bun.sleep(20); }), api };
}
const edit = (work: () => ReturnType<typeof useEbookWork>) => {
    act(() => work().setActiveChapterIndex(0));
    act(() => work().setHtmlContent(ch('Um', 'texto um NOVO')));
};

test('sair do livro: só se liberta para outro utilizador depois de a gravação terminar', () => {
    const { log, finish, api } = exitApi();
    return withBook(async (work, leave) => {
        edit(work);
        leave();
        await wait(50);
        expect(log).toEqual(['gravar']);
        await finish();
        expect(log).toEqual(['gravar', 'gravado', 'libertar']);
    }, api);
});

test('sair do livro: sem nada por gravar, ou se a gravação falhar, liberta na mesma', async () => {
    const clean = exitApi();
    await withBook(async (_work, leave) => { leave(); await wait(10); expect(clean.log).toEqual(['libertar']); }, clean.api);
    const failed = exitApi();
    await withBook(async (work, leave) => { edit(work); leave(); await wait(50); await failed.finish(new Error('rede')); expect(failed.log).toEqual(['gravar', 'libertar']); }, failed.api);
});

test('voltar a abrir o livro antes de a gravação terminar: não se liberta o que está outra vez aberto', () => {
    const { log, finish, api } = exitApi();
    return withBook(async (work, leave, enter) => {
        edit(work);
        leave();
        enter();
        await wait(50);
        await finish();
        expect(log).toContain('gravado');
        expect(log).not.toContain('libertar');
    }, api);
});

/** Servidor com o Histórico de um livro: `saved` são as gravações, por ordem. */
function historyApi(over: Partial<{ fail: boolean }> = {}) {
    const saved: string[] = [];
    const OLD = ch('Um', 'texto ANTIGO') + ch('Dois', 'texto dois');
    const api = {
        getContent: async (_isbn: string, filename?: string) => ({ data: { content: filename ? OLD : BOOK, filename: filename ?? 'v1' } }),
        saveContent: async (_isbn: string, content: string) => { if (over.fail) throw new Error('rede'); saved.push(decompressHtml(content)); },
    } as never;
    return { saved, api };
}

test('restaurar uma versão: guarda primeiro o texto atual, grava a versão e o que se escreve logo a seguir conta', () => {
    const { saved, api } = historyApi();
    window.confirm = () => true;
    return withBook(async (work) => {
        edit(work);
        await act(async () => { await work().loadHistoryFile('velho'); });
        expect(saved).toHaveLength(2);
        expect(saved[0]).toContain('NOVO');
        expect(saved[1]).toContain('ANTIGO');
        act(() => work().setHtmlContent(work().fullHtmlContent.replace('ANTIGO', 'ANTIGO e escrito a seguir')));
        expect(work().getLatestHtmlContent()).toContain('escrito a seguir');
    }, api);
});

test('restaurar uma versão: se o texto atual não ficar guardado, não o substitui', () => {
    const { api } = historyApi({ fail: true });
    window.confirm = () => true;
    return withBook(async (work) => {
        edit(work);
        await act(async () => { await work().loadHistoryFile('velho'); });
        expect(work().getLatestHtmlContent()).toContain('NOVO');
        expect(work().getLatestHtmlContent()).not.toContain('ANTIGO');
    }, api);
});

test('reabrir o livro: mostra o que está no servidor, mesmo gravado entretanto por outra pessoa', () => {
    let server = BOOK;
    return withBook(async (work, leave, enter) => {
        leave();
        server = BOOK.replace('texto dois', 'texto do colega');
        await wait(20);
        enter();
        await wait(20);
        expect(work().fullHtmlContent).toContain('texto do colega');
    }, { getContent: async () => ({ data: { content: server, filename: 'v' } }) } as never);
});

test('reabrir o livro antes de a gravação da saída acabar: espera por ela e mostra o texto novo', () => {
    let server = BOOK;
    let finish!: () => void;
    const saving = new Promise<void>((r) => { finish = r; });
    return withBook(async (work, leave, enter) => {
        edit(work);
        leave();
        await wait(5);
        enter();
        await wait(50);
        expect(work().fullHtmlContent).toBe('');
        await act(async () => { finish(); await Bun.sleep(20); });
        expect(work().fullHtmlContent).toContain('NOVO');
    }, {
        getContent: async () => ({ data: { content: server, filename: 'v' } }),
        saveContent: async (_isbn: string, content: string) => { await saving; server = decompressHtml(content); },
    } as never);
});

test('perder a vez de editar: passa a leitura, não grava e o que faltava gravar fica no rascunho local', async () => {
    let canEdit = true;
    const kept: string[] = [];
    const save = drafts.save;
    drafts.save = async (_isbn, html) => { kept.push(html); };
    const { saved, api } = historyApi();
    try {
        await withBook(async (work) => {
            edit(work);
            expect(work().readOnly).toBe(false);
            canEdit = false; // o portátil acordou e outra pessoa ficou com o livro
            await wait(5200);
            expect(work().readOnly).toBe(true);
            expect(work().presence.lost).toBe(true);
            expect(kept.at(-1)).toContain('NOVO');
            act(() => work().saveContent());
        }, { ...(api as object), heartbeat: async () => ({ data: { canEdit, holderEmail: 'Ana', others: ['Ana'] } }) } as never);
    } finally { drafts.save = save; }
    expect(saved).toEqual([]);
}, 10_000);

test('abrir o livro: vai logo para o capítulo pedido, ou para o livro todo sem nenhum', async () => {
    const seen: string[] = [];
    await withBook(async (work) => {
        expect(work().activeChapterIndex).toBe(1);
        expect(work().htmlContent).toContain('texto dois');
        expect(work().htmlContent).not.toContain('texto um');
        expect(work().getLatestHtmlContent()).toContain('texto um');
    }, {}, (count) => { seen.push(String(count)); return count - 1; });
    expect(seen).toEqual(['2']);
    await withBook(async (work) => { expect(work().activeChapterIndex).toBe(-1); });
});

test('título acabado de inserir, ainda vazio: fica no livro enquanto se edita', () => withBook(async (work) => {
    act(() => work().setActiveChapterIndex(0));
    const typed = `${ch('Um', 'texto um NOVO')}<h2></h2>`;
    act(() => work().setHtmlContent(typed));
    await wait(900);
    expect(work().htmlContent).toBe(typed); // igual ao que o editor tem → não recarrega (cursor e desfazer ficam)
    expect(work().fullHtmlContent).toContain('<h2></h2>');
}));

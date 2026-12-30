/** Página inicial: um pedido que falha tem de se ver, e o editor adianta-se quando a lista já está no ecrã. */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { authApi } from '../api/auth-api';
import { ebooksApi } from '../api/ebooks-api';
import { AuthProvider } from '../context/AuthContext';
import { NotificationProvider } from '../context/NotificationContext';
import { HomePage } from './HomePage';
import { pages } from './routes';

const win = new Window();
const globals = { window: win, document: win.document, localStorage: win.localStorage, HTMLElement: win.HTMLElement, Node: win.Node, IS_REACT_ACT_ENVIRONMENT: true };
const before = Object.keys(globals).map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)] as const);
const originalPages = { ...pages };
let editorLoads = 0;
const originalApi = { ...ebooksApi }, originalRefresh = authApi.refresh;
beforeAll(() => {
    Object.assign(globalThis, globals);
    pages.work = (async () => { editorLoads++; }) as unknown as typeof pages.work;
});
afterAll(() => {
    Object.assign(ebooksApi, originalApi);
    Object.assign(pages, originalPages);
    authApi.refresh = originalRefresh;
    for (const [n, d] of before) { if (d) Object.defineProperty(globalThis, n, d); else delete (globalThis as Record<string, unknown>)[n]; }
});

const book = (isbn: string) => ({ ebook_isbn: isbn, title: `Livro ${isbn}`, author: 'A', status: 'in_progress', deleted_at: new Date().toISOString() });
const settle = () => act(async () => { await Bun.sleep(20); });

async function withHome(run: (host: HTMLElement, click: (title: string) => Promise<void>) => Promise<void>, ai = false) {
    const { createRoot } = await import('react-dom/client');
    authApi.refresh = (async () => ({ data: { accessToken: 't', user: { id: 1, email: 'a@t.pt', role: 'user', name: 'A' }, ai } })) as unknown as typeof authApi.refresh;
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => root.render(
        <MemoryRouter><QueryClientProvider client={client}><AuthProvider><NotificationProvider><HomePage /></NotificationProvider></AuthProvider></QueryClientProvider></MemoryRouter>));
    await settle();
    const click = async (title: string) => {
        const button = host.querySelector<HTMLElement>(`button[title="${title}"]`);
        if (!button) throw new Error(`Sem botão "${title}"`);
        await act(async () => button.click());
        await settle();
    };
    try { await run(host, click); } finally { await act(async () => root.unmount()); host.remove(); client.clear(); }
}

test('concluir um livro que o servidor recusa mostra o erro', async () => {
    Object.assign(ebooksApi, {
        getAll: async () => ({ data: { data: [book('1')] } }), getTrash: async () => ({ data: { data: [] } }),
        updateStatus: async () => { throw new Error('500'); },
    });
    await withHome(async (host, click) => {
        await click('Concluir');
        await click('Confirmar conclusão');
        expect(host.textContent).toContain('Erro ao alterar o estado de Livro 1');
    });
});

test('esvaziar a reciclagem com uma falha a meio: a lista atualiza-se e diz quantos ficaram', async () => {
    let trash = ['1', '2', '3'].map(book);
    Object.assign(ebooksApi, {
        getAll: async () => ({ data: { data: [] } }), getTrash: async () => ({ data: { data: trash } }),
        permanentDelete: async (isbn: string) => {
            if (isbn === '1') throw new Error('500');
            await Bun.sleep(5); // acaba depois da falha
            trash = trash.filter((b) => b.ebook_isbn !== isbn);
        },
    });
    await withHome(async (host, click) => {
        await click('Reciclagem');
        await click('Eliminar tudo');
        await click('Confirmar eliminação de tudo');
        expect(host.textContent).toContain('1 de 3 ebooks não foram eliminados');
        expect(host.textContent).toContain('Livro 1');
        expect(host.textContent).not.toContain('Livro 2');
    });
});

test('com a lista no ecrã, o código do editor descarrega-se à parte', async () => {
    let answer = () => {};
    Object.assign(ebooksApi, {
        getAll: () => new Promise((r) => { answer = () => r({ data: { data: [book('1')] } }); }), getTrash: async () => ({ data: { data: [] } }),
    });
    editorLoads = 0;
    await withHome(async (host) => {
        await act(async () => { await Bun.sleep(300); });
        expect(editorLoads).toBe(0); // primeiro a lista
        await act(async () => { answer(); await Bun.sleep(300); });
        expect(host.textContent).toContain('Livro 1');
        expect(editorLoads).toBe(1);
    });
});

test('o Bruno só aparece com a IA configurada', async () => {
    Object.assign(ebooksApi, { getAll: async () => ({ data: { data: [] } }), getTrash: async () => ({ data: { data: [] } }) });
    for (const ai of [false, true]) await withHome(async (host) => { expect(!!host.querySelector('[aria-label="Bruno"]')).toBe(ai); }, ai);
});

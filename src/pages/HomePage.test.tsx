/** Página inicial: um pedido que falha tem de se ver. */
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

const win = new Window();
const globals = { window: win, document: win.document, localStorage: win.localStorage, HTMLElement: win.HTMLElement, Node: win.Node, IS_REACT_ACT_ENVIRONMENT: true };
const before = Object.keys(globals).map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)] as const);
const originalApi = { ...ebooksApi }, originalRefresh = authApi.refresh;
beforeAll(() => { Object.assign(globalThis, globals); });
afterAll(() => {
    Object.assign(ebooksApi, originalApi);
    authApi.refresh = originalRefresh;
    for (const [n, d] of before) { if (d) Object.defineProperty(globalThis, n, d); else delete (globalThis as Record<string, unknown>)[n]; }
});

const book = (isbn: string) => ({ ebook_isbn: isbn, title: `Livro ${isbn}`, author: 'A', status: 'in_progress', deleted_at: new Date().toISOString() });
const settle = () => act(async () => { await Bun.sleep(20); });

async function withHome(run: (host: HTMLElement, click: (title: string) => Promise<void>) => Promise<void>) {
    const { createRoot } = await import('react-dom/client');
    authApi.refresh = (async () => ({ data: { accessToken: 't', user: { id: 1, email: 'a@t.pt', role: 'user', name: 'A' } } })) as unknown as typeof authApi.refresh;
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

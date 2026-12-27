/** O Painel tem a mesma barra do topo que a página inicial: criar e importar livros funciona a partir dele. */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { authApi } from '../api/auth-api';
import { ebooksApi } from '../api/ebooks-api';
import { AuthProvider } from '../context/AuthContext';
import { NotificationProvider } from '../context/NotificationContext';
import { PainelPage } from './PainelPage';

const win = new Window();
const globals = { window: win, document: win.document, localStorage: win.localStorage, HTMLElement: win.HTMLElement, Node: win.Node, IS_REACT_ACT_ENVIRONMENT: true };
const before = Object.keys(globals).map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)] as const);
const originalApi = { ...ebooksApi }, originalRefresh = authApi.refresh;
beforeAll(() => {
    Object.assign(globalThis, globals);
    for (const name of Object.keys(ebooksApi)) Object.assign(ebooksApi, { [name]: () => new Promise(() => {}) }); // sem servidor
});
afterAll(() => {
    Object.assign(ebooksApi, originalApi);
    authApi.refresh = originalRefresh;
    for (const [n, d] of before) { if (d) Object.defineProperty(globalThis, n, d); else delete (globalThis as Record<string, unknown>)[n]; }
});

test('o Painel mostra a barra: novo ebook, avisos e menu com as importações', async () => {
    const { createRoot } = await import('react-dom/client');
    authApi.refresh = (async () => ({ data: { accessToken: 't', user: { id: 1, email: 'a@t.pt', role: 'admin', name: 'Ana' } } })) as unknown as typeof authApi.refresh;
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const settle = () => act(async () => { await Bun.sleep(20); });
    try {
        await act(async () => root.render(
            <MemoryRouter initialEntries={['/painel']}><QueryClientProvider client={client}><AuthProvider><NotificationProvider><PainelPage /></NotificationProvider></AuthProvider></QueryClientProvider></MemoryRouter>));
        await settle();
        expect(host.querySelector('nav')!.textContent).toContain('Novo Ebook');
        expect(host.querySelector('button[title="Avisos"]')).not.toBeNull();
        expect(host.querySelector('button[aria-label="Voltar"]')).not.toBeNull();
        await act(async () => host.querySelector<HTMLElement>('button[title="Ana"]')!.click());
        const picked: Element[] = [];
        host.querySelectorAll<HTMLInputElement>('input[type="file"][accept=".epub"]').forEach((input) => { input.click = () => { picked.push(input); }; });
        for (const label of ['Importação EPUB 2.0', 'Importação InDesign']) {
            if (!host.textContent!.includes(label)) await act(async () => host.querySelector<HTMLElement>('button[title="Ana"]')!.click());
            await act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent === label)!.click());
        }
        expect(new Set(picked).size).toBe(2);
    } finally { await act(async () => root.unmount()); host.remove(); client.clear(); }
});

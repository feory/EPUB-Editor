/** Entrar: volta-se ao endereço pedido, e um servidor a reiniciar não é o mesmo que não ter sessão. */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { authApi } from '../api/auth-api';
import { ebooksApi } from '../api/ebooks-api';
import { ProtectedRoute } from '../components/ProtectedRoute';
import { AuthProvider } from '../context/AuthContext';
import { LoginPage } from './LoginPage';

const win = new Window();
const globals = { window: win, document: win.document, HTMLElement: win.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true };
const before = Object.keys(globals).map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)] as const);
const originalAuth = { ...authApi }, originalHealth = ebooksApi.getHealth;
beforeAll(() => { Object.assign(globalThis, globals); });
afterAll(() => {
    Object.assign(authApi, originalAuth);
    ebooksApi.getHealth = originalHealth;
    for (const [n, d] of before) { if (d) Object.defineProperty(globalThis, n, d); else delete (globalThis as Record<string, unknown>)[n]; }
});

const session = { data: { accessToken: 't', user: { id: 1, email: 'a@t.pt', role: 'user', name: 'A' } } };
const refused = (status?: number) => Object.assign(new Error('falhou'), { isAxiosError: true, response: status ? { status } : undefined });

/** Abre a aplicação em `address`; `answers` = as respostas seguidas da renovação da sessão ao arrancar. */
async function open(address: string, answers: (typeof session | Error)[], run: (host: HTMLElement) => Promise<void>) {
    const { createRoot } = await import('react-dom/client');
    Object.assign(authApi, {
        refresh: async () => { const a = answers.length > 1 ? answers.shift()! : answers[0]; if (a instanceof Error) throw a; return a; },
        login: async () => session,
    });
    ebooksApi.getHealth = (async () => ({ data: {} })) as unknown as typeof ebooksApi.getHealth;
    const Page = () => { const l = useLocation(); return <p>{`em ${l.pathname}${l.search}`}</p>; };
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    await act(async () => root.render(
        <MemoryRouter initialEntries={[address]}><QueryClientProvider client={new QueryClient()}><AuthProvider><Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="*" element={<ProtectedRoute><Page /></ProtectedRoute>} />
        </Routes></AuthProvider></QueryClientProvider></MemoryRouter>));
    await act(async () => { await Bun.sleep(10); });
    try { await run(host); } finally { await act(async () => root.unmount()); host.remove(); }
}

test('sem sessão: pede o login e depois abre o endereço pedido', () => open('/work/978?p=2', [refused(401)], async (host) => {
    const form = host.querySelector('form')!;
    await act(async () => { form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }) as unknown as Event); await Bun.sleep(5); });
    expect(host.textContent).toBe('em /work/978?p=2');
}));

test('abrir /login com sessão válida entra logo', () => open('/login', [session], async (host) => {
    expect(host.textContent).toBe('em /');
}));

test('servidor a reiniciar ao abrir: espera por ele em vez de pedir o login', () => open('/work/978', [refused(502), session], async (host) => {
    expect(host.querySelector('form')).toBeNull();
    expect(host.textContent).toContain('servidor');
    await act(async () => { await Bun.sleep(2100); });
    expect(host.textContent).toBe('em /work/978');
}));

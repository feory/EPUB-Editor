/** Um aviso no ecrã só pode redesenhar os avisos, não a página inteira que os usa. */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act, memo } from 'react';
import { NotificationProvider, useNotification } from './NotificationContext';

const win = new Window();
const names = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'] as const;
const before = names.map((n) => Object.getOwnPropertyDescriptor(globalThis, n));
beforeAll(() => { Object.assign(globalThis, { window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true }); });
afterAll(() => names.forEach((n, i) => before[i] ? Object.defineProperty(globalThis, n, before[i]!) : delete (globalThis as Record<string, unknown>)[n]));

test('mostrar e fechar um aviso não redesenha quem usa useNotification', async () => {
    const { createRoot } = await import('react-dom/client');
    let renders = 0;
    let api!: ReturnType<typeof useNotification>;
    const Page = memo(() => { api = useNotification(); renders++; return null; });
    const host = document.createElement('div');
    const root = createRoot(host);
    await act(async () => root.render(<NotificationProvider><Page /></NotificationProvider>));
    let id = '';
    await act(async () => { id = api.showNotification('success', 'Gravado', 0); });
    expect(host.textContent).toContain('Gravado');
    await act(async () => { api.hideNotification(id); });
    await act(async () => { await new Promise((r) => setTimeout(r, 320)); }); // o aviso só sai ao fim da animação: sem esperar, o temporizador rebentava noutro teste
    expect(host.textContent).not.toContain('Gravado');
    expect(renders).toBe(1);
    await act(async () => root.unmount());
});

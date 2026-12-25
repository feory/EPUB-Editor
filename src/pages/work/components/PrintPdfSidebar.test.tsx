/** Painel do PDF: um carregamento que o servidor recusa tem de se ver. */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { ebooksApi } from '../../../api/ebooks-api';
import { NotificationProvider } from '../../../context/NotificationContext';
import { PrintPdfSidebar } from './PrintPdfSidebar';

const win = new Window();
const globals = { window: win, document: win.document, HTMLElement: win.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true };
const before = Object.keys(globals).map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)] as const);
const original = { ...ebooksApi };
beforeAll(() => { Object.assign(globalThis, globals); });
afterAll(() => {
    Object.assign(ebooksApi, original);
    for (const [n, d] of before) { if (d) Object.defineProperty(globalThis, n, d); else delete (globalThis as Record<string, unknown>)[n]; }
});

test('carregar o PDF falha: mostra o erro e volta a deixar tentar', async () => {
    const { createRoot } = await import('react-dom/client');
    Object.assign(ebooksApi, { getPrintPdf: async () => ({ status: 204 }), uploadPrintPdf: async () => { throw new Error('413'); } });
    let generated = 0;
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    await act(async () => root.render(<NotificationProvider><PrintPdfSidebar isbn="sem-pdf" onClose={() => {}} onPdfUploaded={() => { generated++; }} width={400} onResize={() => {}} /></NotificationProvider>));
    const input = host.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [new File(['%PDF'], 'a.pdf')] });
    await act(async () => { input.dispatchEvent(new win.Event('change', { bubbles: true }) as unknown as Event); await Bun.sleep(10); });
    expect(host.textContent).toContain('Não foi possível guardar o PDF');
    expect([...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Carregar PDF'))!.disabled).toBe(false);
    expect(generated).toBe(0);
    await act(async () => root.unmount());
});

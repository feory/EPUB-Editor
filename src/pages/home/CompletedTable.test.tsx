/** A lista de livros vem sem a sinopse: a janela de informações vai buscá-la. */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ebooksApi, type Ebook } from '../../api/ebooks-api';
import { MetadataViewModal } from './CompletedTable';

const win = new Window();
const names = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'] as const;
const before = names.map((n) => Object.getOwnPropertyDescriptor(globalThis, n));
const originalGet = ebooksApi.get;
beforeAll(() => { Object.assign(globalThis, { window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true }); });
afterAll(() => {
    ebooksApi.get = originalGet;
    names.forEach((n, i) => before[i] ? Object.defineProperty(globalThis, n, before[i]!) : delete (globalThis as Record<string, unknown>)[n]);
});

test('informações do livro: mostra a sinopse vinda do livro completo', async () => {
    const { createRoot } = await import('react-dom/client');
    const row = { ebook_isbn: '978', title: 'T', author: 'A' } as Ebook;
    ebooksApi.get = (async () => ({ data: { data: { ...row, description: 'Era uma vez' } } })) as unknown as typeof ebooksApi.get;
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    await act(async () => root.render(<QueryClientProvider client={new QueryClient()}><MetadataViewModal ebook={row} onClose={() => {}} /></QueryClientProvider>));
    expect(host.textContent).toContain('A carregar…');
    await act(async () => { await Bun.sleep(10); });
    expect(host.textContent).toContain('Era uma vez');
    await act(async () => root.unmount());
});

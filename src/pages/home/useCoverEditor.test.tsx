/** Abrir a capa de um livro logo a seguir à de outro: a resposta atrasada do primeiro não pode aparecer no segundo. */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ebooksApi, type Ebook } from '../../api/ebooks-api';
import { NotificationProvider } from '../../context/NotificationContext';
import { useCoverEditor } from './useCoverEditor';

const win = new Window();
const names = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'] as const;
const before = names.map((n) => Object.getOwnPropertyDescriptor(globalThis, n));
const originalGet = ebooksApi.getCover, create = URL.createObjectURL, revoke = URL.revokeObjectURL;
beforeAll(() => { Object.assign(globalThis, { window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true }); });
afterAll(() => {
    ebooksApi.getCover = originalGet;
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    names.forEach((n, i) => before[i] ? Object.defineProperty(globalThis, n, before[i]!) : delete (globalThis as Record<string, unknown>)[n]);
});

test('a capa atrasada do primeiro livro é ignorada, e não fica na memória', async () => {
    const { createRoot } = await import('react-dom/client');
    const answer: Record<string, (v: unknown) => void> = {};
    ebooksApi.getCover = ((isbn: string) => new Promise((r) => { answer[isbn] = r; })) as unknown as typeof ebooksApi.getCover;
    const live = new Set<string>();
    Object.assign(URL, {
        createObjectURL: (b: { of: string }) => { live.add(`blob:${b.of}`); return `blob:${b.of}`; },
        revokeObjectURL: (u: string) => { live.delete(u); },
    });
    let cover!: ReturnType<typeof useCoverEditor>;
    const Page = () => { cover = useCoverEditor(); return cover.element; };
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    await act(async () => root.render(<QueryClientProvider client={new QueryClient()}><NotificationProvider><Page /></NotificationProvider></QueryClientProvider>));
    const book = (isbn: string) => ({ ebook_isbn: isbn, title: isbn, author: 'A' }) as Ebook;
    await act(async () => { void cover.open(book('A')); });
    await act(async () => { void cover.open(book('B')); });
    await act(async () => { answer.B({ data: { of: 'B' } }); });
    await act(async () => { answer.A({ data: { of: 'A' } }); });
    expect(host.querySelector('img[alt="Capa"]')?.getAttribute('src')).toBe('blob:B');
    expect([...live]).toEqual(['blob:B']);
    await act(async () => root.unmount());
});

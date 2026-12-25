import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { entryOf } from '../utils/app-entry';
import { NewVersionNotice } from './NewVersionNotice';

const win = new Window();
const names = ['window', 'document', 'fetch', 'IS_REACT_ACT_ENVIRONMENT'] as const;
const before = names.map((n) => Object.getOwnPropertyDescriptor(globalThis, n));
const page = (entry: string) => `<!doctype html><script type="module" crossorigin src="${entry}"></script><link rel="stylesheet" href="/assets/index-x.css">`;
let served = page('/assets/index-aaa.js');
beforeAll(() => {
    Object.assign(globalThis, { window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true, fetch: async () => new Response(served) });
    win.document.head.innerHTML = '<script type="module" src="/assets/index-aaa.js"></script>';
});
afterAll(() => names.forEach((n, i) => before[i] ? Object.defineProperty(globalThis, n, before[i]!) : delete (globalThis as Record<string, unknown>)[n]));

test('entryOf: o ficheiro de entrada, em produção e em desenvolvimento', () => {
    expect(entryOf(page('/assets/index-abc.js'))).toBe('/assets/index-abc.js');
    expect(entryOf('<script type="module">import x</script>\n<script type="module" src="/src/main.tsx"></script>')).toBe('/src/main.tsx');
    expect(entryOf('<html>erro</html>')).toBeNull();
});

test('avisa quando o servidor passa a ter outra versão, e só nessa altura', async () => {
    const { createRoot } = await import('react-dom/client');
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const back = () => act(async () => { win.document.dispatchEvent(new win.Event('visibilitychange')); await Bun.sleep(5); }); // voltar ao separador
    await act(async () => root.render(<NewVersionNotice />));
    await back();
    expect(host.textContent).toBe('');
    served = '<html>502</html>';
    await back();
    expect(host.textContent).toBe('');
    served = page('/assets/index-bbb.js');
    await back();
    expect(host.textContent).toContain('versão nova');
    await act(async () => root.unmount());
});

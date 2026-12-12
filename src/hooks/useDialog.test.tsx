import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { useDialog } from './useDialog';

const win = new Window();
const names = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'] as const;
const before = names.map((n) => Object.getOwnPropertyDescriptor(globalThis, n));
beforeAll(() => { Object.assign(globalThis, { window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true }); });
afterAll(() => names.forEach((n, i) => before[i] ? Object.defineProperty(globalThis, n, before[i]!) : delete (globalThis as Record<string, unknown>)[n]));

const key = async (k: string, init: { shiftKey?: boolean } = {}) => {
    const e = new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
    await act(async () => { (win.document.activeElement ?? win.document.body).dispatchEvent(e); });
};

test('useDialog: nome, foco para dentro, Tab preso, Escape fecha e devolve o foco', async () => {
    const { createRoot } = await import('react-dom/client');
    const doc = win.document as unknown as Document;
    const opener = doc.body.appendChild(doc.createElement('button'));
    opener.focus();
    const host = doc.body.appendChild(doc.createElement('div'));
    const root = createRoot(host);
    let closed = 0;
    function Modal() {
        const ref = useDialog(() => { closed++; });
        return createElement('div', { ref }, createElement('h2', null, 'Título'), createElement('button', { id: 'a' }), createElement('button', { id: 'b' }));
    }
    await act(async () => root.render(createElement(Modal)));

    const panel = host.firstElementChild as HTMLElement;
    expect(panel.getAttribute('role')).toBe('dialog');
    expect(doc.getElementById(panel.getAttribute('aria-labelledby')!)?.textContent).toBe('Título');
    expect(doc.activeElement).toBe(panel);

    await key('Tab', { shiftKey: true });
    expect(doc.activeElement?.id).toBe('b');
    await key('Tab');
    expect(doc.activeElement?.id).toBe('a');

    await key('Escape');
    expect(closed).toBe(1);
    await act(async () => root.unmount());
    await Promise.resolve();
    expect(doc.activeElement).toBe(opener);
});

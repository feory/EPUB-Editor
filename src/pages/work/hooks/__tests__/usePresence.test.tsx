/** A presença pergunta ao servidor de 5 em 5 segundos: sem novidades, a página do editor não se redesenha. */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { ebooksApi, type PresenceStatus } from '../../../../api/ebooks-api';
import { NotificationProvider } from '../../../../context/NotificationContext';
import { usePresence, type PresenceState } from '../usePresence';

const win = new Window();
const names = ['window', 'document', 'setInterval', 'IS_REACT_ACT_ENVIRONMENT'] as const;
const before = names.map((n) => Object.getOwnPropertyDescriptor(globalThis, n));
const original = { ...ebooksApi };
let beat = () => {};
beforeAll(() => { Object.assign(globalThis, { window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true, setInterval: (fn: () => void) => { beat = fn; return 0; } }); });
afterAll(() => {
    Object.assign(ebooksApi, original);
    names.forEach((n, i) => before[i] ? Object.defineProperty(globalThis, n, before[i]!) : delete (globalThis as Record<string, unknown>)[n]);
});

test('respostas iguais não redesenham; uma diferente sim', async () => {
    const { createRoot } = await import('react-dom/client');
    let status = { canEdit: true, holderEmail: 'a@t.pt', others: ['b@t.pt'] } as PresenceStatus;
    Object.assign(ebooksApi, { heartbeat: async () => ({ data: structuredClone(status) }), releasePresence: () => {} });
    let renders = 0;
    let state!: PresenceState;
    const Page = () => { state = usePresence('978'); renders++; return null; };
    const root = createRoot(document.createElement('div'));
    await act(async () => root.render(<NotificationProvider><Page /></NotificationProvider>));
    expect(state.others).toEqual(['b@t.pt']);
    const settled = renders;
    const first = state;
    for (let i = 0; i < 5; i++) await act(async () => beat());
    expect(state).toBe(first);
    expect(renders - settled).toBeLessThanOrEqual(1); // o React pode chamar o componente uma vez antes de desistir
    status = { ...status, others: ['b@t.pt', 'c@t.pt'] };
    await act(async () => beat());
    expect(state.others).toEqual(['b@t.pt', 'c@t.pt']);
    await act(async () => root.unmount());
});

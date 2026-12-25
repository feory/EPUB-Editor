/**
 * Corretor: se o servidor recusar guardar o resultado, o utilizador tem de o saber, e a cache desta sessão mantém-se
 * (senão a verificação seguinte repetia todos os pedidos).
 */
import { test, expect, spyOn } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const win = new Window();
Object.assign(globalThis, { window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true });
const { useEbookGrammar } = await import('../useEbookGrammar');
const { ebooksApi } = await import('../../../../api/ebooks-api');

test('gravação recusada: avisa e a cache da sessão fica', async () => {
    const spies = [
        spyOn(ebooksApi, 'getGrammar').mockImplementation((async () => ({ data: { matches: [], cache: {} } })) as never),
        spyOn(ebooksApi, 'saveGrammar').mockImplementation((async () => { throw new Error('400'); }) as never),
    ];
    const notices: string[] = [];
    let grammar!: ReturnType<typeof useEbookGrammar>;
    function Harness() {
        grammar = useEbookGrammar({ isbn: '1', showNotification: (type, message) => { notices.push(`${type}: ${message}`); } });
        return null;
    }
    const root = createRoot(document.createElement('div'));
    await act(async () => { root.render(<QueryClientProvider client={new QueryClient()}><Harness /></QueryClientProvider>); });
    await act(async () => { grammar.handleSaveGrammar([], { h1: [{ message: 'm' }] }); await new Promise((r) => setTimeout(r, 20)); });
    expect(notices).toEqual(['error: Não foi possível guardar o resultado do corretor. Ao recarregar a página, perde-se.']);
    expect(Object.keys(grammar.grammarCache)).toEqual(['h1']);
    act(() => root.unmount());
    spies.forEach((s) => s.mockRestore());
});

// Página de aprovação do texto alternativo (CLI do skill): sem atividade, o servidor fecha e `done` rejeita.
import { test, expect } from 'bun:test';
import { reviewAlts } from '../../../../.claude/skills/epub-indesign/alt';

test('reviewAlts: sem pedidos durante idleMs rejeita e fecha o servidor', async () => {
    const { url, done } = reviewAlts('Livro', [], {}, () => {}, {}, 30);
    await expect(done).rejects.toThrow('sem atividade');
    await expect(fetch(url)).rejects.toThrow();
});

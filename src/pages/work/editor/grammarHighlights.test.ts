import { test, expect, beforeAll } from 'bun:test';
import { Window } from 'happy-dom';
import { createGrammarHighlights } from './grammarHighlights';
import type { GrammarMatch } from '../hooks/useEbookGrammar';

const win = new Window();
beforeAll(() => { (globalThis as Record<string, unknown>).NodeFilter = win.NodeFilter; });

const issue = (paragraphIndex: number, text: string, word: string, spelling = false): GrammarMatch => ({
    message: `erro em ${word}`, paragraphIndex, rule: { issueType: spelling ? 'misspelling' : 'grammar' },
    context: { text, offset: text.indexOf(word), length: word.length },
});

function setup() {
    const body = win.document.createElement('div') as unknown as HTMLElement;
    body.innerHTML = '<p>O gato comeu o peixe.</p><p>Ele dormio muito.</p>';
    const edits: string[] = [];
    const grammar = createGrammarHighlights(() => body, (change) => { edits.push('edit'); change(); });
    const marks = () => Array.from(body.querySelectorAll('.grammar-error-highlight'), (s) => `${s.getAttribute('data-error-index')}:${s.textContent}`);
    return { body, grammar, marks, edits };
}

const issues = [issue(0, 'O gato comeu o peixe.', 'gato'), issue(0, 'O gato comeu o peixe.', 'peixe'), issue(1, 'Ele dormio muito.', 'dormio', true)];

test('show desenha uma marca por problema, com o índice da lista', () => {
    const { grammar, marks } = setup();
    grammar.show(issues, 'all', 0);
    expect(marks()).toEqual(['0:gato', '1:peixe', '2:dormio']);
});

test('resolver tira a marca e renumera; a lista que a página guarda a seguir não redesenha', () => {
    const { body, grammar, marks } = setup();
    grammar.show(issues, 'all', 0);
    const kept = body.querySelector('[data-error-index="2"]');
    grammar.resolve([0]);
    expect(marks()).toEqual(['0:peixe', '1:dormio']);
    grammar.show(issues.filter((_, i) => i !== 0), 'all', 0); // o que useEbookGrammar guarda depois de resolver
    expect(body.querySelector('[data-error-index="1"]')).toBe(kept); // a mesma marca: não houve redesenho
});

test('aplicar a sugestão troca o texto num passo de desfazer e renumera', () => {
    const { body, grammar, marks, edits } = setup();
    grammar.show(issues, 'all', 0);
    grammar.apply(2, 'dormiu');
    expect(edits).toEqual(['edit']);
    expect(body.textContent).toContain('Ele dormiu muito.');
    expect(marks()).toEqual(['0:gato', '1:peixe']);
});

test('filtro só esconde; mudar de capítulo ou de lista redesenha; hide limpa', () => {
    const { body, grammar, marks } = setup();
    grammar.show(issues, 'spelling', 0);
    const style = (i: number) => (body.querySelector(`[data-error-index="${i}"]`) as HTMLElement).style.textDecoration;
    expect([style(0), style(2)]).toEqual(['none', '']);
    const first = body.querySelector('[data-error-index="0"]');
    grammar.show(issues, 'all', 3);
    expect(body.querySelector('[data-error-index="0"]')).not.toBe(first);
    grammar.hide();
    expect(marks()).toEqual([]);
});

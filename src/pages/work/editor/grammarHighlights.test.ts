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

/** Problema como o LanguageTool o devolve: `offset` no parágrafo e um contexto cortado à volta. */
const at = (paragraphIndex: number, text: string, offset: number, length: number): GrammarMatch => {
    const from = Math.max(0, offset - 40), to = Math.min(text.length, offset + length + 40);
    const lead = from > 0 ? '...' : '';
    return { message: 'x', paragraphIndex, offset, length, context: { text: `${lead}${text.slice(from, to)}${to < text.length ? '...' : ''}`, offset: lead.length + offset - from, length } };
};
const page = (html: string) => {
    const s = setup();
    s.body.innerHTML = html;
    const marked = () => Array.from(s.body.querySelectorAll('.grammar-error-highlight'), (m) => { m.setAttribute('data-x', ''); const out = s.body.innerHTML.split('data-x=""')[0].replace(/<[^>]*>|<[^>]*$/g, '').length; m.removeAttribute('data-x'); return `${out}:${m.textContent}`; });
    return { ...s, marked };
};

test('palavra repetida: marca e corrige a ocorrência com o erro, não a primeira', () => {
    const text = 'A casa era a casa a que ele voltava, e a outra casa a venda.';
    const { body, grammar, marked } = page(`<p>${text}</p>`);
    grammar.show([at(0, text, text.lastIndexOf('casa'), 4), at(0, text, text.lastIndexOf(' a ') + 1, 1)], 'all', 0);
    expect(marked()).toEqual([`${text.lastIndexOf('casa')}:casa`, `${text.lastIndexOf(' a ') + 1}:a`]);
    expect(grammar.apply(1, 'à')).toBe(true);
    expect(grammar.apply(0, 'moradia')).toBe(true);
    expect(body.textContent).toBe('A casa era a casa a que ele voltava, e a outra moradia à venda.');
});

test('palavra partida por itálico: marca as duas partes e corrige-a inteira', () => {
    const { body, grammar, marks } = page('<p>Ele dor<em>mio</em> muito.</p>');
    grammar.show([at(0, 'Ele dormio muito.', 4, 6)], 'all', 0);
    expect(marks()).toEqual(['0:dor', '0:mio']);
    expect(grammar.apply(0, 'dormiu')).toBe(true);
    expect(body.textContent).toBe('Ele dormiu muito.');
    expect(marks()).toEqual([]);
});

test('texto editado antes do erro: segue a palavra; noutro capítulo (outro texto no mesmo parágrafo) não marca nem aplica', () => {
    const text = 'O gato viu o rato e depois o gato fugio para casa.';
    const issue = at(0, text, text.lastIndexOf('gato'), 4);
    const edited = page(`<p>Ontem à noite, ${text}</p>`);
    edited.grammar.show([issue], 'all', 0);
    expect(edited.marked()).toEqual([`${'Ontem à noite, '.length + text.lastIndexOf('gato')}:gato`]);
    const other = page('<p>Era uma vez um gato que não gostava de leite nem de peixe.</p>');
    other.grammar.show([issue], 'all', 1);
    expect(other.marks()).toEqual([]);
    expect(other.grammar.apply(0, 'cão')).toBe(false);
    expect(other.edits).toEqual([]);
});

test('durante a verificação (hold) os lotes não desenham; o resultado final desenha-se uma vez', () => {
    const { body, grammar, marks } = setup();
    grammar.hold(true);
    grammar.show(issues.slice(0, 1), 'all', 0);
    grammar.show(issues.slice(0, 2), 'all', 0);
    expect(body.innerHTML).not.toContain('grammar-error-highlight');
    grammar.hold(false);
    grammar.show(issues, 'all', 0);
    expect(marks()).toEqual(['0:gato', '1:peixe', '2:dormio']);
});

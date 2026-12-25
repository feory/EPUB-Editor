import { test, expect, spyOn } from 'bun:test';
import '../services/indesign/happy-dom'; // DOMParser no bun
import { surveyBook } from './book-survey';

const chapter = (title: string, body: string, tag = 'h1') =>
    `<p class="chapter-break-${tag}" data-title="${title}"></p><${tag}>${title}</${tag}>${body}`;

const parts = [
    chapter('Um', '<p class="chapter-anchor" id="a"></p><p>texto um</p><p class="p-quote p-small">citação</p>'),
    chapter('Sub', '<p>texto dois</p><p>texto três</p><div class="box"><p>dentro</p></div>', 'h2'),
];

test('capítulos: índice, título e nível', () => {
    expect(surveyBook(parts).chapters).toEqual([
        { index: 0, title: 'Um', level: 'h1' },
        { index: 1, title: 'Sub', level: 'h2' },
    ]);
});

test('blocos: contagem, nº de capítulos e exemplos, do mais frequente ao menos', () => {
    const { blocks } = surveyBook(parts);
    expect(blocks.find((b) => b.key === 'p')).toEqual({ key: 'p', count: 3, inChapters: 2, samples: ['texto um', 'texto dois'] });
    expect(blocks.find((b) => b.key === 'p.p-quote.p-small')).toEqual({ key: 'p.p-quote.p-small', count: 1, inChapters: 1, samples: ['citação'] });
    expect(blocks[0].key).toBe('p');
});

test('marcadores/âncoras não contam; só filhos diretos (parágrafo em caixa fica de fora)', () => {
    const keys = surveyBook(parts).blocks.map((b) => b.key);
    expect(keys.some((k) => k.includes('chapter-'))).toBe(false);
    expect(surveyBook(parts).blocks.find((b) => b.key === 'p')?.count).toBe(3);
    expect(keys).toContain('div.box');
});

test('tables: em qualquer sítio, agrupadas por forma, fundo das células e borda', () => {
    const cell = (bg: string, t: string) => `<td style="background-color: ${bg};">${t}</td>`;
    const box = (t: string) => `<div class="noBreak"><table><tbody><tr>${cell('#e6e6e6', t)}</tr></tbody></table></div>`;
    const grid = `<table><tbody><tr><th style="background-color: #000000;">A</th><th style="background-color: #000000;">B</th></tr><tr>${cell('#ffffff', 'x')}${cell('#ffffff', 'y')}</tr><tr>${cell('#ffffff', 'z')}${cell('#e6e6e6', 'w')}</tr></tbody></table>`;
    const bare = '<table style="border-width: 0;"><tbody><tr><td>sem borda</td></tr></tbody></table>';
    const { tables } = surveyBook([chapter('Um', box('DEFINIÇÃO') + grid), chapter('Dois', box('NOTA') + bare)]);
    expect(tables[0]).toEqual({ shape: '1x1', count: 2, inChapters: 2, background: ['#e6e6e6'], border: '1px solid #333 (CSS base, em cada célula)', inside: ['div.noBreak'], sizes: ['1x1'], samples: ['DEFINIÇÃO', 'NOTA'] });
    expect(tables.find((t) => t.shape === 'grelha')).toMatchObject({ background: ['#ffffff', '#000000', '#e6e6e6'], inside: ['body'], sizes: ['3x2'] });
    expect(tables.find((t) => t.samples[0] === 'sem borda')).toMatchObject({ border: 'border-width: 0', background: [] });
});

test('maxBlocks corta os mais raros e diz quantos ficaram de fora', () => {
    const s = surveyBook(parts, '', 2);
    expect(s.blocks).toHaveLength(2);
    expect(s.omittedBlocks).toBeGreaterThan(0);
});

test('estilos do utilizador vêm do CSS do livro', () => {
    const css = '/* === ESTILOS PERSONALIZADOS === */\n    .p-destaque { font-size: 0.9em }\n';
    expect(surveyBook(parts, css).customStyles).toEqual(['p-destaque']);
    expect(surveyBook(parts).customStyles).toEqual([]);
});

test('allowedClasses: editor (sem as estruturais) + estilos do utilizador', () => {
    const css = '/* === ESTILOS PERSONALIZADOS === */\n    .p-destaque { font-size: 0.9em }\n';
    const { allowedClasses } = surveyBook(parts, css);
    expect(allowedClasses).toContain('p-quote');
    expect(allowedClasses).toContain('p-destaque');
    expect(allowedClasses).not.toContain('footnote');
    expect(allowedClasses).not.toContain('chapter-break');
});

test('styleRules: o corpo da regra de cada classe permitida que a tem no CSS', () => {
    const css = '/* === ESTILOS DE PARÁGRAFO === */\n    .p-quote { font-size: 0.85em !important; }\n';
    const { styleRules } = surveyBook(parts, css);
    expect(styleRules['p-quote']).toBe('font-size: 0.85em !important;');
    expect(styleRules['p-small']).toBeUndefined();
});

test('styleRules inclui as regras dos títulos h1–h3', () => {
    const css = '/* === PARÁGRAFOS === */\n    h2 { font-size: 1.5em; }\n';
    expect(surveyBook(parts, css).styleRules.h2).toBe('font-size: 1.5em;');
});

test('inlineStyles: os style inline mais comuns de cada padrão (só se houver)', () => {
    const withStyle = [chapter('Um', '<p style="margin-left: 2.15em;">a</p><p style="margin-left: 2.15em;">b</p><p style="color: red;">c</p><p>d</p>')];
    const p = surveyBook(withStyle).blocks.find((b) => b.key === 'p')!;
    expect(p.inlineStyles).toEqual([{ style: 'margin-left: 2.15em;', count: 2 }, { style: 'color: red;', count: 1 }]);
    expect(surveyBook(parts).blocks.find((b) => b.key === 'p')!.inlineStyles).toBeUndefined();
});

test('o livro lê-se uma vez por resumo, e o mesmo livro não se volta a ler', () => {
    const book = [chapter('Dez', '<p><span style="color:red">a</span></p>'), chapter('Onze', '<p>b</p>')];
    const parse = spyOn(DOMParser.prototype, 'parseFromString');
    try {
        const first = surveyBook(book, '.p-x { color: red; }');
        expect(parse).toHaveBeenCalledTimes(2);
        expect(surveyBook([...book], '.p-x { color: red; }')).toEqual(first);
        expect(parse).toHaveBeenCalledTimes(2);
        expect(surveyBook([book[0]], '.p-x { color: red; }').chapters).toHaveLength(1); // o livro mudou: volta a ler
        expect(parse).toHaveBeenCalledTimes(3);
        expect(first.inlineSpans).toHaveLength(1);
    } finally { parse.mockRestore(); }
});

import { expect, test } from 'bun:test';
import { groupClasses, parseClassStyles, styleOf } from './epub-class-styles';

const target = (css: string, name = 'x') => styleOf(parseClassStyles(css), name).target;

test('sugestão a partir do CSS da classe', () => {
    expect(target('p.x { font-size: 0.8em; }')).toBe('p-small');
    expect(target('p.x { font-size: 1.0em; }')).toBe('');
    expect(target('p.x { text-align: center; font-weight: bold; text-indent: 0 }')).toBe('p-center p-bold');
    expect(target('.x { font-style: italic; text-indent: 1.3em }')).toBe('p-indent p-italic');
    expect(target('p.x { font-weight: 700; font-style: italic }')).toBe('p-bold-italic');
    // nomes reais da plataforma antiga, com os destinos que o utilizador já tinha escolhido
    expect(target('p.x{ margin-left: 30px !important; line-height:1.32em; font-size:0.95em !important; }')).toBe('p-quote');
    expect(target('p.x { padding-top: 1.2em; /*margin-bottom:0px;*/ text-indent:0; line-height:1.28em; }')).toBe('p-top p-non-indent');
    // abertura de capítulo: 6em não é um espaço entre parágrafos
    expect(target('p.x { margin-top: 6em; margin-bottom: 1.2em; margin-left: 0em; text-indent:0em; }')).toBe('p-non-indent');
    expect(target('p.x { margin: 0.0px 0.0px 12.0px 30.0px }')).toBe('p-quote');
});

test('em linha: só capitular e texto pequeno; contentores e seletores compostos não sugerem nada', () => {
    expect(target('span.x { font-size: 3em; float: left; font-weight: bold }')).toBe('drop-cap');
    expect(target('span.x { font-size: .8em }')).toBe('p-small');
    expect(target('span.x { font-weight: bold }')).toBe('');
    expect(target('div.x { margin-left: 4em }')).toBe('');
    expect(target('div.x{page-break-inside: avoid;}')).toBe('noBreak');
    expect(target('p.x{page-break-inside: avoid;}')).toBe('');
    expect(target('table.x td { text-align: center }')).toBe('');
});

test('mesmo aspeto = mesma assinatura, sem ligar à ordem nem à escrita; uma diferença separa', () => {
    const s = parseClassStyles(`p.a { font-size: 1.0em; color: #000 } p.b { color:#000; FONT-SIZE:1em; } p.c { font-size:1em; color:#111 }
        span.d { font-size:1em; color:#000 } span.e {} /* p.f { color: red } */`);
    expect(styleOf(s, 'a').signature).toBe(styleOf(s, 'b').signature);
    expect(new Set(['a', 'c', 'd'].map(n => styleOf(s, n).signature)).size).toBe(3);
    expect(['e', 'f'].map(n => styleOf(s, n).signature)).toEqual(['', '']);
    expect(styleOf(parseClassStyles('p.a { color: #001 }'), 'a').signature).not.toBe(styleOf(parseClassStyles('p.a { color: #1 }'), 'a').signature);
});

test('groupClasses: junta os iguais, soma os usos e deixa à parte os que não têm grupo', () => {
    const c = (name: string, count: number, group?: string) => ({ name, count, group });
    const groups = groupClasses([c('h1', 9), c('p1', 5, 'A'), c('h2', 4), c('p2', 6, 'A'), c('s1', 1, ''), c('s2', 1, '')]);
    expect(groups.map(g => [g.classes.map(x => x.name).join(), g.count])).toEqual([['p1,p2', 11], ['h1', 9], ['h2', 4], ['s1,s2', 2]]);
});

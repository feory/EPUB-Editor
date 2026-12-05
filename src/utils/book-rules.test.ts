import { test, expect } from 'bun:test';
import '../services/indesign/happy-dom'; // DOMParser no bun
import { runRules, validateRules, type BookRule } from './book-rules';

const chapter = (title: string, body: string, tag = 'h1') =>
    `<p class="chapter-break-${tag}" data-title="${title}"></p><${tag}>${title}</${tag}>${body}`;

const firstAfterHeading: BookRule = {
    select: { tag: ['p'], afterHeading: ['h1', 'h2'] },
    action: { type: 'addClass', value: 'p-non-indent' },
};

test('afterHeading: só o 1.º parágrafo a seguir ao título, em todos os capítulos', () => {
    const parts = [chapter('Um', '<p>a</p><p>b</p>'), chapter('Dois', '<p>c</p><p>d</p>')];
    const { parts: out, reports } = runRules(parts, [firstAfterHeading]);
    expect(out[0]).toContain('<p class="p-non-indent">a</p><p>b</p>');
    expect(out[1]).toContain('<p class="p-non-indent">c</p><p>d</p>');
    expect(reports[0].changed).toBe(2);
    expect(reports[0].chapters).toEqual([0, 1]);
});

test('afterHeading: salta âncora, pagebreak e vazios entre o título e o parágrafo', () => {
    const parts = [chapter('Um', '<p class="chapter-anchor" id="idx-anchor-1"></p><p><span class="pagebreak" data-page="9"></span></p><hr><p>texto</p>')];
    const { parts: out } = runRules(parts, [firstAfterHeading]);
    expect(out[0]).toContain('<p class="p-non-indent">texto</p>');
});

test('afterHeading: h1 seguido de h2 — o parágrafo é o 1.º depois do h2, não do h1', () => {
    const parts = [chapter('Um', '<h2>Sub</h2><p>a</p>')];
    expect(runRules(parts, [firstAfterHeading]).parts[0]).toContain('<p class="p-non-indent">a</p>');
    const onlyH1: BookRule = { select: { tag: ['p'], afterHeading: ['h1'] }, action: { type: 'addClass', value: 'p-non-indent' } };
    expect(runRules(parts, [onlyH1]).reports[0].changed).toBe(0);
});

test('idempotente: 2.ª corrida não muda nada e devolve as mesmas strings', () => {
    const once = runRules([chapter('Um', '<p>a</p>')], [firstAfterHeading]).parts;
    const twice = runRules(once, [firstAfterHeading]);
    expect(twice.reports[0].changed).toBe(0);
    expect(twice.parts).toEqual(once);
});

test('partes sem alterações ficam intactas (mesma string, sem reserializar)', () => {
    const odd = '<p>a  <br>b</p>';
    const parts = [odd, chapter('Dois', '<p>c</p>')];
    expect(runRules(parts, [firstAfterHeading]).parts[0]).toBe(odd);
});

test('addClass p-indent tira p-non-indent (e vice-versa)', () => {
    const rule: BookRule = { select: { tag: ['p'] }, action: { type: 'addClass', value: 'p-indent' } };
    const { parts } = runRules(['<p class="p-non-indent p-small">a</p>'], [rule]);
    expect(parts[0]).toBe('<p class="p-small p-indent">a</p>');
});

test('removeClass tira o atributo class quando fica vazio', () => {
    const rule: BookRule = { select: { tag: ['p'], hasClass: ['p-small'] }, action: { type: 'removeClass', value: 'p-small' } };
    expect(runRules(['<p class="p-small">a</p><p>b</p>'], [rule]).parts[0]).toBe('<p>a</p><p>b</p>');
});

test('hasClass / noClass', () => {
    const rule: BookRule = { select: { tag: ['p'], hasClass: ['p-bold'], noClass: ['p-center'] }, action: { type: 'addClass', value: 'p-top' } };
    const { parts } = runRules(['<p class="p-bold">a</p><p class="p-bold p-center">b</p><p>c</p>'], [rule]);
    expect(parts[0]).toBe('<p class="p-bold p-top">a</p><p class="p-bold p-center">b</p><p>c</p>');
});

test('retag mantém classes e conteúdo (p-bold → h3)', () => {
    const rule: BookRule = { select: { tag: ['p'], hasClass: ['p-bold'] }, action: { type: 'retag', to: 'h3' } };
    const { parts, reports } = runRules(['<p class="p-bold">Título <em>x</em></p>'], [rule]);
    expect(parts[0]).toBe('<h3 class="p-bold">Título <em>x</em></h3>');
    expect(reports[0].samples[0].after).toBe('<h3 class="p-bold">Título <em>x</em></h3>');
});

test('delete apaga e o exemplo fica com "depois" vazio', () => {
    const rule: BookRule = { select: { tag: ['p'], hasClass: ['lixo'] }, action: { type: 'delete' } };
    const { parts, reports } = runRules(['<p class="lixo">x</p><p>y</p>'], [rule]);
    expect(parts[0]).toBe('<p>y</p>');
    expect(reports[0].samples[0]).toEqual({ chapter: 0, before: '<p class="lixo">x</p>', after: '' });
});

test('chapters / exceptChapters filtram por índice', () => {
    const parts = [chapter('Um', '<p>a</p>'), chapter('Índice', '<p>b</p>'), chapter('Três', '<p>c</p>')];
    const rule: BookRule = { select: { ...firstAfterHeading.select, exceptChapters: [1] }, action: firstAfterHeading.action };
    const { reports } = runRules(parts, [rule]);
    expect(reports[0].chapters).toEqual([0, 2]);
    const only = runRules(parts, [{ ...rule, select: { ...rule.select, exceptChapters: undefined, chapters: [1] } }]);
    expect(only.reports[0].chapters).toEqual([1]);
});

test('marcadores de capítulo e âncoras nunca são tocados', () => {
    const rule: BookRule = { select: { tag: ['p'] }, action: { type: 'addClass', value: 'p-center' } };
    const part = chapter('Um', '<p class="chapter-anchor" id="x"></p><p>a</p>');
    const { parts } = runRules([part], [rule]);
    expect(parts[0]).toContain('<p class="chapter-break-h1" data-title="Um"></p>');
    expect(parts[0]).toContain('<p class="chapter-anchor" id="x"></p>');
    expect(parts[0]).toContain('<p class="p-center">a</p>');
});

test('deep: por omissão ignora parágrafos em caixas; com deep entra', () => {
    const part = '<p>a</p><div class="box"><p>b</p></div>';
    const rule: BookRule = { select: { tag: ['p'] }, action: { type: 'addClass', value: 'p-small' } };
    expect(runRules([part], [rule]).parts[0]).toBe('<p class="p-small">a</p><div class="box"><p>b</p></div>');
    expect(runRules([part], [{ ...rule, select: { tag: ['p'], deep: true } }]).parts[0]).toBe('<p class="p-small">a</p><div class="box"><p class="p-small">b</p></div>');
});

test('as regras correm em sequência: a 2.ª vê o resultado da 1.ª', () => {
    const rules: BookRule[] = [
        { select: { tag: ['p'], hasClass: ['p-bold'] }, action: { type: 'retag', to: 'h3' } },
        { select: { tag: ['h3'] }, action: { type: 'addClass', value: 'p-center' } },
    ];
    expect(runRules(['<p class="p-bold">T</p>'], rules).parts[0]).toBe('<h3 class="p-bold p-center">T</h3>');
});

test('validação: devolve erros e não altera nada', () => {
    const parts = ['<p>a</p>'];
    const bad: BookRule[] = [
        { select: { tag: ['h2'] }, action: { type: 'delete' } },
        { select: { tag: ['p'] }, action: { type: 'retag', to: 'h2' } }, // h2 só a partir de h3–h6
        { select: { tag: ['p'] }, action: { type: 'addClass', value: 'chapter-break-h1' } },
        { select: { tag: ['p'], deep: true, afterHeading: ['h1'] }, action: { type: 'addClass', value: 'p-small' } },
        { select: { tag: [] }, action: { type: 'addClass', value: 'p-small' } },
    ];
    const res = runRules(parts, bad);
    expect(res.errors).toHaveLength(5);
    expect(res.parts).toBe(parts);
});

test('validação: classe desconhecida só com catálogo', () => {
    const rule: BookRule = { select: { tag: ['p'] }, action: { type: 'addClass', value: 'p-inventada' } };
    expect(validateRules([rule])).toEqual([]);
    expect(validateRules([rule], new Set(['p-small']))).toEqual(['regra 1: classe desconhecida "p-inventada"']);
});

test('removeStyle: tira só as propriedades pedidas do style inline (caso do avanço por margin-left)', () => {
    const rule: BookRule = { select: { tag: ['p'], hasStyle: ['margin-left'] }, action: { type: 'removeStyle', props: ['margin-left'] } };
    const { parts, reports } = runRules(['<p style="margin-left: 2.15em;">a</p><p style="margin-left: 1em; color: red;">b</p><p>c</p>'], [rule]);
    expect(parts[0]).toBe('<p>a</p><p style="color: red;">b</p><p>c</p>');
    expect(reports[0].changed).toBe(2);
});

test('removeStyle: idempotente e hasStyle não apanha blocos sem essa propriedade', () => {
    const rule: BookRule = { select: { tag: ['p'] }, action: { type: 'removeStyle', props: ['text-indent'] } };
    const part = '<p style="margin-left: 2em;">a</p>';
    const res = runRules([part], [rule]);
    expect(res.reports[0].changed).toBe(0);
    expect(res.parts[0]).toBe(part);
    const only: BookRule = { select: { tag: ['p'], hasStyle: ['text-indent'] }, action: { type: 'addClass', value: 'p-small' } };
    expect(runRules([part], [only]).reports[0].changed).toBe(0);
});

test('removeStyle: propriedades inválidas → erro', () => {
    const bad = [
        { select: { tag: ['p'] }, action: { type: 'removeStyle', props: [] } },
        { select: { tag: ['p'] }, action: { type: 'removeStyle', props: ['margin-left: 1em'] } },
        { select: { tag: ['p'], hasStyle: ['Margin Left'] }, action: { type: 'delete' } },
    ] as unknown as BookRule[];
    expect(validateRules(bad).length).toBeGreaterThanOrEqual(3);
});

test('startsWith aponta para UM título; maiúsculas e espaços repetidos não contam', () => {
    const rule: BookRule = { select: { tag: ['h3'], startsWith: 'teste  SALTO' }, action: { type: 'retag', to: 'h2' } };
    const { parts, reports } = runRules(['<h3>Outro</h3><h3>TESTE salto de nivel</h3>'], [rule]);
    expect(parts[0]).toBe('<h3>Outro</h3><p class="chapter-break-h2" data-title="TESTE salto de nivel"></p><h2>TESTE salto de nivel</h2>');
    expect(reports[0].changed).toBe(1);
});

test('retag para h2: só a partir de h3–h6; startsWith curto demais é erro', () => {
    const fromP: BookRule = { select: { tag: ['p'] }, action: { type: 'retag', to: 'h2' } };
    expect(runRules(['<p>a</p>'], [fromP]).errors).toEqual(['regra 1: retag para h2 só a partir de h3–h6']);
    expect(runRules(['<h3>a</h3>'], [{ select: { tag: ['h3', 'h4'] }, action: { type: 'retag', to: 'h2' } }]).errors).toEqual([]);
    expect(validateRules([{ select: { tag: ['h3'], startsWith: 'a' }, action: { type: 'retag', to: 'h2' } }])).toHaveLength(1);
});

test('retag para h2 cria o marcador de capítulo antes do título (a fronteira tracejada)', () => {
    const rule: BookRule = { select: { tag: ['h3'], startsWith: 'Novo' }, action: { type: 'retag', to: 'h2' } };
    const { parts, reports } = runRules(['<h3>Outro</h3><h3>Novo "capítulo"</h3><p>texto</p>'], [rule]);
    expect(parts[0]).toBe('<h3>Outro</h3><p class="chapter-break-h2" data-title="Novo &quot;capítulo&quot;"></p><h2>Novo "capítulo"</h2><p>texto</p>');
    expect(reports[0].changed).toBe(1);
    expect(runRules(parts, [rule]).reports[0].changed).toBe(0); // idempotente: já não há h3 com esse texto
});

test('afterClass: só o parágrafo a seguir a um bloco com TODAS as classes; ignora os com outro estilo via noClass', () => {
    const rule: BookRule = { select: { tag: ['p'], afterClass: ['p-top', 'p-bottom', 'p-bold'], noClass: ['p-center'] }, action: { type: 'addClass', value: 'p-indent' } };
    const parts = [chapter('Um',
        '<p class="p-top p-bottom p-bold">Sub</p><p>a</p><p>b</p>'
        + '<p class="p-top p-bold">Meio</p><p>c</p>'
        + '<p class="p-top p-bottom p-bold">Sub2</p><p class="p-center">d</p>')];
    const out = runRules(parts, [rule]).parts[0];
    expect(out).toContain('<p class="p-indent">a</p><p>b</p>');
    expect(out).toContain('<p>c</p>'); // o bloco anterior só tem p-top + p-bold
    expect(out).toContain('<p class="p-center">d</p>');
    expect(validateRules([{ ...rule, select: { ...rule.select, deep: true } }]).length).toBeGreaterThan(0);
});

test('afterClass + following: todos os parágrafos até ao próximo bloco igual, título ou fim do capítulo', () => {
    const rule: BookRule = { select: { tag: ['p'], afterClass: ['p-top', 'p-bottom', 'p-bold'], following: true, noClass: ['p-center'] }, action: { type: 'addClass', value: 'p-indent' } };
    const sub = 'class="p-top p-bottom p-bold"';
    const parts = [
        chapter('Um', `<p ${sub}>S1</p><p>a</p><p>b</p><p class="p-center">c</p><p>d</p><p ${sub}>S2</p><p>e</p><h3>T</h3><p>f</p>`),
        chapter('Dois', '<p>g</p>'),
    ];
    const out = runRules(parts, [rule]).parts;
    expect(out[0]).toContain('<p class="p-indent">a</p><p class="p-indent">b</p><p class="p-center">c</p><p class="p-indent">d</p>');
    expect(out[0]).toContain('<p class="p-indent">e</p><h3>T</h3><p>f</p>'); // o h3 fecha a zona
    expect(out[1]).toContain('<p>g</p>'); // outro capítulo: não herda
    expect(validateRules([{ select: { tag: ['p'], following: true }, action: rule.action }]).length).toBeGreaterThan(0);
});

test('beforeClass: o bloco imediatamente seguinte tem as classes (o inverso de afterClass)', () => {
    const rule: BookRule = { select: { tag: ['p'], beforeClass: ['p-quote'] }, action: { type: 'addClass', value: 'p-bottom' } };
    const out = runRules([chapter('Um', '<p>a</p><p class="p-quote">q</p><p>b</p><hr><p class="p-quote">q2</p>')], [rule]).parts[0];
    expect(out).toContain('<p class="p-bottom">a</p><p class="p-quote">q</p><p class="p-bottom">b</p><hr>'); // b: salta o hr até ao p-quote seguinte
    expect(out).not.toContain('<p class="p-quote p-bottom">'); // os próprios p-quote não são apanhados (o seguinte de q é b)
    expect(validateRules([{ ...rule, select: { ...rule.select, deep: true } }]).length).toBeGreaterThan(0);
});

test('startsCase: a 1.ª letra do texto, sem contar aspas, travessões nem números', () => {
    const rule: BookRule = { select: { tag: ['p'], hasClass: ['p-quote'], startsCase: 'lower' }, action: { type: 'removeClass', value: 'p-indent' } };
    const html = '<p class="p-quote p-indent">Começa</p><p class="p-quote p-indent">continua</p><p class="p-quote p-indent">«ainda minúscula»</p><p class="p-quote p-indent">— Árvore</p><p class="p-quote p-indent">123</p><p class="p-indent">minúscula sem p-quote</p>';
    const out = runRules([chapter('Um', html)], [rule]).parts[0];
    expect(out).toContain('<p class="p-quote p-indent">Começa</p><p class="p-quote">continua</p><p class="p-quote">«ainda minúscula»</p>');
    expect(out).toContain('<p class="p-quote p-indent">— Árvore</p><p class="p-quote p-indent">123</p><p class="p-indent">minúscula sem p-quote</p>'); // maiúscula, sem letras e sem p-quote ficam
    const upper = runRules([chapter('Um', html)], [{ ...rule, select: { ...rule.select, startsCase: 'upper' } }]).parts[0];
    expect(upper).toContain('<p class="p-quote">Começa</p><p class="p-quote p-indent">continua</p>');
    expect(upper).toContain('<p class="p-quote">— Árvore</p>');
    expect(validateRules([{ ...rule, select: { ...rule.select, startsCase: 'x' as 'lower' } }]).length).toBeGreaterThan(0);
});

test('startsNumber: parágrafos que começam por um algarismo (sem contar espaços)', () => {
    const rule: BookRule = { select: { tag: ['p'], startsNumber: true }, action: { type: 'wrap', tag: 'strong' } };
    const html = '<p>1. Introdução</p><p> 2) Segundo</p><p>Capítulo 3</p><p>— 4 travessão</p>';
    const out = runRules([chapter('Um', html)], [rule]).parts[0];
    expect(out).toContain('<p><strong>1. Introdução</strong></p><p><strong> 2) Segundo</strong></p><p>Capítulo 3</p><p>— 4 travessão</p>');
    expect(validateRules([{ ...rule, select: { ...rule.select, startsNumber: false as unknown as true } }]).length).toBeGreaterThan(0);
    // "." = só numeração: número + ponto + espaço
    const numbered = '<p>1. Introdução</p><p>5.2. Entrevista motivacional</p><p>1.1.3. Três níveis</p><p>5.2 Sem ponto final</p><p>12. Doze</p><p>1.5 milhões</p><p>1948. Foi</p><p>1948 foi</p><p>2) Dois</p>';
    const dot = runRules([chapter('Um', numbered)], [{ ...rule, select: { tag: ['p'], startsNumber: '.' } }]).parts[0];
    expect(dot).toContain('<p><strong>1. Introdução</strong></p><p><strong>5.2. Entrevista motivacional</strong></p><p><strong>1.1.3. Três níveis</strong></p><p>5.2 Sem ponto final</p><p><strong>12. Doze</strong></p><p>1.5 milhões</p><p><strong>1948. Foi</strong></p><p>1948 foi</p><p>2) Dois</p>');
    const paren = runRules([chapter('Um', numbered)], [{ ...rule, select: { tag: ['p'], startsNumber: ')' } }]).parts[0];
    expect(paren).toContain('<p>1948 foi</p><p><strong>2) Dois</strong></p>');
    expect(validateRules([{ ...rule, select: { tag: ['p'], startsNumber: ':' as '.' } }]).length).toBeGreaterThan(0);
});

test('insideClass + position notFirst: do 2.º parágrafo em diante dentro de cada caixa', () => {
    const rule: BookRule = { select: { tag: ['p'], deep: true, insideClass: ['box'], position: 'notFirst' }, action: { type: 'addClass', value: 'p-small' } };
    const html = '<p>fora 1</p><p>fora 2</p><div class="box"><p>c1</p><p>c2</p><p>c3</p></div><div class="box b-caixa"><p>d1</p><p>d2</p></div>';
    const out = runRules([chapter('Um', html)], [rule]).parts[0];
    expect(out).toContain('<p>fora 1</p><p>fora 2</p><div class="box"><p>c1</p><p class="p-small">c2</p><p class="p-small">c3</p></div><div class="box b-caixa"><p>d1</p><p class="p-small">d2</p></div>');
    expect(validateRules([{ ...rule, select: { ...rule.select, deep: undefined } }]).length).toBeGreaterThan(0); // insideClass precisa de deep
});

test('shape + cellBackground: tabelas de uma célula cinzenta; células por fundo', () => {
    const cell = (bg: string, t: string) => `<td style="background-color: ${bg};">${t}</td>`;
    const html = `<div class="noBreak"><table><tbody><tr>${cell('#E6E6E6', 'caixa')}</tr></tbody></table></div>`
        + `<table><tbody><tr>${cell('#ffffff', 'branca')}</tr></tbody></table>`
        + `<table><tbody><tr>${cell('#e6e6e6', 'a')}${cell('#e6e6e6', 'b')}</tr><tr>${cell('#e6e6e6', 'c')}${cell('#000000', 'd')}</tr></tbody></table>`;
    const rule: BookRule = { select: { tag: ['table'], deep: true, shape: '1x1', cellBackground: '#e6e6e6' }, action: { type: 'addClass', value: 'p-small' } };
    const out = runRules([chapter('Um', html)], [rule]).parts[0];
    expect(out.match(/<table class="p-small">/g)?.length).toBe(1);
    expect(out).toContain('<div class="noBreak"><table class="p-small">');
    const grid = runRules([chapter('Um', html)], [{ ...rule, select: { tag: ['table'], deep: true, shape: 'grelha' } }]).parts[0];
    expect(grid.match(/<table class="p-small">/g)?.length).toBe(1);
    const cells = runRules([chapter('Um', html)], [{ select: { tag: ['td'], deep: true, cellBackground: '#e6e6e6' }, action: { type: 'removeStyle', props: ['background-color'] } }]).parts[0];
    expect(cells.match(/<td>/g)?.length).toBe(4); // a caixa (maiúsculas também) + a, b, c; d (#000000) e a branca ficam
    expect(validateRules([{ ...rule, select: { tag: ['p'], shape: '1x1' } }]).length).toBeGreaterThan(0);
    expect(validateRules([{ ...rule, select: { tag: ['table'], cellBackground: 'url(x)' } }]).length).toBeGreaterThan(0);
});

test('notAfterClass: com hasClass igual apanha o PRIMEIRO de cada sequência seguida (o início do capítulo conta)', () => {
    const rule: BookRule = { select: { tag: ['p'], hasClass: ['p-quote'], notAfterClass: ['p-quote'] }, action: { type: 'addClass', value: 'p-top' } };
    const out = runRules([chapter('Um', '<p class="p-quote">q1</p><p class="p-quote">q2</p><p>t</p><p class="p-quote">q3</p><hr><p class="p-quote">q4</p><h3>T</h3><p class="p-quote">q5</p>')], [rule]).parts[0];
    expect(out).toContain('<p class="p-quote p-top">q1</p><p class="p-quote">q2</p>'); // 1.º do capítulo; q2 segue um p-quote
    expect(out).toContain('<p class="p-quote p-top">q3</p><hr><p class="p-quote">q4</p>'); // q3 abre outra sequência; q4 continua-a (o hr salta-se)
    expect(out).toContain('<p class="p-quote p-top">q5</p>'); // depois de um título é o primeiro de novo
    expect(validateRules([{ ...rule, select: { ...rule.select, deep: true } }]).length).toBeGreaterThan(0);
    expect(validateRules([{ ...rule, select: { ...rule.select, notAfterClass: [] } }]).length).toBeGreaterThan(0);
});

test('afterHeading + following: todos os parágrafos de cada secção, até ao próximo título', () => {
    const rule: BookRule = { select: { tag: ['p'], afterHeading: ['h2'], following: true }, action: { type: 'addClass', value: 'p-indent' } };
    const out = runRules([chapter('Um', '<p>antes</p><h2>S1</h2><p>a</p><p>b</p><h3>T</h3><p>c</p><h2>S2</h2><p>d</p>')], [rule]).parts[0];
    expect(out).toContain('<p>antes</p>'); // nenhum título h2 antes
    expect(out).toContain('<p class="p-indent">a</p><p class="p-indent">b</p><h3>T</h3><p>c</p>'); // o h3 mais próximo manda e não é h2
    expect(out).toContain('<p class="p-indent">d</p>');
});

test('unwrap: tira <strong>/<b> de dentro do bloco, deixa o texto; idempotente', () => {
    const r = runRules(['<p>a <strong>b <em>c</em></strong> <b>d</b></p>'], [{ select: { tag: ['p'] }, action: { type: 'unwrap', tags: ['strong', 'b'] } }]);
    expect(r.errors).toEqual([]);
    expect(r.parts[0]).toBe('<p>a b <em>c</em> d</p>');
    expect(runRules(r.parts, [{ select: { tag: ['p'] }, action: { type: 'unwrap', tags: ['strong', 'b'] } }]).reports[0].changed).toBe(0);
    expect(runRules(['<p>x</p>'], [{ select: { tag: ['p'] }, action: { type: 'unwrap', tags: ['span'] } }]).errors.length).toBe(1);
});

test('wrap: repõe <strong> no bloco todo ou só no texto; idempotente', () => {
    const run = (html: string, action: BookRule['action']) => runRules([html], [{ select: { tag: ['p'] }, action }]);
    const all = run('<p>a <em>b</em></p>', { type: 'wrap', tag: 'strong' });
    expect(all.parts[0]).toBe('<p><strong>a <em>b</em></strong></p>');
    expect(run(all.parts[0], { type: 'wrap', tag: 'strong' }).reports[0].changed).toBe(0);
    const part = run('<p>um dois um</p>', { type: 'wrap', tag: 'strong', text: 'um' });
    expect(part.parts[0]).toBe('<p><strong>um</strong> dois <strong>um</strong></p>');
    expect(run(part.parts[0], { type: 'wrap', tag: 'strong', text: 'um' }).reports[0].changed).toBe(0);
});

test('position: first apanha o primeiro <li> de cada lista', () => {
    const r = runRules(['<ul><li>a</li><li>b</li></ul><ol><li>c</li><li>d</li></ol>'], [{ select: { tag: ['li'], deep: true, position: 'first' }, action: { type: 'addClass', value: 'p-top' } }], new Set(['p-top']));
    expect(r.errors).toEqual([]);
    expect(r.parts[0]).toBe('<ul><li class="p-top">a</li><li>b</li></ul><ol><li class="p-top">c</li><li>d</li></ol>');
});

test('keepTogether: junta a corrida de blocos selecionados seguidos num div.noBreak (sem fundir), idempotente', () => {
    const rule: BookRule = { select: { tag: ['p'], hasClass: ['x'] }, action: { type: 'keepTogether' } };
    const html = '<p>a</p><p class="x">b</p><p class="x">c</p><p>d</p><p class="x">e</p>';
    const r = runRules([html], [rule]);
    expect(r.errors).toEqual([]);
    expect(r.parts[0]).toBe('<p>a</p><div class="noBreak"><p class="x">b</p><p class="x">c</p></div><p>d</p><p class="x">e</p>');
    expect(r.reports[0].changed).toBe(1);
    expect(runRules(r.parts, [rule]).reports[0].changed).toBe(0);
});

test('keepTogether withNext: a âncora de capítulo entre os dois fica dentro do grupo; o marcador de capítulo corta', () => {
    const rule: BookRule = { select: { tag: ['p'], hasClass: ['t'] }, action: { type: 'keepTogether', withNext: true } };
    const r = runRules(['<p class="t">título</p><p class="chapter-anchor" id="a"></p><p>texto</p><p class="t">fim</p><p class="chapter-break" data-title="x">&nbsp;</p><p>outro</p>'], [rule]);
    expect(r.parts[0]).toBe('<div class="noBreak"><p class="t">título</p><p class="chapter-anchor" id="a"></p><p>texto</p></div><p class="t">fim</p><p class="chapter-break" data-title="x">&nbsp;</p><p>outro</p>');
});

test('keepTogether withNext: cada bloco selecionado fica unido ao seguinte', () => {
    const rule: BookRule = { select: { tag: ['p'], hasClass: ['t'] }, action: { type: 'keepTogether', withNext: true } };
    const r = runRules(['<p class="t">título</p><p>texto</p><p>outro</p>'], [rule]);
    expect(r.parts[0]).toBe('<div class="noBreak"><p class="t">título</p><p>texto</p></div><p>outro</p>');
    expect(runRules(r.parts, [rule]).reports[0].changed).toBe(0);
    expect(validateRules([{ select: { tag: ['p'] }, action: { type: 'keepTogether', withNext: 'x' as never } }])).toHaveLength(1);
});

import { test, expect, beforeAll } from 'bun:test';
import { Window } from 'happy-dom';
import '../services/indesign/happy-dom'; // DOMParser do bun (adaptador)
import { cleanEditorHtml, cleanEpubHtml, cleanHtml, replaceOccurrences, countOccurrences } from './html-cleaner';

beforeAll(() => {
  const win = new Window();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Object.assign(globalThis as any, { document: win.document, NodeFilter: win.NodeFilter });
});

test('cleanEditorHtml: tira o destaque temporário preso (highlight-pulse) sem tocar noutras classes', () => {
  const out = cleanEditorHtml('<h1>T</h1><p class="highlight-pulse">Um</p><p class="p-center highlight-pulse">Dois</p><p class="highlight-pulse p-small">Três</p>');
  expect(out).not.toContain('highlight-pulse');
  expect(out).toContain('p-center');
  expect(out).toContain('p-small');
});

test('removeLinks: desembrulha <a> (também multi-linha) sem apanhar <abbr>/<aside>', () => {
  expect(cleanHtml('<p><abbr title="x">AB</abbr> e <a href="u">link</a></p>', { removeLinks: true }))
    .toBe('<p><abbr title="x">AB</abbr> e link</p>');
  expect(cleanHtml('<p><a href="u">li\nnk</a> fim</p>', { removeLinks: true })).toBe('<p>li\nnk fim</p>');
});

test('procurar/substituir: a mesma tag escrita de outra forma conta; uma tag diferente não', () => {
    const book = '<p style="text-indent:1.18em" class="p-top">a</p><p class="p-top" style="text-indent:1.18em">b</p><p style="text-indent:1.18em">c</p><p>1,5 (x)</p>';
    const find = '<p style="text-indent: 1.18em;" class="p-top">';
    expect(replaceOccurrences(book, find, '<p class="p-indent p-top">')).toEqual({ html: '<p class="p-indent p-top">a</p><p class="p-indent p-top">b</p><p style="text-indent:1.18em">c</p><p>1,5 (x)</p>', count: 2 });
    expect(countOccurrences(book, `${find}a</p>`)).toBe(1);
    expect(countOccurrences(book, '1,5 (x)')).toBe(1);
    expect(replaceOccurrences(book, 'a</p>', '$1</p>').html).toContain('>$1</p>');
});

test('limpar um span com outro dentro não alastra a formatação do de dentro', () => {
  const inner = 'a <span class="small-caps">b</span> c';
  const expected = `<p>${inner} d</p>`;
  expect(cleanEpubHtml(`<p><span class="comment-anchor" data-comment-id="x">${inner}</span> d</p>`)).toBe(expected);
  expect(cleanEditorHtml(`<p><span class="grammar-error-highlight">${inner}</span> d</p>`)).toBe(expected);
  expect(cleanEditorHtml(`<p><span>${inner}</span> d</p>`)).toBe(expected);
  expect(cleanEpubHtml(`<p><span style="color: #231f20;">${inner}</span> d</p>`)).toBe(expected);
  expect(cleanEpubHtml('<p><span style="color: #ff0000;">nota <span class="small-caps">b</span></span></p>')).toBe('<p class="footnote">nota <span class="small-caps">b</span></p>');
});

test('títulos vazios e repetidos: saem ao abrir/importar e ao exportar', () => {
  const html = '<h1>Um</h1><h2></h2><h2>&nbsp;</h2><h2>A</h2><h2>A</h2><p>x</p>';
  for (const out of [cleanEditorHtml(html), cleanEpubHtml(html)]) {
    expect(out.match(/<h2/g)).toHaveLength(1);
    expect(out).toContain('<h2>A</h2><p>x</p>');
  }
});

test('texto a vermelho só num parágrafo não junta os parágrafos seguintes numa nota', () => {
  const plain = '<p><span style="color: #ff0000;">a</span> b</p><p>c</p><p><i>d</i> <span>e</span></p>';
  expect(cleanEpubHtml(plain)).not.toContain('footnote');
  expect(cleanEpubHtml('<p><font color="#ff0000">a</font> b</p><p>c</p><p>d <font size="2">e</font></p>')).not.toContain('footnote');
  expect(cleanEpubHtml('<p><span style="color: #ff0000;">nota</span></p><p>c</p>')).toContain('<p class="footnote">nota</p><p>c</p>');
});

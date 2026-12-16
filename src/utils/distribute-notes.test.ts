import { test, expect } from 'bun:test';
import '../services/indesign/happy-dom';
import { distributeNotes } from './distribute-notes';

const ch = (title: string, body: string) => `<p class="chapter-break-h1" data-title="${title}"></p><h1>${title}</h1>${body}`;
const book = [
    ch('Primeiro', '<p>a<sup>1</sup></p>'),
    ch('Segundo', '<p>b<sup>1</sup></p>'),
    ch('NOTAS', '<p class="p-bold">Primeiro</p><p><span class="pagebreak" data-page="9"></span><sup>1</sup> Primeira.</p><p class="subtitulo">Segundo</p><p><sup>1</sup> Segunda.</p>'),
];

test('cada grupo de notas passa para o fim do seu capítulo; os marcadores de página ficam', () => {
    const { parts, moved, chapters } = distributeNotes(book);
    expect([moved, chapters]).toEqual([2, 2]);
    expect(distributeNotes(book).perChapter).toEqual([{ name: 'Primeiro', notes: 1 }, { name: 'Segundo', notes: 1 }]);
    expect(parts[0]).toContain('<p class="footnote" id="footnote-n0-1"><sup>1</sup> Primeira.</p>');
    expect(parts[1]).toContain('<sup>1</sup> Segunda.</p>');
    expect(parts).toHaveLength(2); // validado → capítulo Notas apagado
    expect(parts[1]).toContain('data-page="9"');
});

test('chamada sem nota: as notas passam mas o capítulo Notas fica', () => {
    const { parts, problems } = distributeNotes([ch('Primeiro', '<p>a<sup>1</sup> b<sup>2</sup></p>'), book[1], book[2]]);
    expect(parts).toHaveLength(3);
    expect(parts[2]).toContain('data-page="9"');
    expect(problems.join()).toContain('chamadas sem nota (2)');
});

test('um grupo sem capítulo não mexe em nada', () => {
    const bad = [book[0], book[2]];
    const { parts, moved, error } = distributeNotes(bad);
    expect(moved).toBe(0);
    expect(parts).toBe(bad);
    expect(error).toContain('numeração recomeça');
});

test('imagem ou tabela vazia no capítulo Notas: o capítulo não é apagado', () => {
    for (const extra of ['<p><img src="a.jpg"></p>', '<table><tbody><tr><td></td></tr></tbody></table>']) {
        const { parts, problems } = distributeNotes([book[0], book[1], book[2] + extra]);
        expect(parts).toHaveLength(3);
        expect(parts[2]).toContain(extra);
        expect(problems.join()).toContain('imagem ou tabela');
    }
});

test('um expoente (m²) não é chamada de nota', () => {
    const { parts, problems } = distributeNotes([ch('Primeiro', '<p>a<sup>1</sup> 3 m<sup>2</sup></p>'), book[1], book[2]]);
    expect(problems).toEqual([]);
    expect(parts).toHaveLength(2);
});

test('notas com asterisco também se distribuem', () => {
    const star = ch('NOTAS', '<p class="p-bold">Primeiro</p><p><sup>*</sup> Estrela.</p>');
    const { parts, moved, problems } = distributeNotes([ch('Primeiro', '<p>a<sup>*</sup></p>'), star]);
    expect([moved, problems]).toEqual([1, []]);
    expect(parts[0]).toContain('<sup>*</sup> Estrela.</p>');
});

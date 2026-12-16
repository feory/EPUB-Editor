import { test, expect } from 'bun:test';
import '../../../services/indesign/happy-dom';
import { allowedGap, refAfter, topBlocks } from './blockPlacement';

const MARK = '<p class="chapter-break-h1" data-title="C"></p>';
const body = (html: string) => new DOMParser().parseFromString(html, 'text/html').body;
const gaps = (html: string) => { const b = topBlocks(body(html)); return Array.from({ length: b.length + 1 }, (_, g) => allowedGap(b, g)); };

test('nunca antes do 1.º marcador nem entre o marcador e o título', () => {
    expect(gaps(`${MARK}<h1>C</h1><p>a</p>`)).toEqual([2, 2, 2, 3]);
    expect(gaps(`${MARK}<div>&nbsp;</div><h2>I</h2><h1>C</h1><p>a</p>`)).toEqual([4, 4, 4, 4, 4, 5]);
});

test('sem título a seguir ao marcador, e no fim do capítulo anterior, o sítio é válido', () => {
    expect(gaps(`${MARK}<p>a</p>`)).toEqual([1, 1, 2]);
    expect(gaps(`<p>a</p>${MARK}<h1>C</h1>`)).toEqual([0, 1, 3, 3]);
});

test('os nós bogus não são blocos', () => {
    expect(topBlocks(body('<p>a</p><div data-mce-bogus="all"></div>'))).toHaveLength(1);
});

test('refAfter: no body salta o título; dentro de uma caixa é o irmão seguinte', () => {
    const b = body(`${MARK}<div>&nbsp;</div><h1>C</h1><p>a</p><div class="box"><p>x</p><p>y</p></div>`);
    expect(refAfter(b.children[1], b)).toBe(b.children[3]);
    const [x, y] = Array.from(b.querySelectorAll('.box p'));
    expect(refAfter(x, b)).toBe(y);
});

test('depois do título o intervalo pedido mantém-se', () => {
    expect(gaps(`${MARK}<h1>C</h1><p></p><p>a</p>`).slice(2)).toEqual([2, 3, 4]);
});

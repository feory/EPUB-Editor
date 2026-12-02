import { test, expect } from 'bun:test';
import { TextIndex } from './text-index';

test('TextIndex.indexOf dá o mesmo que String.indexOf (1.ª ocorrência, curtas, ausentes, vazias)', () => {
    let seed = 1; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    for (const alpha of [2, 4, 26]) {
        const text = Array.from({ length: 3000 }, () => String.fromCharCode(97 + (rnd() * alpha | 0))).join('');
        const idx = new TextIndex(text);
        for (let t = 0; t < 400; t++) {
            const len = rnd() * 40 | 0, at = rnd() * text.length | 0;
            const q = rnd() < .6 ? text.slice(at, at + len) : Array.from({ length: len }, () => String.fromCharCode(97 + (rnd() * alpha | 0))).join('');
            expect(idx.indexOf(q)).toBe(text.indexOf(q));
        }
    }
});

test('TextIndex em texto mais curto que o fragmento', () => {
    expect(new TextIndex('abc').indexOf('bc')).toBe(1);
    expect(new TextIndex('').indexOf('x')).toBe(-1);
});

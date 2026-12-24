import { test, expect } from 'bun:test';
import { removeInaccessibleColors } from './color-utils';

test('removeInaccessibleColors: tira o span da cor e mantém inteiro o que está dentro', () => {
    expect(removeInaccessibleColors('<p><span style="color: #ff0000">a <span class="small-caps">b</span> c</span> d</p>')).toBe('<p>a <span class="small-caps">b</span> c d</p>');
    expect(removeInaccessibleColors('<p><span style="color: #999999">x</span> <span class="k">y</span></p>')).toBe('<p><span style="color: #000000">x</span> <span class="k">y</span></p>');
});

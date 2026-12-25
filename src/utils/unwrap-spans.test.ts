import { test, expect } from 'bun:test';
import { unwrapSpans } from './unwrap-spans';

const bare = (tag: string) => /^<span\s*>$/i.test(tag);

test('unwrapSpans: tira o par certo com spans dentro, à volta e seguidos', () => {
    expect(unwrapSpans('<p><span>a <span class="x">b</span> c</span> d</p>', bare)).toBe('<p>a <span class="x">b</span> c d</p>');
    expect(unwrapSpans('<span class="x">a <span>b</span> c</span>', bare)).toBe('<span class="x">a b c</span>');
    expect(unwrapSpans('<span><span>a</span></span><span>\nb</span>', bare)).toBe('a\nb');
});

test('unwrapSpans: sem correspondência ou sem fecho não mexe', () => {
    for (const html of ['<p>texto</p>', '<span class="x">a</span>', '<p><span>a</p>', '<p>a</span></p>']) expect(unwrapSpans(html, bare)).toBe(html);
});

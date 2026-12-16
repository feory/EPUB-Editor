import { test, expect } from 'bun:test';
import { pageNumbers, suggestPage } from './marker';

test('suggestPage e pageNumbers: um capítulo sem marcadores segue o último dos anteriores', () => {
    expect(pageNumbers('<span class="pagebreak" data-page="4"></span>x<span class="pagebreak" data-page="5"></span>')).toEqual([4, 5]);
    expect(suggestPage([], [], [4, 5])).toBe(6);
    expect(suggestPage([9], [9, 12], [5])).toBe(10);
    expect(suggestPage([], [9], [5])).toBe(8);
    expect(suggestPage([], [], [])).toBe(1);
});

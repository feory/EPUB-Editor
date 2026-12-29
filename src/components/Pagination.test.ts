import { expect, test } from 'bun:test';
import { pageNumbers } from './Pagination';

test('páginas: primeira, última e cinco à volta da atual; reticências só quando escondem mais de uma', () => {
    const show = (page: number, total: number) => pageNumbers(page, total).map((n) => n ?? '…').join(' ');
    expect(show(1, 2)).toBe('1 2');
    expect(show(1, 20)).toBe('1 2 3 4 5 … 20');
    expect(show(5, 20)).toBe('1 2 3 4 5 6 7 … 20');
    expect(show(10, 20)).toBe('1 … 8 9 10 11 12 … 20');
    expect(show(20, 20)).toBe('1 … 16 17 18 19 20');
    expect(show(3, 6)).toBe('1 2 3 4 5 6');
});

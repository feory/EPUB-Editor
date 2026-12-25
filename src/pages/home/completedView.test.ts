import { expect, test } from 'bun:test';
import { applyView, facetOptions, DEFAULT_VIEW, PAGE_SIZE } from './completedView';
import type { Ebook } from '../../api/ebooks-api';

const book = (isbn: string, title: string, author: string, rest: Partial<Ebook> = {}) => ({ ebook_isbn: isbn, title, author, ...rest }) as Ebook;
const books = [
    book('1', 'Ética', 'Espinosa', { publisher: 'Edições 70', pub_date: '2020-01-02', legacy_loaded_at: '2026-12-25' }),
    book('2', 'Zebra', '', { publisher: 'Actual', pub_date: '2021-05-05', legacy_loaded_at: '2026-12-25' }),
    book('3', 'Fedro', 'Platão', { publisher: 'Edições 70', pub_date: '' }),
];
const isbns = (view: Partial<typeof DEFAULT_VIEW>) => applyView(books, { ...DEFAULT_VIEW, ...view }).books.map(b => b.ebook_isbn);

test('pesquisa por ISBN, título ou autor, sem acentos', () => {
    expect(isbns({ query: ' etica ' })).toEqual(['1']);
    expect(isbns({ query: 'PLATAO' })).toEqual(['3']);
    expect(isbns({ query: '2' })).toEqual(['2']);
});

test('filtros combinam-se; sem editora/data têm opção própria', () => {
    expect(isbns({ publisher: 'Edições 70' })).toEqual(['1', '3']);
    expect(isbns({ publisher: 'Edições 70', origin: 'Epub 2' })).toEqual(['1']);
    expect(isbns({ year: 'Sem data' })).toEqual(['3']);
});

test('ordem: título com acentos, autor vazio no fim, e a lista recebida não muda', () => {
    expect(isbns({ sort: 'title' })).toEqual(['1', '3', '2']);
    expect(isbns({ sort: 'author' })).toEqual(['1', '3', '2']);
    expect(isbns({})).toEqual(['1', '2', '3']);
});

test('as contagens de um filtro respeitam os outros; a opção escolhida não desaparece', () => {
    expect(facetOptions(books, { ...DEFAULT_VIEW, origin: 'Epub 2' }, 'publisher')).toEqual([{ value: 'Actual', count: 1 }, { value: 'Edições 70', count: 1 }]);
    expect(facetOptions(books, DEFAULT_VIEW, 'year').map(o => o.value)).toEqual(['2021', '2020', 'Sem data']);
    expect(facetOptions(books, { ...DEFAULT_VIEW, publisher: 'Actual', query: 'fedro' }, 'publisher')).toContainEqual({ value: 'Actual', count: 0 });
});

test('paginação: última página parcial; página a mais recua para a última', () => {
    const many = Array.from({ length: PAGE_SIZE + 3 }, (_, i) => book(String(i), 'T', 'A'));
    expect(applyView(many, { ...DEFAULT_VIEW, page: 2 }).books).toHaveLength(3);
    expect(applyView(many, { ...DEFAULT_VIEW, page: 9 })).toMatchObject({ page: 2, totalPages: 2, total: PAGE_SIZE + 3 });
    expect(applyView([], DEFAULT_VIEW)).toMatchObject({ page: 1, totalPages: 1, total: 0 });
});

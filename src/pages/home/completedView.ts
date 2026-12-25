import type { Ebook } from '../../api/ebooks-api';
import { fold } from '../../utils/fold';

export const PAGE_SIZE = 50;

/** Pesquisa, filtros, ordem e página do separador Concluído. '' = sem filtro. */
export interface CompletedView {
    query: string;
    publisher: string;
    year: string;
    origin: string;
    sort: 'recent' | 'title' | 'author';
    page: number;
}
export const DEFAULT_VIEW: CompletedView = { query: '', publisher: '', year: '', origin: '', sort: 'recent', page: 1 };

export type Facet = 'publisher' | 'year' | 'origin';
const FACETS: Record<Facet, (e: Ebook) => string> = {
    publisher: e => e.publisher?.trim() || 'Sem editora',
    year: e => e.pub_date?.match(/^\d{4}/)?.[0] ?? 'Sem data',
    origin: e => e.legacy_loaded_at ? 'Epub 2' : 'Criados na app',
};
const FACET_KEYS = Object.keys(FACETS) as Facet[];

/** Livros que passam a pesquisa e os filtros; `except` ignora um deles (para contar as opções desse). */
function matching(ebooks: Ebook[], view: CompletedView, except?: Facet): Ebook[] {
    const q = fold(view.query.trim());
    return ebooks.filter(e =>
        FACET_KEYS.every(k => k === except || !view[k] || FACETS[k](e) === view[k])
        && (!q || [e.ebook_isbn, e.title, e.author].some(v => fold(v ?? '').includes(q))));
}

const { compare } = new Intl.Collator('pt', { numeric: true });

export function applyView(ebooks: Ebook[], view: CompletedView) {
    const found = matching(ebooks, view);
    // 'recent' = a ordem do servidor (created_at). Sem autor vai para o fim.
    if (view.sort === 'title') found.sort((a, b) => compare(a.title, b.title));
    if (view.sort === 'author') found.sort((a, b) => Number(!a.author) - Number(!b.author) || compare(a.author, b.author) || compare(a.title, b.title));
    const totalPages = Math.max(1, Math.ceil(found.length / PAGE_SIZE));
    const page = Math.min(view.page, totalPages); // reabrir o último livro da última página
    return { total: found.length, totalPages, page, books: found.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) };
}

/** Opções de um filtro com o nº de livros que cada uma mostraria; a escolhida fica sempre, mesmo a 0. */
export function facetOptions(ebooks: Ebook[], view: CompletedView, facet: Facet): { value: string; count: number }[] {
    const counts = new Map<string, number>(view[facet] ? [[view[facet], 0]] : []);
    for (const e of matching(ebooks, view, facet)) {
        const value = FACETS[facet](e);
        counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    const options = [...counts].map(([value, count]) => ({ value, count }));
    // Anos do mais recente para o mais antigo ("Sem data" no fim); o resto por nº de livros.
    return options.sort(facet === 'year'
        ? (a, b) => (Number(b.value) || 0) - (Number(a.value) || 0)
        : (a, b) => b.count - a.count || compare(a.value, b.value));
}

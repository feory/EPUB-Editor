import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import type { Ebook } from '../../api/ebooks-api';
import { applyView, facetOptions, type CompletedView, type Facet } from './completedView';

interface CompletedToolbarProps {
    ebooks: Ebook[];
    view: CompletedView;
    onViewChange: (view: CompletedView) => void;
}

const FILTERS: { facet: Facet; label: string; all: string }[] = [
    { facet: 'publisher', label: 'Editora', all: 'Todas as editoras' },
    { facet: 'year', label: 'Ano', all: 'Todos os anos' },
    { facet: 'origin', label: 'Origem', all: 'Todas as origens' },
];
const SELECT = 'select-chevron w-full h-9 rounded-lg border bg-white pl-3 pr-8 text-sm outline-none cursor-pointer focus:border-primary focus:ring-2 focus:ring-primary/20';
const ICON = 'relative inline-flex items-center justify-center w-9 h-9 rounded-lg hover:bg-slate-200 text-text-muted transition-all';

/** Pesquisa e filtros do separador Concluído: dois ícones na linha dos separadores. */
export const CompletedToolbar: React.FC<CompletedToolbarProps> = ({ ebooks, view, onViewChange }) => {
    const [searchOpen, setSearchOpen] = useState(!!view.query);
    const [filtersOpen, setFiltersOpen] = useState(false);
    const searchRef = useRef<HTMLDivElement>(null);
    const filtersRef = useRef<HTMLDivElement>(null);
    const filtersButtonRef = useRef<HTMLButtonElement>(null);
    const { total } = useMemo(() => applyView(ebooks, view), [ebooks, view]);
    const options = useMemo(() => FILTERS.map(f => facetOptions(ebooks, view, f.facet)), [ebooks, view]);
    const active = FILTERS.filter(f => view[f.facet]).length;
    // Mudar a pesquisa, um filtro ou a ordem volta à 1.ª página.
    const change = (part: Partial<CompletedView>) => onViewChange({ ...view, page: 1, ...part });
    const closeSearch = () => { change({ query: '' }); setSearchOpen(false); };

    // Clicar fora fecha os filtros e recolhe a pesquisa (só vazia: não esconde uma pesquisa ativa).
    useEffect(() => {
        if (!searchOpen && !filtersOpen) return;
        const onDown = (e: MouseEvent) => {
            if (!filtersRef.current?.contains(e.target as Node)) setFiltersOpen(false);
            if (!view.query && !searchRef.current?.contains(e.target as Node)) setSearchOpen(false);
        };
        document.addEventListener('mousedown', onDown);
        return () => document.removeEventListener('mousedown', onDown);
    }, [searchOpen, filtersOpen, view.query]);

    return (
        <>
            {(active > 0 || view.query.trim()) && (
                <>
                    <span role="status" className="text-xs font-medium text-text-muted tabular-nums whitespace-nowrap">{total} {total === 1 ? 'livro' : 'livros'}</span>
                    {active > 0 && <button onClick={() => change({ publisher: '', year: '', origin: '' })} className="text-xs font-semibold text-primary hover:underline whitespace-nowrap">Limpar filtros</button>}
                </>
            )}
            {searchOpen ? (
                <div ref={searchRef} className="relative w-64 animate-in fade-in slide-in-from-right-2 duration-200">
                    <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                    <input type="text" autoFocus={!view.query} placeholder="ISBN, título ou autor..." aria-label="Pesquisar por ISBN, título ou autor" value={view.query}
                        onChange={e => change({ query: e.target.value })}
                        onKeyDown={e => { if (e.key === 'Escape') closeSearch(); }}
                        className="w-full pl-9 pr-8 h-9 rounded-lg border border-border bg-white focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none text-sm transition-all" />
                    <button onClick={closeSearch} aria-label="Limpar pesquisa" className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-600 transition-colors">
                        <X size={14} />
                    </button>
                </div>
            ) : (
                <button onClick={() => setSearchOpen(true)} className={ICON} title="Pesquisar" aria-label="Pesquisar"><Search size={16} /></button>
            )}
            <div ref={filtersRef} className="relative" onKeyDown={e => { if (e.key === 'Escape' && filtersOpen) { setFiltersOpen(false); filtersButtonRef.current?.focus(); } }}>
                <button ref={filtersButtonRef} onClick={() => setFiltersOpen(o => !o)} aria-expanded={filtersOpen} title="Filtros"
                    aria-label={active ? `Filtros (${active} ${active === 1 ? 'ativo' : 'ativos'})` : 'Filtros'}
                    className={`${ICON} ${filtersOpen || active ? 'bg-slate-200 text-primary' : ''}`}>
                    <SlidersHorizontal size={16} />
                    {active > 0 && <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-primary text-white text-[10px] font-bold flex items-center justify-center">{active}</span>}
                </button>
                {filtersOpen && (
                    <div className="absolute right-0 top-full mt-2 z-40 w-72 p-4 space-y-3 bg-surface rounded-xl border border-border shadow-lg">
                        {FILTERS.map(({ facet, label, all }, i) => (
                            <label key={facet} className="block space-y-1 text-xs font-semibold text-text-muted">
                                <span>{label}</span>
                                <select value={view[facet]} onChange={e => change({ [facet]: e.target.value })}
                                    className={`${SELECT} ${view[facet] ? 'border-primary text-primary font-medium' : 'border-border text-text-main font-normal'}`}>
                                    <option value="">{all}</option>
                                    {options[i].map(o => <option key={o.value} value={o.value}>{o.value} ({o.count})</option>)}
                                </select>
                            </label>
                        ))}
                        <label className="block space-y-1 text-xs font-semibold text-text-muted">
                            <span>Ordenar</span>
                            <select value={view.sort} onChange={e => change({ sort: e.target.value as CompletedView['sort'] })} className={`${SELECT} border-border text-text-main font-normal`}>
                                <option value="recent">Mais recentes</option>
                                <option value="title">Título A–Z</option>
                                <option value="author">Autor A–Z</option>
                            </select>
                        </label>
                    </div>
                )}
            </div>
        </>
    );
};

import React, { useState } from 'react';
import { Check, ChevronDown, ChevronRight, Pencil, Search } from 'lucide-react';

// Lista de estilos à InDesign, partilhada pelos painéis "Estilos de Parágrafo" e "Estilos de Caracteres": uma linha por
// estilo com o nome no aspeto do estilo, ✓ nos aplicados, "+" quando há alterações locais por cima, nº de usos no livro e
// pesquisa sem acentos. Quem usa decide o que o clique, o lápis e o menu ⋯ fazem.

export interface StyleRow {
    key: string;
    label: string;
    preview?: React.CSSProperties;  // aspeto do nome (previewStyle)
    on?: boolean;
    plus?: boolean;                 // aplicado, com valores próprios do bloco/seleção por cima
    count?: number;
    onClick?: () => void;           // sem onClick: a linha não aplica (ex.: sem bloco/seleção)
    onEdit?: () => void;
    menu?: React.ReactNode;         // ⋯ (clonar/editar/apagar) dos estilos do utilizador
}

export interface StyleGroup { title: string; rows: StyleRow[] }

// Grupos recolhidos (por título), guardados no browser: valem para os dois painéis e sobrevivem a fechar o painel.
const COLLAPSED_KEY = 'style-groups-collapsed';
const readCollapsed = (): string[] => { try { return JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]'); } catch { return []; } };

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const Row: React.FC<{ row: StyleRow }> = ({ row }) => (
    <li className={`group relative flex items-center gap-2 h-9 pl-2 pr-1 rounded-lg text-sm ${row.on ? 'bg-slate-100' : 'hover:bg-slate-50'}`}>
        <button type="button" disabled={!row.onClick} aria-pressed={row.onClick ? !!row.on : undefined} onClick={row.onClick}
            className="flex-1 min-w-0 flex items-center gap-2 h-full text-left disabled:cursor-default">
            <span className="w-4 shrink-0 text-slate-700">{row.on && <Check size={14} strokeWidth={3} />}</span>
            <span className="truncate" style={row.preview}>{row.label}</span>
            {row.plus && <span title="Tem alterações locais por cima do estilo" className="shrink-0 font-bold text-amber-600">+</span>}
        </button>
        {row.count !== undefined && <span className="shrink-0 text-xs tabular-nums text-text-muted" title="Usos no livro">{row.count || ''}</span>}
        {row.onEdit && (
            <button type="button" onClick={row.onEdit} title={`Editar ${row.label} em todo o projeto`} aria-label={`Editar ${row.label}`}
                className="shrink-0 p-1 rounded-md text-slate-400 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-slate-700"><Pencil size={13} /></button>
        )}
        {row.menu && <span className="shrink-0 h-7 flex text-slate-500">{row.menu}</span>}
    </li>
);

// `toolbar` (ex.: "Criar estilo…") fica na mesma linha da pesquisa, que é só uma lupa até se carregar nela.
export const StyleList: React.FC<{ groups: StyleGroup[]; toolbar?: React.ReactNode }> = ({ groups, toolbar }) => {
    const [query, setQuery] = useState('');
    const [searching, setSearching] = useState(false);
    const [collapsed, setCollapsed] = useState(readCollapsed);
    const toggleGroup = (title: string) => {
        const next = collapsed.includes(title) ? collapsed.filter((t) => t !== title) : [...collapsed, title];
        setCollapsed(next);
        localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next));
    };
    const q = fold(query.trim());
    const shown = groups.map((g) => ({ ...g, rows: q ? g.rows.filter((r) => fold(r.label).includes(q)) : g.rows })).filter((g) => g.rows.length > 0);
    return (
        <div className="w-full max-w-sm flex flex-col gap-3">
            <div className="flex items-center gap-2 h-9">
                {toolbar}
                {searching ? (
                    <label className="flex-1 min-w-0 flex items-center gap-2 h-9 px-2 rounded-lg border border-border text-sm focus-within:border-primary">
                        <Search size={14} className="text-slate-400" />
                        <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Procurar estilo…" aria-label="Procurar estilo"
                            onBlur={() => { if (!query.trim()) setSearching(false); }}
                            onKeyDown={(e) => { if (e.key === 'Escape') { setQuery(''); setSearching(false); } }}
                            className="flex-1 min-w-0 outline-none bg-transparent" />
                    </label>
                ) : (
                    <button type="button" onClick={() => setSearching(true)} title="Procurar estilo" aria-label="Procurar estilo"
                        className="ml-auto p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"><Search size={16} /></button>
                )}
            </div>
            {shown.map((g) => {
                const open = !!q || !collapsed.includes(g.title); // a pesquisa mostra tudo o que encontra
                return (
                    <section key={g.title} className="flex flex-col gap-1">
                        <h4>
                            <button type="button" onClick={() => toggleGroup(g.title)} aria-expanded={open} disabled={!!q}
                                className="w-full flex items-center gap-1 px-1 py-0.5 rounded-md text-[11px] font-bold text-text-muted uppercase tracking-widest hover:text-slate-700 disabled:hover:text-text-muted">
                                {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                                <span>{g.title}</span>
                                {!open && <span className="ml-auto font-normal normal-case tracking-normal tabular-nums">{g.rows.length}</span>}
                            </button>
                        </h4>
                        {open && <ul className="flex flex-col">{g.rows.map((r) => <Row key={r.key} row={r} />)}</ul>}
                    </section>
                );
            })}
            {shown.length === 0 && <p className="px-2 text-xs text-text-muted">{q ? 'Nenhum estilo com esse nome.' : 'Ainda não há estilos.'}</p>}
        </div>
    );
};

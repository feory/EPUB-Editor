import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PaginationProps {
    page: number;
    totalPages: number;
    onChange: (page: number) => void;
}

/** Primeira, última e cinco seguidas à volta da atual (na página 1: 1 a 5); `null` = reticências (nunca no lugar de uma só página). */
// eslint-disable-next-line react-refresh/only-export-components
export function pageNumbers(page: number, total: number): (number | null)[] {
    const start = Math.max(1, Math.min(page - 2, total - 4));
    const shown = [...new Set([1, start, start + 1, start + 2, start + 3, start + 4, total])].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
    return shown.flatMap((n, i) => {
        const gap = i ? n - shown[i - 1] : 1;
        return gap === 1 ? [n] : [gap === 2 ? n - 1 : null, n];
    });
}

export const Pagination: React.FC<PaginationProps> = ({ page, totalPages, onChange }) => {
    if (totalPages <= 1) return null;

    return (
        <nav aria-label="Paginação" className="flex items-center justify-center gap-1 px-6 py-3 border-t border-border bg-slate-50/50 shrink-0">
            <button
                aria-label="Página anterior"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
                onClick={() => onChange(page - 1)}
                disabled={page <= 1}
            >
                <ChevronLeft size={16} />
            </button>
            {pageNumbers(page, totalPages).map((n, i) => n === null
                ? <span key={`gap-${i}`} aria-hidden className="w-7 text-center text-xs text-text-muted">…</span>
                : (
                    <button
                        key={n}
                        aria-label={`Página ${n}`}
                        aria-current={n === page ? 'page' : undefined}
                        className={`min-w-7 h-7 px-1.5 rounded-lg text-xs font-medium tabular-nums transition-colors ${n === page ? 'bg-slate-700 text-white' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-700'}`}
                        onClick={() => { if (n !== page) onChange(n); }}
                    >
                        {n}
                    </button>
                ))}
            <button
                aria-label="Página seguinte"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
                onClick={() => onChange(page + 1)}
                disabled={page >= totalPages}
            >
                <ChevronRight size={16} />
            </button>
        </nav>
    );
};

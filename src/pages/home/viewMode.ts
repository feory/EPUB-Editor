import { useEffect, useState } from 'react';

export type ViewMode = 'table' | 'grid';

/** Tabela ou grelha na lista de livros, guardado no browser. */
export function useViewMode() {
    const [viewMode, setViewMode] = useState<ViewMode>(() => {
        const saved = localStorage.getItem('epub-view-mode');
        return saved === 'grid' ? 'grid' : 'table';
    });

    useEffect(() => {
        localStorage.setItem('epub-view-mode', viewMode);
    }, [viewMode]);

    return [viewMode, setViewMode] as const;
}

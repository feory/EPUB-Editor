import React, { useMemo, useRef } from 'react';
import type { Ebook } from '../../api/ebooks-api';
import { Pagination } from '../../components/Pagination';
import { CompletedTable } from './CompletedTable';
import { EbookGrid } from './EbookGrid';
import { applyView, type CompletedView } from './completedView';

interface CompletedPanelProps {
    ebooks: Ebook[];
    viewMode: 'table' | 'grid';
    view: CompletedView;
    onViewChange: (view: CompletedView) => void;
    onReopen: (e: React.MouseEvent, ebook: Ebook) => void;
    onImport: (ebook: Ebook) => void;
    coverVersions?: Record<string, number>;
    onDownloadEpub: (isbn: string) => Promise<void>;
    ownerLabel?: (ebook: Ebook) => string | null;
}

/** Livros do separador Concluído (pesquisa e filtros em CompletedToolbar), uma página de cada vez. */
export const CompletedPanel: React.FC<CompletedPanelProps> = ({ ebooks, viewMode, view, onViewChange, ...list }) => {
    const topRef = useRef<HTMLDivElement>(null);
    const { books, total, totalPages, page } = useMemo(() => applyView(ebooks, view), [ebooks, view]);

    return (
        <div ref={topRef} className="flex-1 flex flex-col scroll-mt-36">
            {ebooks.length > 0 && total === 0
                ? <div className="flex-1 flex items-center justify-center py-20 text-text-muted italic">Nenhum livro corresponde à pesquisa e aos filtros.</div>
                : viewMode === 'table'
                    ? <CompletedTable ebooks={books} {...list} />
                    : <EbookGrid ebooks={books} {...list} emptyMessage="Não há ebooks concluídos ainda." />}
            <Pagination page={page} totalPages={totalPages} onChange={p => { onViewChange({ ...view, page: p }); topRef.current?.scrollIntoView(); }} />
        </div>
    );
};

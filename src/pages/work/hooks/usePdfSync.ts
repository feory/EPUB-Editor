import { useMemo, useRef, type MutableRefObject } from 'react';
import { useLive } from '../../../hooks/useLive';
import { syncAction, type SyncEvent } from '../../../services/page-list/pdf-sync';

interface PdfSyncInputs {
    free: boolean;
    ready: boolean;
    mapsReady: boolean;
    page: number;
    pageCountRef: MutableRefObject<number>;
    folioToPageRef: MutableRefObject<ReadonlyMap<number, number>>;
    pageToFolioRef: MutableRefObject<ReadonlyMap<number, number>>;
    setPage: (page: number) => void;
    onPageClick?: (folio: number) => void;
    getEditorFolio?: () => number | null;
}

/**
 * Liga as regras de pdf-sync.ts ao leitor: `send(evento)` lê o estado mais recente (sem depender do render, por isso é estável e os efeitos só
 * disparam pelo que importa), pede a ação e aplica-a (a página do PDF e/ou o folio a que levar o editor). `opened()` abre onde o editor está;
 * `unlocked()` volta a alinhar ao sair do modo livre.
 */
export function usePdfSync(inputs: PdfSyncInputs) {
    const live = useLive(inputs);
    const lead = useRef<'editor' | 'pdf'>('editor'); // o último lado em que se mexeu
    return useMemo(() => {
        const send = (event: SyncEvent) => {
            const l = live.current;
            if (event.type === 'editorAt') { if (event.folio !== null) lead.current = 'editor'; }
            else if (event.type === 'stepped' || event.type === 'clicked' || event.type === 'jump') lead.current = 'pdf';
            const action = syncAction({ free: l.free, ready: l.ready, pageCount: l.pageCountRef.current, mapsReady: l.mapsReady, folioToPage: l.folioToPageRef.current, pageToFolio: l.pageToFolioRef.current }, event);
            if (action.page !== undefined) l.setPage(action.page);
            if (action.editorFolio !== undefined) l.onPageClick?.(action.editorFolio);
        };
        const editorFolio = () => live.current.getEditorFolio?.() ?? null;
        return {
            send,
            opened: () => send({ type: 'opened', editorFolio: editorFolio() }),
            unlocked: () => send({ type: 'unlocked', lead: lead.current, page: live.current.page, editorFolio: editorFolio() }),
        };
    }, [live]);
}

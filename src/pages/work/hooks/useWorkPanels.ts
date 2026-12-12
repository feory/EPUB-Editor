import { useCallback, useEffect, useState } from 'react';
import type { Draft } from '../../../utils/local-draft';
import type { HistoryFile } from '../../../api/ebooks-api';
import { NARROW_PX, type useWorkPageSidebars, type Panel } from './useWorkPageSidebars';
import type { useDiffComparison } from './useDiffComparison';
import type { useVersionDiff } from './useVersionDiff';

/**
 * Painéis laterais — dono de "o que está aberto à direita".
 * Os painéis (gramática, validação, galeria, PDF, comentários, caixa) e as duas comparações
 * (ficheiro, versões) ocupam o mesmo sítio: no máximo um aberto. Abrir qualquer um fecha os
 * outros AQUI, sem efeitos a reconciliar estados; a página usa só `open`/`toggle`/`close`/`closeAll`/`compare*`.
 * Também é dono da largura (partilhada por todos, arrastável, guardada no browser): cada painel recebe `{...panels.frame}`.
 */
const EDITOR_MIN_GAP = 48; // o mesmo que o px-12 do <main>
const EDITOR_MIN_SPACE = 820; // o que o painel deixa sempre ao editor (com margens e barra lateral)
const PANEL_MIN = 400; // o mesmo mínimo da pega de redimensionar

/** Sem largura gravada: cerca de um terço da janela. */
export const defaultPanelWidth = (windowWidth: number) => Math.min(760, Math.max(PANEL_MIN, Math.round(windowWidth * 0.36)));

/** Largura mostrada do painel: a guardada, sem esmagar o editor; numa janela estreita passa por cima dele. */
export const panelWidth = (saved: number, windowWidth: number) =>
    Math.min(saved, windowWidth < NARROW_PX ? windowWidth - 32 : Math.max(PANEL_MIN, windowWidth - EDITOR_MIN_SPACE));

export function useWorkPanels({ sidebars, diff, versionDiff, fullHtml }: {
    sidebars: ReturnType<typeof useWorkPageSidebars>;
    diff: ReturnType<typeof useDiffComparison>;
    versionDiff: ReturnType<typeof useVersionDiff>;
    fullHtml: string;
}) {
    const { openPanel, togglePanel, closeAllPanels, activePanel, restoreSidebar, setIsSidebarOpen } = sidebars;
    const { closeDiffSidebar, handleCompareFile } = diff;
    const { close: closeVersions, compareWithEditor, compareDraft } = versionDiff;

    // Largura partilhada por todos os painéis fixos à direita — arrastar um redimensiona todos da mesma forma; gravada p'ra persistir.
    const [width, setWidth] = useState(() => {
        const saved = Number(localStorage.getItem('wp-panel-width'));
        return saved > 0 ? saved : defaultPanelWidth(window.innerWidth);
    });
    const resize = useCallback((w: number) => {
        setWidth(w);
        localStorage.setItem('wp-panel-width', String(w));
    }, []);
    // Reserva o espaço do painel à direita mesmo oculto — só quando o ecrã tem largura de sobra p'ra isso (base 1600 + painel +
    // respiro) sem espremer o editor abaixo do que teria sem reserva nenhuma.
    const [windowWidth, setWindowWidth] = useState(() => window.innerWidth);
    useEffect(() => {
        const onResize = () => setWindowWidth(window.innerWidth);
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);

    // Sem painel aberto, o espaço reservado à direita encolhe-se arrastando o limite direito do editor (gravado p'ra persistir).
    const [editorGap, setEditorGap] = useState(() => Number(localStorage.getItem('wp-editor-gap')) || Infinity);
    const resizeEditor = useCallback((gap: number) => {
        setEditorGap(gap);
        localStorage.setItem('wp-editor-gap', String(gap));
    }, []);

    const closeComparisons = useCallback(() => { closeDiffSidebar(); closeVersions(); }, [closeDiffSidebar, closeVersions]);

    const open = useCallback((panel: Panel) => { closeComparisons(); openPanel(panel); }, [closeComparisons, openPanel]);
    const toggle = useCallback((panel: Panel) => {
        if (activePanel !== panel) closeComparisons();
        togglePanel(panel);
    }, [activePanel, closeComparisons, togglePanel]);
    const closeAll = useCallback(() => { closeAllPanels(); closeComparisons(); }, [closeAllPanels, closeComparisons]);

    // handleCompareFile fecha os painéis sozinho (onOpen do useDiffComparison).
    const compareFile = useCallback((file: File) => { closeVersions(); handleCompareFile(file); }, [closeVersions, handleCompareFile]);
    const compareHistory = useCallback((file: HistoryFile) => {
        closeDiffSidebar(); closeAllPanels(); setIsSidebarOpen(false);
        void compareWithEditor(file, fullHtml);
    }, [closeDiffSidebar, closeAllPanels, setIsSidebarOpen, compareWithEditor, fullHtml]);
    const compareWithDraft = useCallback((draft: Draft) => {
        closeDiffSidebar(); closeAllPanels(); setIsSidebarOpen(false);
        void compareDraft(draft, fullHtml);
    }, [closeDiffSidebar, closeAllPanels, setIsSidebarOpen, compareDraft, fullHtml]);

    const shown = panelWidth(width, windowWidth);
    const overlay = windowWidth < NARROW_PX;
    const reserveSpace = windowWidth >= 1600 + shown + 20 + 96;
    const anyOpen = !!activePanel || diff.showDiffSidebar || versionDiff.open;
    useEffect(() => { if (!anyOpen) restoreSidebar(); }, [anyOpen, restoreSidebar]);
    const panelPad = shown + 24; // painel a 16px da direita + 8px até à barra lateral (como da barra ao editor)

    return {
        open, toggle, closeAll, compareFile, compareHistory, compareWithDraft,
        /** Fecha o painel aberto (o X de cada painel). */
        close: closeAllPanels,
        width: shown,
        /** O que cada painel recebe: a largura partilhada e o arrastar. */
        frame: { width: shown, onResize: resize },
        reserveSpace,
        anyOpen,
        /** Padding direito do <main> (px), ou undefined sem painel nem reserva: com painel, o espaço dele; senão o que o arrasto deixou. */
        rightPad: anyOpen ? (overlay ? undefined : panelPad) : reserveSpace ? Math.min(editorGap, panelPad) : undefined,
        /** Pega no limite direito do editor: só existe sem painel aberto, com o espaço reservado. */
        editorHandle: !anyOpen && reserveSpace ? { width: Math.min(editorGap, panelPad), onResize: resizeEditor, min: EDITOR_MIN_GAP, max: panelPad } : null,
    };
}

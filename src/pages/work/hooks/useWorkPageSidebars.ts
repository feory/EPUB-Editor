import { useState, useCallback, useEffect, useRef } from 'react';

/** Largura a partir da qual cabem a Estrutura, o editor e um painel lateral ao mesmo tempo. */
const WIDE_SCREEN_PX = 1920;

/** Abaixo disto (meia janela, zoom alto) a Estrutura e os painéis passam por cima do editor. */
export const NARROW_PX = 1024;

export type Panel = 'grammar' | 'validation' | 'imageGallery' | 'printPdf' | 'comments' | 'box' | 'table' | 'text' | 'paragraph';

// Um único painel lateral aberto de cada vez — activePanel substitui 5 booleans paralelos
// que tinham de ser mantidos mutuamente exclusivos à mão em openPanel/closeAllPanels/togglePanel.
export function useWorkPageSidebars() {
    const [isSidebarOpen, setSidebarState] = useState(() => window.innerWidth >= NARROW_PX);
    const closedByPanel = useRef(false);
    // Uma escolha explícita (botão, modo foco, comparação, janela) deixa de ser "fechada pelo painel".
    const setIsSidebarOpen = useCallback((value: boolean | ((open: boolean) => boolean)) => {
        closedByPanel.current = false;
        setSidebarState(value);
    }, []);
    const makeRoom = useCallback(() => {
        if (window.innerWidth >= WIDE_SCREEN_PX) return;
        setSidebarState((open) => { if (open) closedByPanel.current = true; return false; });
    }, []);
    const restoreSidebar = useCallback(() => {
        if (!closedByPanel.current) return;
        closedByPanel.current = false;
        setSidebarState(true);
    }, []);
    const [activePanel, setActivePanel] = useState<Panel | null>(null);

    // Ao estreitar a janela a Estrutura fecha-se; ao alargar volta.
    useEffect(() => {
        const wide = window.matchMedia(`(min-width: ${NARROW_PX}px)`);
        const onChange = () => setIsSidebarOpen(wide.matches);
        wide.addEventListener('change', onChange);
        return () => wide.removeEventListener('change', onChange);
    }, [setIsSidebarOpen]);

    const openPanel = useCallback((panel: Panel) => {
        setActivePanel(panel);
        makeRoom();
    }, [makeRoom]);
    const closeAllPanels = useCallback(() => setActivePanel(null), []);
    const togglePanel = useCallback((panel: Panel) => {
        setActivePanel(prev => prev === panel ? null : panel);
        makeRoom();
    }, [makeRoom]);

    return {
        isSidebarOpen, setIsSidebarOpen, restoreSidebar,
        activePanel,
        showGrammarSidebar: activePanel === 'grammar',
        showValidationSidebar: activePanel === 'validation',
        showImageGallerySidebar: activePanel === 'imageGallery',
        showPrintPdfSidebar: activePanel === 'printPdf',
        showCommentsSidebar: activePanel === 'comments',
        showBoxSidebar: activePanel === 'box',
        showTableSidebar: activePanel === 'table',
        showTextSidebar: activePanel === 'text',
        showParagraphSidebar: activePanel === 'paragraph',
        openPanel, closeAllPanels, togglePanel,
    };
}

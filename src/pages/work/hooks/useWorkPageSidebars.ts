import { useState, useCallback, useEffect } from 'react';

/** Largura a partir da qual cabem a Estrutura, o editor e um painel lateral ao mesmo tempo. */
const WIDE_SCREEN_PX = 1920;

/** Abaixo disto (meia janela, zoom alto) a Estrutura e os painéis passam por cima do editor. */
export const NARROW_PX = 1024;

export type Panel = 'grammar' | 'validation' | 'imageGallery' | 'printPdf' | 'comments' | 'box' | 'table' | 'text' | 'paragraph';

// Um único painel lateral aberto de cada vez — activePanel substitui 5 booleans paralelos
// que tinham de ser mantidos mutuamente exclusivos à mão em openPanel/closeAllPanels/togglePanel.
export function useWorkPageSidebars() {
    const [isSidebarOpen, setIsSidebarOpen] = useState(() => window.innerWidth >= NARROW_PX);
    const [activePanel, setActivePanel] = useState<Panel | null>(null);

    // Ao estreitar a janela a Estrutura fecha-se; ao alargar volta.
    useEffect(() => {
        const wide = window.matchMedia(`(min-width: ${NARROW_PX}px)`);
        const onChange = () => setIsSidebarOpen(wide.matches);
        wide.addEventListener('change', onChange);
        return () => wide.removeEventListener('change', onChange);
    }, []);

    const openPanel = useCallback((panel: Panel) => {
        setActivePanel(panel);
        if (window.innerWidth < WIDE_SCREEN_PX) setIsSidebarOpen(false);
    }, []);
    const closeAllPanels = useCallback(() => setActivePanel(null), []);
    const togglePanel = useCallback((panel: Panel) => {
        setActivePanel(prev => prev === panel ? null : panel);
        if (window.innerWidth < WIDE_SCREEN_PX) setIsSidebarOpen(false);
    }, []);

    return {
        isSidebarOpen, setIsSidebarOpen,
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

import { useState, useCallback } from 'react';

/** Largura a partir da qual cabem a Estrutura, o editor e um painel lateral ao mesmo tempo. */
const WIDE_SCREEN_PX = 1920;

export type Panel = 'grammar' | 'validation' | 'imageGallery' | 'printPdf' | 'comments' | 'box' | 'table' | 'text' | 'paragraph';

// Um único painel lateral aberto de cada vez — activePanel substitui 5 booleans paralelos
// que tinham de ser mantidos mutuamente exclusivos à mão em openPanel/closeAllPanels/togglePanel.
export function useWorkPageSidebars() {
    const [isSidebarOpen, setIsSidebarOpen] = useState(true);
    const [activePanel, setActivePanel] = useState<Panel | null>(null);

    const openPanel = useCallback((panel: Panel) => setActivePanel(panel), []);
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

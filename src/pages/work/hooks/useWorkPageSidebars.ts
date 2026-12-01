import { useState, useCallback } from 'react';

/** Largura a partir da qual cabem a Estrutura, o editor e um painel lateral ao mesmo tempo. */
const WIDE_SCREEN_PX = 1920;

export type Panel = 'grammar' | 'validation' | 'imageGallery' | 'printPdf' | 'comments' | 'box' | 'text';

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

    // setShowXSidebar(bool) — API mantida para os call-sites existentes (todos só fecham
    // com `false`); abrir um painel específico continua a ser feito via openPanel/togglePanel.
    const setPanelOpen = (panel: Panel) => (open: boolean) => setActivePanel(open ? panel : null);

    return {
        isSidebarOpen, setIsSidebarOpen,
        activePanel,
        showGrammarSidebar: activePanel === 'grammar',
        setShowGrammarSidebar: setPanelOpen('grammar'),
        showValidationSidebar: activePanel === 'validation',
        setShowValidationSidebar: setPanelOpen('validation'),
        showImageGallerySidebar: activePanel === 'imageGallery',
        setShowImageGallerySidebar: setPanelOpen('imageGallery'),
        showPrintPdfSidebar: activePanel === 'printPdf',
        setShowPrintPdfSidebar: setPanelOpen('printPdf'),
        showCommentsSidebar: activePanel === 'comments',
        setShowCommentsSidebar: setPanelOpen('comments'),
        showBoxSidebar: activePanel === 'box',
        setShowBoxSidebar: setPanelOpen('box'),
        showTextSidebar: activePanel === 'text',
        setShowTextSidebar: setPanelOpen('text'),
        openPanel, closeAllPanels, togglePanel,
    };
}

import React from 'react';
import { Pilcrow, Type, Square, Pipette } from 'lucide-react';

type StylePanel = 'paragraph' | 'text' | 'box';

const BUTTONS: Array<[StylePanel, string, React.ReactNode]> = [
    ['paragraph', 'Estilos de Parágrafo', <Pilcrow size={18} />],
    ['text', 'Estilos de Caracteres', <Type size={18} />],
    ['box', 'Caixa', <Square size={18} />],
];

// Barra de ícones sempre visível entre o editor e os painéis (como a coluna de painéis do InDesign): abre/fecha os painéis
// de estilos. Fica no fluxo, à direita do editor: com um painel aberto o <main> já reserva o espaço dele à direita.
// O conta-gotas (useFormatPainter) também vive aqui: funciona com ou sem painel aberto.
export const StylesRail: React.FC<{
    active: string | null;
    onToggle: (panel: StylePanel) => void;
    painter: { on: boolean; canLoad: boolean; label: string; onToggle: () => void };
}> = ({ active, onToggle, painter }) => (
    <nav aria-label="Painéis de estilos" className="sticky top-[calc(var(--wp-header-h,57px)_+_16px)] shrink-0 flex flex-col gap-1 p-1 rounded-xl border border-border bg-surface shadow-sm">
        {BUTTONS.map(([panel, label, icon]) => (
            <button key={panel} type="button" onClick={() => onToggle(panel)} title={label} aria-label={label} aria-pressed={active === panel}
                className={`h-9 w-9 flex items-center justify-center rounded-lg transition-colors ${active === panel ? 'bg-slate-700 text-white' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'}`}>
                {icon}
            </button>
        ))}
        <div className="h-px mx-1 my-0.5 bg-border" />
        <button type="button" onClick={painter.onToggle} disabled={!painter.on && !painter.canLoad} aria-pressed={painter.on} aria-label="Conta-gotas de formatação"
            title={painter.on ? `Conta-gotas: ${painter.label}. Clica nos parágrafos para aplicar; Esc ou aqui para terminar.` : 'Conta-gotas: copiar a formatação do parágrafo atual'}
            className={`h-9 w-9 flex items-center justify-center rounded-lg transition-colors disabled:opacity-40 disabled:pointer-events-none ${painter.on ? 'bg-slate-700 text-white' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'}`}>
            <Pipette size={18} />
        </button>
    </nav>
);

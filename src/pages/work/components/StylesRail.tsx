import React from 'react';
import { Pilcrow, Type, Square, Pipette, Images, Save, MessageSquare, Eye, Table } from 'lucide-react';
import { placeLabel } from '../../../../shared/app-places.js';

type RailPanel = 'paragraph' | 'text' | 'box' | 'table' | 'imageGallery' | 'comments';

const BUTTONS: Array<[RailPanel, string, React.ReactNode]> = [
    ['imageGallery', 'Galeria de Imagens', <Images size={18} />],
    ['comments', placeLabel('comments'), <MessageSquare size={18} />],
    ['paragraph', 'Estilos de Parágrafo', <Pilcrow size={18} />],
    ['text', 'Estilos de Caracteres', <Type size={18} />],
    ['box', 'Caixa', <Square size={18} />],
    ['table', 'Tabela', <Table size={18} />],
];

// Barra de ícones sempre visível entre o editor e os painéis (como a coluna de painéis do InDesign): abre/fecha os painéis
// de estilos, a Galeria e os Comentários. Fica no fluxo, à direita do editor: com um painel aberto o <main> já reserva o espaço dele à direita.
// O conta-gotas (useFormatPainter) também vive aqui: funciona com ou sem painel aberto.
const hhmm = (d: Date) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export const StylesRail: React.FC<{
    active: string | null;
    onToggle: (panel: RailPanel) => void;
    readOnly: boolean;
    unresolvedComments: number;
    painter: { on: boolean; canLoad: boolean; label: string; onToggle: () => void };
    preview: { disabled: boolean; onPreview: () => void };
    tools: React.ReactNode;
    assistant: React.ReactNode;
    save: { disabled: boolean; lastSaved: Date | null; unsaved: boolean; onSave: () => void };
}> = ({ active, onToggle, readOnly, unresolvedComments, painter, preview, tools, assistant, save }) => (
    <nav aria-label="Painéis laterais" className="sticky top-[calc(var(--wp-header-h,57px)_+_16px)] z-30 has-[[aria-expanded=true]]:z-[105] shrink-0 -ml-2 flex flex-col gap-1 [@media(max-height:700px)]:gap-0.5 p-1 rounded-xl border border-border bg-surface shadow-sm">
        {BUTTONS.map(([panel, label, icon]) => (
            <React.Fragment key={panel}>
            <button type="button" onClick={() => onToggle(panel)} disabled={readOnly && (panel === 'imageGallery' || panel === 'comments')} data-tip={label} aria-label={label} aria-pressed={active === panel}
                className={`relative h-9 w-9 flex items-center justify-center rounded-lg transition-colors disabled:opacity-40 disabled:pointer-events-none ${active === panel ? 'bg-slate-700 text-white' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'}`}>
                {icon}
                {panel === 'comments' && unresolvedComments > 0 && (
                    <span className="absolute -top-1 -right-1 px-1 rounded text-[11px] leading-4 font-black bg-amber-100 text-amber-700">{unresolvedComments}</span>
                )}
            </button>
            {/* Galeria, Comentários e Pré-visualizar formam a primeira secção. */}
            {panel === 'comments' && (
                <>
                    <button type="button" onClick={preview.onPreview} disabled={preview.disabled} data-tip={placeLabel('preview')} aria-label={placeLabel('preview')}
                        className="h-9 w-9 flex items-center justify-center rounded-lg transition-colors disabled:opacity-40 disabled:pointer-events-none text-slate-500 hover:bg-slate-100 hover:text-slate-800">
                        <Eye size={18} />
                    </button>
                    <div className="h-px mx-1 my-0.5 bg-border" />
                </>
            )}
            </React.Fragment>
        ))}
        <button type="button" onClick={painter.onToggle} disabled={!painter.on && !painter.canLoad} aria-pressed={painter.on} aria-label="Conta-gotas de formatação"
            title={painter.on ? `Conta-gotas: ${painter.label}. Clica nos parágrafos para aplicar; Esc ou aqui para terminar.` : 'Conta-gotas: copiar a formatação do parágrafo atual'}
            className={`h-9 w-9 flex items-center justify-center rounded-lg transition-colors disabled:opacity-40 disabled:pointer-events-none ${painter.on ? 'bg-slate-700 text-white' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'}`}>
            <Pipette size={18} />
        </button>
        <div className="h-px mx-1 my-0.5 bg-border" />
        {tools}
        <div className="h-px mx-1 my-0.5 bg-border" />
        <button type="button" onClick={save.onSave} disabled={save.disabled}
            data-tip={[save.unsaved ? 'Guardar: há alterações por gravar' : 'Guardar', save.lastSaved && `última gravação às ${hhmm(save.lastSaved)}`].filter(Boolean).join(' · ')}
            aria-label={[save.unsaved ? 'Guardar, há alterações por gravar' : 'Guardar', save.lastSaved && `última gravação às ${hhmm(save.lastSaved)}`].filter(Boolean).join(', ')}
            className="relative w-9 min-h-9 py-1 flex flex-col items-center justify-center gap-0.5 rounded-lg transition-colors text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 disabled:pointer-events-none">
            {save.unsaved && <span className="absolute top-0.5 right-0.5 h-2 w-2 rounded-full bg-amber-500" />}
            <Save size={18} />
            {save.lastSaved && <span className="text-[11px] leading-none tabular-nums">{hhmm(save.lastSaved)}</span>}
        </button>
        {assistant}
    </nav>
);

import React, { useState } from 'react';
import { RotateCcw, Trash2, X, AlignLeft, AlignCenter, AlignRight, AlignJustify, AlignVerticalJustifyStart, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, type LucideIcon } from 'lucide-react';
import { Row, Select, Section, Num } from './panelFields';
import type { BoxBorderStyle } from '../editor/boxProps';
import { EMPTY_TABLE, type TableInfo, type TableProps, type TableScope } from '../editor/tableProps';
import type { BlockEdit } from '../editor/blockEditing';

const SCOPES: ReadonlyArray<readonly [TableScope, string]> = [['cell', 'Célula'], ['row', 'Linha'], ['column', 'Coluna'], ['table', 'Tabela']];
const BORDERS: ReadonlyArray<readonly [BoxBorderStyle, string]> = [['', 'Padrão'], ['solid', 'Sólido'], ['dashed', 'Tracejado'], ['dotted', 'Pontilhado']];
const ALIGNS: ReadonlyArray<readonly [TableProps['align'], string, LucideIcon]> = [['left', 'Esquerda', AlignLeft], ['center', 'Centro', AlignCenter], ['right', 'Direita', AlignRight], ['justify', 'Justificado', AlignJustify]];
const VALIGNS: ReadonlyArray<readonly [TableProps['valign'], string, LucideIcon]> = [['top', 'Topo', AlignVerticalJustifyStart], ['middle', 'Meio', AlignVerticalJustifyCenter], ['bottom', 'Fundo', AlignVerticalJustifyEnd]];

// Quadrado de cor com o nome por baixo; o ✕ volta a herdar do livro.
const Swatch: React.FC<{ label: string; value: string; fallback: string; onChange: (v: string) => void }> = ({ label, value, fallback, onChange }) => (
    <div className="relative flex flex-col items-center gap-1">
        <label className="flex flex-col items-center gap-1 text-xs text-text-muted cursor-pointer">
            <input type="color" value={value || fallback} onChange={(e) => onChange(e.target.value)} aria-label={label} className="w-10 h-10 rounded-lg cursor-pointer border border-border p-0.5" />
            {label}
        </label>
        {value && <button type="button" onClick={() => onChange('')} title="Remover (herdar do livro)" aria-label={`Remover ${label.toLowerCase()}`}
            className="absolute -top-1.5 right-1/2 -mr-7 rounded-full border border-border bg-white p-0.5 text-text-muted hover:text-text-main"><X size={10} /></button>}
    </div>
);

// Botões de alinhamento: carregar no ativo volta ao padrão.
const Aligns = <T extends string>({ options, value, onChange }: { options: ReadonlyArray<readonly [T, string, LucideIcon]>; value: T; onChange: (v: T | '') => void }) => (
    <div className="flex rounded-lg border border-border p-0.5">
        {options.map(([v, label, Icon]) => (
            <button key={v} type="button" title={label} aria-label={label} aria-pressed={value === v} onClick={() => onChange(value === v ? '' : v)}
                className={`w-8 h-8 flex items-center justify-center rounded-md ${value === v ? 'bg-slate-700 text-white' : 'text-slate-500 hover:bg-slate-100'}`}><Icon size={15} /></button>
        ))}
    </div>
);

// Secção recolhida por omissão: o que se usa pouco.
const More: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
    <details className="group">
        <summary className="cursor-pointer select-none text-xs font-bold text-text-muted hover:text-slate-700">{title}</summary>
        <div className="flex flex-col gap-3 pt-3">{children}</div>
    </details>
);

// Medida em texto livre: grava ao sair/Enter (1 passo de undo).
const Size: React.FC<{ value: string; placeholder: string; onChange: (v: string) => void }> = ({ value, placeholder, onChange }) => {
    const [draft, setDraft] = useState<string | null>(null);
    const commit = () => {
        if (draft !== null) {
            const v = draft.trim();
            if (v !== value) onChange(/^\d+(\.\d+)?$/.test(v) ? `${v}px` : v); // número sem unidade = px
        }
        setDraft(null);
    };
    return <input value={draft ?? value} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit(); }}
        className="flex-1 min-w-0 h-9 rounded-lg border border-border px-2 text-sm outline-none focus:border-primary" />;
};

const BTN = 'px-3 h-8 rounded-lg border border-border text-xs text-text-main hover:bg-slate-50';

export const TableSection: React.FC<{ table: TableInfo; onEdit: (edit: BlockEdit) => void }> = ({ table, onEdit }) => {
    const [scope, setScope] = useState<TableScope>('cell');
    const value = scope === 'table' ? table.table : table.cell;
    const set = (patch: Partial<TableProps>) => onEdit({ target: 'table', scope, patch });
    const run = (label: string, cmd: string, arg?: unknown) => (
        <button key={label} type="button" className={BTN} onClick={() => onEdit({ target: 'tableCmd', cmd, arg })}>{label}</button>
    );
    const trash = (label: string, cmd: string) => (
        <button type="button" title={label} aria-label={label} className={`${BTN} text-text-muted`} onClick={() => onEdit({ target: 'tableCmd', cmd })}><Trash2 size={14} /></button>
    );
    const line = (label: string, buttons: React.ReactNode) => (
        <div className="flex items-center gap-2 text-sm font-medium text-text-main"><span className="w-20">{label}</span>{buttons}</div>
    );
    return (
        <>
            <div className="flex rounded-lg border border-border p-0.5 bg-slate-50" role="tablist" aria-label="Aplicar a">
                {SCOPES.map(([k, label]) => (
                    <button key={k} type="button" role="tab" aria-selected={scope === k} onClick={() => setScope(k)}
                        className={`flex-1 px-2 py-1.5 rounded-md text-xs font-bold transition-colors ${scope === k ? 'bg-white shadow-sm text-slate-800' : 'text-text-muted hover:text-slate-700'}`}>{label}</button>
                ))}
            </div>
            <Section key={scope}>
                <div className="grid grid-cols-3">
                    <Swatch label="Fundo" value={value.background} fallback="#ffffff" onChange={(background) => set({ background })} />
                    <Swatch label="Texto" value={value.color} fallback="#000000" onChange={(color) => set({ color })} />
                    <Swatch label="Contorno" value={value.borderColor} fallback="#000000" onChange={(borderColor) => set({ borderColor })} />
                </div>
                <div className="flex items-center gap-3 text-sm font-medium text-text-main">
                    <span>Contorno</span>
                    <span className="w-60 flex items-center gap-2">
                        <span className="w-24 flex items-center gap-1">
                            <Num value={value.borderWidth} unit="px" min={0} max={20} onChange={(borderWidth) => set({ borderWidth })} suffix={<span className="text-xs text-text-muted">px</span>} />
                        </span>
                        <Select value={value.borderStyle} options={BORDERS} onChange={(borderStyle) => set({ borderStyle })} />
                    </span>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    <div className="flex flex-col gap-1">
                        <span className="text-xs text-text-muted">Horizontal</span>
                        <Aligns options={ALIGNS} value={value.align} onChange={(align) => set({ align })} />
                    </div>
                    <div className="flex flex-col gap-1">
                        <span className="text-xs text-text-muted">Vertical</span>
                        <Aligns options={VALIGNS} value={value.valign} onChange={(valign) => set({ valign })} />
                    </div>
                </div>
                <More title="Tamanho">
                    <Row label="Largura"><Size value={value.width} placeholder="ex.: 50%" onChange={(width) => set({ width })} /></Row>
                    <Row label="Altura"><Size value={value.height} placeholder="ex.: 40px" onChange={(height) => set({ height })} /></Row>
                    <Row label="Espaço interior"><Size value={value.padding} placeholder="ex.: 0.5em" onChange={(padding) => set({ padding })} /></Row>
                </More>
                <button type="button" onClick={() => set(EMPTY_TABLE)} className={`${BTN} self-start inline-flex items-center gap-2`}><RotateCcw size={14} /> Repor</button>
            </Section>
            <Section title="Estrutura">
                {line('Linha', <>{run('+ acima', 'mceTableInsertRowBefore')}{run('+ abaixo', 'mceTableInsertRowAfter')}{trash('Eliminar linha', 'mceTableDeleteRow')}</>)}
                {line('Coluna', <>{run('+ antes', 'mceTableInsertColBefore')}{run('+ depois', 'mceTableInsertColAfter')}{trash('Eliminar coluna', 'mceTableDeleteCol')}</>)}
                {line('Células', <>{run('Unir', 'mceTableMergeCells')}{run('Dividir', 'mceTableSplitCells')}</>)}
                <More title="Mais">
                    <div className="flex flex-wrap gap-2">
                        {run(table.headerRow ? 'Tirar cabeçalho' : 'Linha de cabeçalho', 'mceTableRowType', { type: table.headerRow ? 'body' : 'header' })}
                        {run(table.caption ? 'Tirar legenda' : 'Pôr legenda', 'mceTableToggleCaption')}
                        {run('Eliminar tabela', 'mceTableDelete')}
                    </div>
                </More>
            </Section>
        </>
    );
};

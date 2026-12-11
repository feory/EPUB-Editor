// Tabela: leitura/escrita do aspeto por célula, linha, coluna ou tabela inteira (style inline, como o TinyMCE grava).
// As medidas são texto livre ("50%", "200px", "0.5em"): o conteúdo importado traz várias unidades.

import type { BoxBorderStyle } from './boxProps';

export type TableScope = 'cell' | 'row' | 'column' | 'table';

export interface TableProps {
    background: string;
    color: string;
    borderColor: string;
    borderWidth: number | null; // px
    borderStyle: BoxBorderStyle;
    padding: string;
    align: '' | 'left' | 'center' | 'right' | 'justify';
    valign: '' | 'top' | 'middle' | 'bottom';
    width: string;
    height: string;
}

export const EMPTY_TABLE: TableProps = { background: '', color: '', borderColor: '', borderWidth: null, borderStyle: '', padding: '', align: '', valign: '', width: '', height: '' };

/** O que o painel mostra: valores da célula do cursor e da própria tabela, e o estado do cabeçalho/legenda. */
export interface TableInfo { cell: TableProps; table: TableProps; headerRow: boolean; caption: boolean }

export interface TableDom { setStyle(el: HTMLElement, name: string, value: string | null): void }

/** O <input type="color"> só aceita #rrggbb; o CSSOM devolve rgb(). */
export function toHex(color: string): string {
    if (/^#[0-9a-f]{6}$/i.test(color)) return color.toLowerCase();
    const short = color.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i);
    if (short) return `#${short.slice(1).map((c) => c + c).join('')}`.toLowerCase();
    const rgb = color.match(/^rgb\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*\)$/i);
    return rgb ? `#${rgb.slice(1).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}` : '';
}

export function readTableProps(el: HTMLElement): TableProps {
    const s = el.style;
    return {
        background: toHex(s.backgroundColor),
        color: toHex(s.color),
        borderColor: toHex(s.borderColor),
        borderWidth: s.borderWidth ? parseFloat(s.borderWidth) : null,
        borderStyle: (s.borderStyle as BoxBorderStyle) || '',
        padding: s.padding,
        align: s.textAlign as TableProps['align'],
        valign: s.verticalAlign as TableProps['valign'],
        width: s.width,
        height: s.height,
    };
}

export const readTableInfo = (cell: HTMLElement): TableInfo => {
    const table = cell.closest('table') as HTMLTableElement;
    return {
        cell: readTableProps(cell),
        table: readTableProps(table),
        headerRow: !!cell.closest('thead') || Array.from(cell.parentElement!.children).every((c) => c.nodeName === 'TH'),
        caption: !!table.querySelector(':scope > caption'),
    };
};

/** Posição de cada célula na grelha, contando colspan/rowspan. */
function layout(table: HTMLTableElement) {
    const taken = new Set<string>();
    const at = new Map<HTMLElement, { r: number; c: number; rows: number; cols: number }>();
    Array.from(table.rows).forEach((row, r) => {
        let c = 0;
        for (const cell of Array.from(row.cells)) {
            while (taken.has(`${r},${c}`)) c++;
            const rows = cell.rowSpan || 1, cols = cell.colSpan || 1;
            for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) taken.add(`${r + i},${c + j}`);
            at.set(cell, { r, c, rows, cols });
            c += cols;
        }
    });
    return at;
}

/** As células do âmbito, a partir da célula do cursor — ou das várias selecionadas (data-mce-selected). */
export function cellsFor(cell: HTMLElement, scope: TableScope): HTMLElement[] {
    const table = cell.closest('table') as HTMLTableElement;
    const at = layout(table);
    const picked = Array.from(at.keys()).filter((c) => c.hasAttribute('data-mce-selected'));
    const base = picked.length > 1 ? picked : [cell];
    if (scope === 'cell') return base;
    if (scope === 'table') return Array.from(at.keys());
    const [from, span] = scope === 'row' ? (['r', 'rows'] as const) : (['c', 'cols'] as const);
    return Array.from(at).filter(([, p]) => base.some((b) => {
        const q = at.get(b)!;
        return p[from] < q[from] + q[span] && q[from] < p[from] + p[span];
    })).map(([el]) => el);
}

const CSS_NAME: Record<keyof TableProps, string> = {
    background: 'background-color', color: 'color', borderColor: 'border-color', borderWidth: 'border-width', borderStyle: 'border-style',
    padding: 'padding', align: 'text-align', valign: 'vertical-align', width: 'width', height: 'height',
};

const BORDER: Array<keyof TableProps> = ['borderColor', 'borderWidth', 'borderStyle'];

/**
 * Escreve `patch` no âmbito. Na tabela inteira o aspeto vai a TODAS as células (o fundo da própria célula tapava o da tabela),
 * o contorno também ao <table>, e a largura/altura só ao <table> (centrado quando a largura é em % abaixo de 100).
 */
export function applyTableProps(dom: TableDom, cell: HTMLElement, scope: TableScope, patch: Partial<TableProps>): void {
    const table = cell.closest('table') as HTMLTableElement;
    const cells = cellsFor(cell, scope);
    for (const key of Object.keys(patch) as Array<keyof TableProps>) {
        const raw = patch[key];
        const value = raw === null || raw === undefined || raw === '' ? null : key === 'borderWidth' ? `${raw}px` : String(raw);
        const sized = key === 'width' || key === 'height';
        const targets = scope !== 'table' ? cells : sized ? [table] : BORDER.includes(key) ? [table, ...cells] : cells;
        targets.forEach((el) => dom.setStyle(el, CSS_NAME[key], value));
        if (scope === 'table' && key === 'width') {
            const side = value && /%$/.test(value) && parseFloat(value) < 100 ? 'auto' : null;
            dom.setStyle(table, 'margin-left', side);
            dom.setStyle(table, 'margin-right', side);
        }
        // Tirar na tabela também limpa o que o próprio <table> tinha (importado).
        if (scope === 'table' && !sized && value === null) dom.setStyle(table, CSS_NAME[key], null);
    }
}

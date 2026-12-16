// Tabela: leitura/escrita do aspeto por célula, linha, coluna ou tabela inteira (style inline, como o TinyMCE grava).
// As medidas são texto livre ("50%", "200px", "0.5em"): o conteúdo importado traz várias unidades.

import type { BoxBorderStyle } from './boxProps';
import { cssValue, readStyles, styleOf, type Fields, type StyleDom } from './appearance';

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

/** O que o painel mostra: os valores de cada âmbito a partir do cursor, e o estado do cabeçalho/legenda. */
export interface TableInfo { scopes: Record<TableScope, TableProps>; headerRow: boolean; caption: boolean }

export type TableDom = StyleDom;

const FIELDS: Fields<TableProps> = {
    background: ['background-color', 'color'], color: ['color', 'color'], borderColor: ['border-color', 'color'],
    borderWidth: ['border-width', 'px'], borderStyle: ['border-style', 'text'], padding: ['padding', 'text'],
    align: ['text-align', 'text'], valign: ['vertical-align', 'text'], width: ['width', 'text'], height: ['height', 'text'],
};

export const readTableProps = (el: HTMLElement): TableProps => readStyles<TableProps>(styleOf(el), FIELDS);

/**
 * O que está no âmbito, pela mesma regra com que applyTableProps escreve: o valor comum às células (vazio se diferem).
 * Na tabela inteira, a largura/altura são do <table>, e o que nenhuma célula define vem também dele (importado).
 */
export function readTableScope(cell: HTMLElement, scope: TableScope): TableProps {
    const values = cellsFor(cell, scope).map(readTableProps);
    const own = scope === 'table' ? readTableProps(cell.closest('table') as HTMLElement) : null;
    return Object.fromEntries((Object.keys(EMPTY_TABLE) as Array<keyof TableProps>).map((key) => {
        const [first] = values;
        if (own && (key === 'width' || key === 'height' || values.every((v) => v[key] === EMPTY_TABLE[key]))) return [key, own[key]];
        return [key, values.every((v) => v[key] === first[key]) ? first[key] : EMPTY_TABLE[key]];
    })) as unknown as TableProps;
}

export const readTableInfo = (cell: HTMLElement): TableInfo => {
    const table = cell.closest('table') as HTMLTableElement;
    const read = (scope: TableScope) => readTableScope(cell, scope);
    return {
        scopes: { cell: read('cell'), row: read('row'), column: read('column'), table: read('table') },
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

const BORDER: Array<keyof TableProps> = ['borderColor', 'borderWidth', 'borderStyle'];

/**
 * Escreve `patch` no âmbito. Na tabela inteira o aspeto vai a TODAS as células (o fundo da própria célula tapava o da tabela),
 * o contorno também ao <table>, e a largura/altura só ao <table> (centrado quando a largura é em % abaixo de 100).
 */
export function applyTableProps(dom: TableDom, cell: HTMLElement, scope: TableScope, patch: Partial<TableProps>): void {
    const table = cell.closest('table') as HTMLTableElement;
    const cells = cellsFor(cell, scope);
    for (const key of Object.keys(patch) as Array<keyof TableProps>) {
        const [css, kind] = FIELDS[key]!;
        const value = cssValue(kind, patch[key]);
        const sized = key === 'width' || key === 'height';
        const targets = scope !== 'table' ? cells : sized ? [table] : BORDER.includes(key) ? [table, ...cells] : cells;
        targets.forEach((el) => dom.setStyle(el, css, value));
        if (scope === 'table' && key === 'width') {
            const side = value && /%$/.test(value) && parseFloat(value) < 100 ? 'auto' : null;
            dom.setStyle(table, 'margin-left', side);
            dom.setStyle(table, 'margin-right', side);
        }
        // Tirar na tabela também limpa o que o próprio <table> tinha (importado).
        if (scope === 'table' && !sized && value === null) dom.setStyle(table, css, null);
    }
}

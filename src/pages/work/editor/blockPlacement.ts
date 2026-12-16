// Onde pode cair um bloco (arrasto da barra lateral, mover pela pega, menu "+") e como se insere um elemento novo: uma só regra.
import { isBreakClass, isFillerBlock } from '../../../utils/chapter-filler';
import { dropTargetAt } from './blockInteraction';
import { editBlocks } from './blockEdit';
import type { TinyMCEEditor } from './types';

/** Tabela 2×2 nova: a mesma forma que o plugin `table` cria (o mceInsertTable depende da seleção e no arrasto não criava nada). */
const ROW = '<tr><td style="width: 50%;"><br data-mce-bogus="1"></td><td style="width: 50%;"><br data-mce-bogus="1"></td></tr>';
export const TABLE_HTML = `<table style="border-collapse: collapse; width: 100%;" border="1"><tbody>${ROW}${ROW}</tbody></table>`;

const isHeading = (el: Element | undefined) => !!el && /^H[123]$/.test(el.nodeName);
const isMarker = (el: Element) => isBreakClass(el.className);

/** Os blocos de topo que contam (os nossos botões e linhas são bogus). */
export const topBlocks = (body: Element): HTMLElement[] =>
    (Array.from(body.children) as HTMLElement[]).filter((el) => !el.hasAttribute('data-mce-bogus'));

/**
 * Corrige o intervalo `gap` (inserir antes de `blocks[gap]`): nunca antes do marcador que abre o conteúdo (ficava fora do capítulo) nem entre um
 * marcador e o seu título (o capítulo saía das Ligações do Índice e podia ganhar um 2.º marcador) — nesses casos passa para depois do título.
 */
export function allowedGap(blocks: Element[], gap: number): number {
    if (gap === 0 && blocks[0] && isMarker(blocks[0])) gap = 1;
    const skippable = (el: Element | undefined) => !!el && !isMarker(el) && isFillerBlock(el);
    let marker = gap - 1;
    while (marker >= 0 && (skippable(blocks[marker]) || isHeading(blocks[marker]))) marker--; // o título pode vir em dois
    if (marker < 0 || !isMarker(blocks[marker])) return gap;
    let title = marker + 1;
    while (skippable(blocks[title])) title++;
    if (!isHeading(blocks[title])) return gap;
    while (isHeading(blocks[title + 1])) title++;
    return Math.max(gap, title + 1);
}

/** O nó antes do qual se insere nesse intervalo (null = no fim). */
export const refAt = (blocks: Element[], gap: number): Node | null => blocks[gap] ?? blocks[gap - 1]?.nextSibling ?? null;

/** Onde cai o que se larga à altura `y` (coords do iframe): `ref` para insertBefore e a linha a desenhar. */
export function dropPlace(y: number, blocks: HTMLElement[]): { ref: Node | null; line: { top: number; left: number; width: number } } | null {
    const hit = dropTargetAt(y, blocks.map((b) => b.getBoundingClientRect()));
    if (!hit) return null;
    const gap = allowedGap(blocks, hit.pos === 'before' ? hit.index : hit.index + 1);
    const at = blocks[gap] ?? blocks[blocks.length - 1];
    const rect = at.getBoundingClientRect();
    return { ref: refAt(blocks, gap), line: { top: blocks[gap] ? rect.top : rect.bottom, left: rect.left, width: rect.width } };
}

/** O sítio logo a seguir a `block` (menu "+"); dentro de uma caixa ou célula é mesmo o irmão seguinte. */
export function refAfter(block: Element, body: Element): Node | null {
    if (block.parentElement !== body) return block.nextSibling;
    const blocks = topBlocks(body);
    return refAt(blocks, allowedGap(blocks, blocks.indexOf(block as HTMLElement) + 1));
}

/** Elemento novo (caixa, grelha, tabela) antes de `ref`, num passo de undo, com o cursor no 1.º parágrafo ou célula. */
export function insertElement(editor: TinyMCEEditor, html: string, parent: Node, ref: Node | null): void {
    editBlocks(editor, () => {
        const wrap = editor.dom.create('div', {}, '');
        wrap.innerHTML = html;
        const added = wrap.firstElementChild!;
        parent.insertBefore(added, ref);
        editor.focus();
        editor.selection.setCursorLocation(added.querySelector('p,td')!, 0);
    });
}

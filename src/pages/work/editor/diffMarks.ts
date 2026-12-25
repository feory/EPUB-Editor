// Realce da comparação com um ficheiro no corpo do editor: único dono das classes, de as pintar e de as manter fora do livro gravado.
import type { DiffItem } from '../../../workers/diff.worker';

export const DIFF_SPANS = 'span.diff-char-add, span.diff-char-del';
const BLOCK_CLASSES = ['diff-highlight', 'diff-modify'];

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Tira o realce do DOM (o texto fica). */
export function clearDiffMarks(body: Element): void {
    body.querySelectorAll(DIFF_SPANS).forEach((span) => span.replaceWith(span.ownerDocument.createTextNode(span.textContent ?? '')));
    body.querySelectorAll(BLOCK_CLASSES.map((c) => `.${c}`).join(', ')).forEach((el) => {
        el.classList.remove(...BLOCK_CLASSES);
        if (!el.classList.length) el.removeAttribute('class'); // senão ficava class="" no livro
    });
}

/**
 * Pinta o resultado sobre `blocks` (getNonEmptyBlocks). O diff demora segundos e aponta por índice: um bloco cujo texto já não é o
 * que foi comparado salta-se, senão reescrevia-se por cima do que se escreveu entretanto. Devolve os índices reescritos.
 */
export function paintDiffMarks(blocks: Element[], items: DiffItem[]): Set<number> {
    const rewritten = new Set<number>();
    for (const item of items) {
        if (item.editorIndex == null) continue;
        const block = blocks[item.editorIndex];
        if (!block || (block.textContent ?? '').trim() !== item.editorText?.trim()) continue;
        if (item.type === 'insert') {
            block.classList.add('diff-highlight');
        } else if (item.type === 'modify' && item.charDiff) {
            // Com elementos dentro há formatação: só a classe, sem reescrever.
            if (block.children.length > 0) { block.classList.add('diff-highlight'); continue; }
            // As partes 'delete' são só do ficheiro: nunca entram no editor.
            block.innerHTML = item.charDiff.filter((p) => p.type !== 'delete')
                .map((p) => (p.type === 'insert' ? `<span class="diff-char-add">${escHtml(p.text)}</span>` : escHtml(p.text))).join('');
            block.classList.add('diff-modify');
            rewritten.add(item.editorIndex);
        }
    }
    return rewritten;
}

interface AstNode { attr(name: string): string | undefined; attr(name: string, value: string | null): unknown; unwrap(): void }
interface EditorLike {
    on(name: string, cb: () => void): unknown;
    serializer: { addAttributeFilter(name: string, cb: (nodes: AstNode[]) => void): void };
}

/** O serializer nunca emite o realce: com a comparação aberta escreve-se e grava-se, e ele ficava no livro. */
export function registerDiffMarks(editor: EditorLike): void {
    editor.on('PreInit', () => editor.serializer.addAttributeFilter('class', (nodes) => {
        for (const node of nodes) {
            const cls = node.attr('class') ?? '';
            if (!cls.includes('diff-')) continue;
            const names = cls.split(/\s+/);
            if (names.includes('diff-char-add') || names.includes('diff-char-del')) node.unwrap();
            else node.attr('class', names.filter((n) => !BLOCK_CLASSES.includes(n)).join(' ') || null);
        }
    }));
}

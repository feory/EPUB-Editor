// Realce dos problemas de gramática/ortografia no corpo do editor (span.grammar-error-highlight[data-error-index]).
// O índice de cada marca é o do problema na lista (`grammarIssues`); resolver um problema tira-o da lista e as marcas
// seguintes descem um número. O módulo lembra-se da lista que desenhou: quando a página volta a pedir `show` com a lista
// que ele próprio já acertou (depois de resolver/aplicar), só refiltra — não redesenha tudo (perdia-se a posição).
import { clearGrammarErrorsInBody, getContentBlocks, unwrapNode } from '../utils/editorDom';
import type { GrammarMatch } from '../hooks/useEbookGrammar';

export type GrammarFilter = 'all' | 'spelling' | 'grammar';
const MARK = 'grammar-error-highlight';

const sameIssues = (a: GrammarMatch[], b: GrammarMatch[]) => a.length === b.length && a.every((m, i) => m === b[i]);

function draw(body: HTMLElement, matches: GrammarMatch[]) {
    clearGrammarErrorsInBody(body);
    const blocks = getContentBlocks(body);
    const doc = body.ownerDocument;
    matches.forEach((match, index) => {
        if (!match.context || match.paragraphIndex === undefined) return;
        const block = blocks[match.paragraphIndex];
        if (!block) return;
        const errorText = match.context.text.substring(match.context.offset, match.context.offset + match.context.length);
        if (!errorText || errorText.length < 2) return;
        const walker = doc.createTreeWalker(block, NodeFilter.SHOW_TEXT, null);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const at = (node.textContent || '').indexOf(errorText);
            if (at === -1) continue;
            const range = doc.createRange();
            range.setStart(node, at);
            range.setEnd(node, at + errorText.length);
            const span = doc.createElement('span');
            span.className = MARK;
            span.title = match.message;
            span.setAttribute('data-error-index', String(index));
            span.setAttribute('data-issue-type', match.rule?.issueType === 'misspelling' ? 'spelling' : 'grammar');
            try { range.surroundContents(span); } catch { console.warn('Could not surround grammar error in block:', errorText); }
            break;
        }
    });
}

function applyFilter(body: HTMLElement, filter: GrammarFilter) {
    body.querySelectorAll<HTMLElement>(`.${MARK}`).forEach((span) => {
        const type = span.getAttribute('data-issue-type');
        const hidden = (filter === 'spelling' && type !== 'spelling') || (filter === 'grammar' && type !== 'grammar');
        span.style.textDecoration = hidden ? 'none' : '';
        span.style.cursor = hidden ? 'default' : 'pointer';
        span.style.background = hidden ? 'none' : '';
    });
}

/** Tira as marcas dos problemas `removed` e renumera as restantes (o índice de cada uma desce pelos removidos antes dela). */
function unmark(body: HTMLElement, removed: number[]) {
    for (const index of removed) {
        const span = body.querySelector(`.${MARK}[data-error-index="${index}"]`);
        if (span?.parentNode) { const parent = span.parentNode; unwrapNode(span); parent.normalize(); }
    }
    const sorted = [...removed].sort((a, b) => a - b);
    body.querySelectorAll(`.${MARK}[data-error-index]`).forEach((span) => {
        const index = parseInt(span.getAttribute('data-error-index') || '0', 10);
        const before = sorted.filter((r) => r < index).length;
        if (before) span.setAttribute('data-error-index', String(index - before));
    });
}

/**
 * `body` dá o corpo do editor (null antes de existir); `edit` corre uma alteração do texto como passo de desfazer.
 * Interface: `show` com a lista e o filtro sempre que algo muda (o capítulo, a lista, o filtro), `hide` ao fechar,
 * `resolve`/`apply` quando o utilizador resolve na barra — a lista que a página guardar a seguir é a que o módulo já desenhou.
 */
export function createGrammarHighlights(body: () => HTMLElement | null, edit: (change: () => void) => void) {
    let drawn: { issues: GrammarMatch[]; chapter: number } | null = null;

    const resolve = (indices: number[]) => {
        const el = body();
        if (!el || !drawn) return;
        unmark(el, indices);
        const removed = new Set(indices);
        drawn = { ...drawn, issues: drawn.issues.filter((_, i) => !removed.has(i)) };
    };

    return {
        /** Desenha `issues` no capítulo `chapter` (só refiltra se já são estas, no mesmo capítulo). */
        show(issues: GrammarMatch[], filter: GrammarFilter, chapter: number) {
            const el = body();
            if (!el) return;
            if (!drawn || drawn.chapter !== chapter || !sameIssues(drawn.issues, issues)) {
                draw(el, issues);
                drawn = { issues, chapter };
            }
            applyFilter(el, filter);
        },
        /** Tira todas as marcas (barra fechada, ou "Limpar marcas"); o `show` seguinte redesenha. */
        hide() {
            const el = body();
            if (el) clearGrammarErrorsInBody(el);
            drawn = null;
        },
        /** Problemas resolvidos sem mexer no texto (ignorar): tira as marcas. */
        resolve,
        /** Aplica a sugestão `suggestion` ao problema `index` (passo de desfazer) e tira-lhe a marca. */
        apply(index: number, suggestion: string) {
            const el = body();
            const marker = el?.querySelector(`.${MARK}[data-error-index="${index}"]`);
            if (!el || !marker?.parentNode) return;
            edit(() => { marker.textContent = suggestion; unwrapNode(marker); el.normalize(); });
            resolve([index]); // a marca já saiu: renumera as seguintes e acerta a lista
        },
    };
}

export type GrammarHighlights = ReturnType<typeof createGrammarHighlights>;

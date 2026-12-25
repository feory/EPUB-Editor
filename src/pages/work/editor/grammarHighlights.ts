// Realce dos problemas de gramática/ortografia no corpo do editor (span.grammar-error-highlight[data-error-index]).
// O índice de cada marca é o do problema na lista (`grammarIssues`); resolver um problema tira-o da lista e as marcas
// seguintes descem um número. O módulo lembra-se da lista que desenhou: quando a página volta a pedir `show` com a lista
// que ele próprio já acertou (depois de resolver/aplicar), só refiltra — não redesenha tudo (perdia-se a posição).
import { clearGrammarErrorsInBody, getContentBlocks, unwrapNode } from '../utils/editorDom';
import type { GrammarMatch } from '../hooks/useEbookGrammar';

export type GrammarFilter = 'all' | 'spelling' | 'grammar';
const MARK = 'grammar-error-highlight';

const sameIssues = (a: GrammarMatch[], b: GrammarMatch[]) => a.length === b.length && a.every((m, i) => m === b[i]);

const NEAR = 12;
/**
 * Onde está o erro no parágrafo: a ocorrência da palavra com o mesmo texto à volta que o contexto do LanguageTool e, entre iguais, a mais
 * perto do `offset` guardado (o texto pode ter sido editado desde a verificação). -1 se nenhuma serve (ex.: é o parágrafo de outro capítulo).
 */
function locate(text: string, { context, offset }: GrammarMatch): number {
    if (!context) return -1;
    const flat = text.replace(/\s/g, ' '), around = context.text.replace(/\s/g, ' ');
    const word = around.substring(context.offset, context.offset + context.length);
    if (!word) return -1;
    const first = around.startsWith('...') ? 3 : 0, last = around.endsWith('...') ? around.length - 3 : around.length;
    // Quantos caracteres batem para um lado; `edge` = bateu até ao fim do parágrafo ou do contexto.
    const side = (t: number, c: number, step: 1 | -1) => {
        let n = 0;
        for (;; t += step, c += step, n++) {
            if (c < first || c >= last) return { n, edge: true };
            if (t < 0 || t >= flat.length) return { n, edge: /[ .]/.test(around[c]) }; // o contexto pode seguir para o parágrafo vizinho
            if (flat[t] !== around[c]) return { n, edge: false };
        }
    };
    let best = -1, bestScore = -1;
    const distance = (at: number) => Math.abs(at - (offset ?? at));
    for (let at = flat.indexOf(word); at !== -1; at = flat.indexOf(word, at + 1)) {
        const before = side(at - 1, context.offset - 1, -1), after = side(at + word.length, context.offset + context.length, 1);
        if (!(before.edge && after.edge) && before.n < NEAR && after.n < NEAR) continue;
        const score = before.n + after.n;
        if (score > bestScore || (score === bestScore && distance(at) < distance(best))) { best = at; bestScore = score; }
    }
    return best;
}

function draw(body: HTMLElement, matches: GrammarMatch[]) {
    clearGrammarErrorsInBody(body);
    const blocks = getContentBlocks(body);
    const doc = body.ownerDocument;
    matches.forEach((match, index) => {
        if (!match.context || match.paragraphIndex === undefined) return;
        const block = blocks[match.paragraphIndex];
        if (!block) return;
        const start = locate(block.textContent || '', match);
        if (start === -1) return;
        const end = start + match.context.length;
        const walker = doc.createTreeWalker(block, NodeFilter.SHOW_TEXT, null);
        const pieces: [Node, number, number][] = []; // uma por nó de texto: a palavra pode estar partida por itálico
        for (let node = walker.nextNode(), pos = 0; node && pos < end; node = walker.nextNode()) {
            const size = (node.textContent || '').length;
            if (pos + size > start) pieces.push([node, Math.max(0, start - pos), Math.min(size, end - pos)]);
            pos += size;
        }
        for (const [node, from, to] of pieces) {
            const range = doc.createRange();
            range.setStart(node, from);
            range.setEnd(node, to);
            const span = doc.createElement('span');
            span.className = MARK;
            span.title = match.message;
            span.setAttribute('data-error-index', String(index));
            span.setAttribute('data-issue-type', match.rule?.issueType === 'misspelling' ? 'spelling' : 'grammar');
            range.surroundContents(span);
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
        for (const span of Array.from(body.querySelectorAll(`.${MARK}[data-error-index="${index}"]`))) {
            const parent = span.parentNode;
            if (parent) { unwrapNode(span); parent.normalize(); }
        }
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
    let held = false;

    const resolve = (indices: number[]) => {
        const el = body();
        if (!el || !drawn) return;
        unmark(el, indices);
        const removed = new Set(indices);
        drawn = { ...drawn, issues: drawn.issues.filter((_, i) => !removed.has(i)) };
    };

    return {
        /** Verificação a correr: a lista muda a cada lote (mais de 100 num livro grande) e só a final, já solta, se desenha. */
        hold(on: boolean) { held = on; },
        /** Desenha `issues` no capítulo `chapter` (só refiltra se já são estas, no mesmo capítulo). */
        show(issues: GrammarMatch[], filter: GrammarFilter, chapter: number) {
            const el = body();
            if (!el || held) return;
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
        /** Aplica a sugestão `suggestion` ao problema `index` (passo de desfazer) e tira-lhe a marca. `false`: não está marcado, nada mudou. */
        apply(index: number, suggestion: string): boolean {
            const el = body();
            const [marker, ...rest] = Array.from(el?.querySelectorAll(`.${MARK}[data-error-index="${index}"]`) ?? []);
            if (!el || !marker) return false;
            edit(() => { marker.textContent = suggestion; rest.forEach((r) => r.remove()); unwrapNode(marker); el.normalize(); });
            resolve([index]); // a marca já saiu: renumera as seguintes e acerta a lista
            return true;
        },
    };
}

export type GrammarHighlights = ReturnType<typeof createGrammarHighlights>;

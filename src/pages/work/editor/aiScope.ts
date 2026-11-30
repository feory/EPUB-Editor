// O ÂMBITO da IA: que blocos selecionados no editor limitam o pedido ao assistente. Único dono do ciclo de vida:
//  - abrir a conversa começa sem nada (nem cursor); fechá-la esquece o âmbito;
//  - com ela aberta, o cursor no editor escolhe os blocos; sem foco no editor o âmbito mantém-se (e volta a ser destacado);
//  - um clique fora do editor larga-o (nos painéis laterais o cursor fica, para o painel editar o bloco); os controlos da
//    conversa e os menus do editor não mexem em nada.
// O editor entra por um `host` (TinyMCE em produção, memória nos testes).
import type { TinyMCEEditor } from './types';
import { findBlocks, type SelectedBlocks } from '../ai/aiSelection';
import { selectedTopBlocks } from './selectedBlock';
import { MARK } from './ephemeral';

export interface AiScopeHost {
    hasFocus(): boolean;
    /** Os blocos sob o cursor (ou a seleção); null se não servem de âmbito. */
    read(): SelectedBlocks | null;
    /** Destaca estes blocos no editor (null = nenhum). */
    mark(blocks: SelectedBlocks | null): void;
    /** Tira o cursor e a seleção do editor (nenhum bloco fica ativo). */
    dropCursor(): void;
    /** O âmbito mudou. */
    report(blocks: SelectedBlocks | null): void;
}

/** O que um clique fora faz ao âmbito: nada, larga só o âmbito, ou larga também o cursor. */
export type ClickKind = 'keep' | 'scope' | 'all';

export function createAiScope(host: AiScopeHost) {
    let open = false;
    let selected: SelectedBlocks | null = null;
    let reported = JSON.stringify(null);
    const set = (next: SelectedBlocks | null) => {
        selected = next;
        host.mark(next);
        const json = JSON.stringify(next);
        if (json === reported) return;
        reported = json;
        host.report(next);
    };
    const clear = () => { if (!open) return; set(null); host.dropCursor(); };
    return {
        setOpen(next: boolean) {
            if (next === open) return;
            open = next;
            set(null);
            if (open) host.dropCursor();
        },
        /** O editor mexeu (cursor, seleção ou conteúdo recarregado por uma alteração). */
        refresh() {
            if (!open) return;
            if (host.hasFocus()) set(host.read()); else host.mark(selected);
        },
        click(kind: ClickKind) {
            if (!open || kind === 'keep') return;
            if (kind === 'all') clear(); else set(null);
        },
        /** O × do âmbito. */
        clear,
    };
}
export type AiScope = ReturnType<typeof createAiScope>;

const KEEP = '.tox, [role="dialog"], [data-editor-ui], [data-ai-sidebar] :is(textarea, input, select, button, a)';
const SIDE_PANEL = 'aside.fixed:not([data-ai-sidebar])';

/** `editor` = o contentor do editor na página. */
export function clickKind(target: Element, editor?: Node | null): ClickKind {
    if (!target.isConnected || editor?.contains(target) || target.closest(KEEP)) return 'keep';
    return target.closest(SIDE_PANEL) ? 'scope' : 'all';
}

export function tinymceAiScopeHost(editor: TinyMCEEditor, report: AiScopeHost['report']): AiScopeHost {
    return {
        hasFocus: () => editor.hasFocus(),
        read: () => selectedTopBlocks(editor.getBody(), editor.selection.getRng()),
        // marca efémera: não vai para o conteúdo gravado
        mark: (blocks) => {
            const wanted = new Set<Element>();
            const kids = Array.from(editor.getBody().children) as Element[];
            const at = blocks ? findBlocks(kids, blocks) : null;
            if (blocks && at !== null) {
                if (blocks.item !== undefined) { const li = kids[at].querySelectorAll('li')[blocks.item]; if (li) wanted.add(li); }
                else kids.slice(at, at + blocks.texts.length).forEach((el) => wanted.add(el));
            }
            const marked = editor.dom.select(`[${MARK.aiScope}]`) as Element[];
            if (marked.length === wanted.size && marked.every((el) => wanted.has(el))) return;
            marked.forEach((el) => { if (!wanted.has(el)) editor.dom.setAttrib(el, MARK.aiScope, null); });
            wanted.forEach((el) => editor.dom.setAttrib(el, MARK.aiScope, '1'));
        },
        dropCursor: () => {
            (editor.getDoc().activeElement as HTMLElement | null)?.blur();
            editor.selection.getSel()?.removeAllRanges();
            editor.nodeChanged(); // o bloco ativo (activeBlock.ts) reavalia-se sem cursor e limpa o anel
        },
        report,
    };
}

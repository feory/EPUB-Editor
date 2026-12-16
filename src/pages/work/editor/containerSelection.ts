// A caixa/grelha selecionada ao clicar na sua área (fora dos blocos): único dono da referência, da marca no elemento, da
// classe no body (esconde o anel do parágrafo) e do mini-menu escondido. Dura até novo clique, tecla ou uma ação que mude o DOM.
import { MARK, BODY_CLASS } from './ephemeral';
import type { TinyMCEEditor } from './types';

/** A marcada no DOM (para quem só tem o editor, ex. o painel do bloco). */
export const selectedContainerIn = (body: HTMLElement) => body.querySelector<HTMLElement>(`[${MARK.box}]`);

export type ContainerSelection = ReturnType<typeof createContainerSelection>;

export function createContainerSelection(
    editor: TinyMCEEditor,
    { onChange, suppressMiniMenu }: { onChange: () => void; suppressMiniMenu: (on: boolean) => void },
) {
    let selected: HTMLElement | null = null;
    const clear = () => {
        const el = selected;
        if (!el) return;
        selected = null;
        if (el.isConnected) editor.dom.setAttrib(el, MARK.box, null);
        editor.getBody().classList.remove(BODY_CLASS.boxSelected);
        suppressMiniMenu(false);
    };
    const select = (el: HTMLElement) => {
        if (selected !== el) {
            clear();
            selected = el;
            editor.dom.setAttrib(el, MARK.box, '1');
            editor.getBody().classList.add(BODY_CLASS.boxSelected);
            suppressMiniMenu(true);
        }
        onChange(); // mesmo repetida: a grelha vazia não tem onde pôr o cursor
    };
    // Clicar na área da caixa ou da grelha (padding, espaço entre células, grelha vazia) seleciona-a; dentro de um bloco não.
    editor.on('click', (e: MouseEvent) => {
        const t = e.target as HTMLElement;
        if (t.matches?.('.box, .grid')) select(t); else { clear(); onChange(); }
    });
    editor.on('keydown', () => { if (selected) { clear(); onChange(); } });
    return {
        select,
        clear,
        /** null também se o elemento saiu do documento (desfazer, apagar). */
        current(): HTMLElement | null {
            if (selected && !selected.isConnected) clear();
            return selected;
        },
    };
}

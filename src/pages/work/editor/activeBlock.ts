import type { TinyMCEEditor } from './types';
import { MARK, BODY_CLASS } from './ephemeral';

const VARS_ID = 'ps-active-vars';

/**
 * Bloco ativo (ver Design/CONTEXT.md): o parágrafo/título onde está o cursor, com o editor
 * focado, salvo se **recolhido** (2.º clique no mesmo bloco). Tem o anel; é o único com "+"
 * e pega; o Mini-menu aparece nele.
 *
 * Único dono deste estado: decide-o a cada NodeChange e escreve as marcas que o CSS lê
 * (`data-mce-psactive` no bloco, `ps-has-active` no body — contentStyles.ts). Quem precisa
 * de saber pergunta aqui, não reconstrói a resposta (nem a procura no DOM: o TinyMCE clona o
 * atributo para os <p> criados com Enter).
 *
 * A resposta é a do último NodeChange (não calculada ao vivo) — coincide sempre com o anel no
 * ecrã. O handler vai à FRENTE dos outros NodeChange: quem reage a seguir (pega, ...) já vê
 * a resposta nova, sem depender da ordem de registo.
 */
export interface ActiveBlock {
    /** O bloco ativo marcado no último NodeChange; null sem foco, recolhido ou fora de bloco. */
    current: () => HTMLElement | null;
    /** Este bloco foi recolhido (2.º clique)? Os critérios do Mini-menu usam isto. */
    isCollapsed: (block: Element | null) => boolean;
}

/**
 * Variáveis CSS do bloco ativo, numa regra só dele. No <body> herdavam-nas todos os blocos e cada mudança refazia o estilo do
 * livro inteiro (2808 blocos, Chrome: ~31 ms por movimento do cursor; assim, ~3 ms).
 */
export function setActiveVar(editor: TinyMCEEditor, name: string, value: string): void {
    const doc: Document = editor.getBody().ownerDocument;
    let el = doc.getElementById(VARS_ID) as HTMLStyleElement | null;
    if (!el) {
        el = doc.createElement('style');
        el.id = VARS_ID;
        el.textContent = `[${MARK.active}] {}`;
        doc.head.appendChild(el);
    }
    const { style } = el.sheet!.cssRules[0] as CSSStyleRule;
    if (style.getPropertyValue(name) !== value) style.setProperty(name, value); // escrever o mesmo valor também refaz o estilo
}

export function attachActiveBlock(
    editor: TinyMCEEditor,
    { blockOf }: { blockOf: (n: Node | null) => Element | null },
): ActiveBlock {
    let current: HTMLElement | null = null;
    let collapsed: Element | null = null;
    let prevClicked: Element | null = null;

    // 2.º clique no mesmo bloco: recolhe / volta a mostrar. Clique noutro bloco desfaz.
    editor.on('click', (e: MouseEvent) => {
        const block = blockOf(e.target as Node);
        if (block && block === prevClicked) {
            collapsed = collapsed === block ? null : block;
            editor.nodeChanged(); // a seleção não se move → forçar reavaliação
        } else {
            collapsed = null; // bloco novo: o NodeChange natural do clique já reavalia
        }
        prevClicked = block;
    });

    const clearMarks = () => editor.dom.select(`[${MARK.active}]`)
        .forEach((el: HTMLElement) => editor.dom.setAttrib(el, MARK.active, null));
    editor.on('init', clearMarks); // marcadores que vieram no conteúdo carregado

    // O que decide as medidas do bloco, sem as ler: tipo, classes, estilo, vizinho, largura da janela e o CSS do livro (cada
    // mudança dele troca o nó de texto do <style>).
    const lookOf = (block: HTMLElement): unknown[] => [
        block, block.className, block.getAttribute('style'), block.previousElementSibling, editor.getWin().innerWidth,
        block.ownerDocument.getElementById('custom-editor-styles')?.firstChild,
    ];
    let look: unknown[] = [];
    const VARS = [['--ps-ml', 'marginLeft'], ['--ps-mr', 'marginRight'], ['--ps-pt', 'paddingTop'], ['--ps-pr', 'paddingRight'], ['--ps-pb', 'paddingBottom'], ['--ps-pl', 'paddingLeft']] as const;

    editor.on('NodeChange', () => {
        // Só com foco real — colocação programática do cursor (entrada/troca de capítulo) não conta.
        const at = editor.hasFocus() ? blockOf(editor.selection.getNode()) as HTMLElement | null : null;
        const block = at && at !== collapsed && at !== editor.getBody() ? at : null;
        const marked: HTMLElement[] = editor.dom.select(`[${MARK.active}]`);
        const next = block ? lookOf(block) : [];
        // Cursor no mesmo bloco e nada mudou: não mexer. Tirar e repor a marca fazia o Chrome recalcular a página (com 7500
        // blocos, ~10 ms de cada vez), e uma seta dispara dois NodeChange.
        // Só em blocos de topo: dentro de uma caixa ou coluna, as medidas também mudam com o estilo dela.
        if (block && block.parentNode === editor.getBody() && current === block && marked.length === 1 && marked[0] === block && next.every((v, i) => v === look[i])) return;
        look = next;
        // Margens e padding do bloco (citação, recuo inline, padding-left definido no CSS do livro) antes de a regra do
        // anel os sobrepor: o CSS compensa e soma a partir deles em vez de os zerar (senão o texto encostava à esquerda).
        // Lidos antes de mexer nas marcas, com a página já calculada; só um bloco já marcado obriga a limpar primeiro.
        if (block?.hasAttribute(MARK.active)) editor.dom.setAttrib(block, MARK.active, null);
        const cs = block && editor.getWin().getComputedStyle(block);
        const box = cs ? VARS.map(([name, prop]) => [name, cs[prop] as string] as const) : [];
        // Limpar TODOS (não só o anterior): Enter no início de um bloco marcado clona o atributo.
        clearMarks();
        for (const [name, value] of box) setActiveVar(editor, name, value);
        if (block) editor.dom.setAttrib(block, MARK.active, '1');
        current = block;
        // Classe em vez de body:has([data-mce-psactive]): com milhares de blocos o :has era
        // reavaliado a cada nó inserido/removido (dropdown de estilos ~1,4s → ~25ms).
        // toggle com force não mexe no DOM se o estado não mudou.
        editor.getBody().classList.toggle(BODY_CLASS.hasActive, !!current);
    }, true);

    return {
        current: () => current,
        isCollapsed: (block) => !!block && block === collapsed,
    };
}

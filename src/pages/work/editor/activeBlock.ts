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

    editor.on('NodeChange', () => {
        // Limpar TODOS (não só o anterior): Enter no início de um bloco marcado clona o atributo.
        clearMarks();
        current = null;
        // Só com foco real — colocação programática do cursor (entrada/troca de capítulo) não conta.
        if (editor.hasFocus()) {
            const block = blockOf(editor.selection.getNode()) as HTMLElement | null;
            if (block && block !== collapsed && block !== editor.getBody()) {
                // Margens e padding do bloco (citação, recuo inline, padding-left definido no CSS do livro) antes de a regra do
                // anel os sobrepor: o CSS compensa e soma a partir deles em vez de os zerar (senão o texto encostava à esquerda).
                const cs = editor.getWin().getComputedStyle(block);
                setActiveVar(editor, '--ps-ml', cs.marginLeft);
                setActiveVar(editor, '--ps-mr', cs.marginRight);
                setActiveVar(editor, '--ps-pt', cs.paddingTop);
                setActiveVar(editor, '--ps-pr', cs.paddingRight);
                setActiveVar(editor, '--ps-pb', cs.paddingBottom);
                setActiveVar(editor, '--ps-pl', cs.paddingLeft);
                editor.dom.setAttrib(block, MARK.active, '1');
                current = block;
            }
        }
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

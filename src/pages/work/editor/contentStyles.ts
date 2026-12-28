import { activeBlockCss, gridActiveCss, gripCss, PLUS_SIZE, COL_OUTLINE_OFFSET } from './blockGeometry';
import { MARK, BODY_CLASS } from './ephemeral';
import { BREAK_ATTR } from '../../../utils/chapter-filler';

// content_style do editor: o CSS do livro + estilos só-editor (diff/spell/noBreak/
// marcadores de UI/hr). Os marcadores `data-mce-*` nunca exportam para EPUB.

export function buildContentStyle(currentCss: string): string {
    return currentCss + `
.diff-highlight { outline: 2px solid #10b981; background: #d1fae5 !important; border-radius: 2px; }
.diff-modify    { outline: 2px solid #f59e0b; background: #fffbeb !important; border-radius: 2px; }
.diff-char-add  { background: #d1fae5; color: #065f46; border-radius: 2px; padding: 0 1px; }
.diff-char-del  { background: #ffe4e6; color: #9f1239; text-decoration: line-through; border-radius: 2px; padding: 0 1px; opacity: 0.8; }
html body.mce-content-body { padding-inline: max(1rem, calc((100% - 46em) / 2)); }
::spelling-error { text-decoration: underline wavy #e53e3e; text-decoration-thickness: 2px; }
.idx-link { text-decoration: underline dotted; text-decoration-color: #64748b; text-underline-offset: 3px; background-color: rgba(100, 116, 139, 0.08); border-radius: 2px; cursor: default; }
.comment-anchor { background-color: rgba(245, 158, 11, 0.18); border-bottom: 2px solid #f59e0b; cursor: pointer; }
.comment-anchor.comment-anchor-resolved { background-color: transparent; border-bottom-color: #cbd5e1; opacity: 0.6; }
.noBreak { outline: 2px dashed #94a3b8; background: rgba(100,116,139,0.03); padding: 10px 31px; border-radius: 8px; margin: 12px -11px; }
.noBreak::before { content: "Unido"; float: right; margin: -10px -31px 0 6px; font-size: 11px; font-weight: bold; color: #475569; background: rgba(100,116,139,0.15); padding: 1px 5px; border-radius: 0 6px 0 4px; pointer-events: none; }
.grid { min-height: 3em; } /* só-editor: grelha vazia clicável (onde cai o "+" interno) */
.grid, .grid > .col { outline: 1px dashed #94a3b8; outline-offset: ${COL_OUTLINE_OFFSET}px; border-radius: 2px; } /* só-editor: borda cinzenta da grelha e das colunas (o outline não afeta o layout; o mesmo afastamento faz coincidir as bordas exteriores) */
.noBreak [${MARK.active}] { box-shadow: 0 0 0 3px #fff, 0 0 0 4px #475569 !important; }
/* Bloco ativo: padding + anel (geometria em blockGeometry.ts — partilhada com o JS). */
${activeBlockCss()}
${gridActiveCss()}
/* Caixa selecionada (clique na área da caixa): anel à volta dela; o do parágrafo esconde-se. */
[${MARK.box}] { border-radius: 2px !important; box-shadow: 0 0 0 3px #fff, 0 0 0 4px #dbe2ea !important; }
body.${BODY_CLASS.boxSelected} [${MARK.active}] { box-shadow: none !important; }
body.${BODY_CLASS.formatPainter}, body.${BODY_CLASS.formatPainter} * { cursor: copy !important; }
/* Pega de mover (::before do bloco ativo), também em blockGeometry.ts. */
${gripCss()}
[${MARK.empty}]::before { content: 'Escreve algo…'; color: #94a3b8; pointer-events: none; }
[${MARK.htmlEdit}] { visibility: hidden !important; }
[${MARK.pulse}] { animation: ps-pulse 2s; }
/* Blocos a que o assistente de IA fica limitado: fundo cinzento claro (sem mexer na geometria). */
[${MARK.aiScope}] { background: rgba(148, 163, 184, 0.18) !important; border-radius: 2px; }
@keyframes ps-pulse { 0% { background-color: rgba(226, 232, 240, 0); } 20% { background-color: rgba(226, 232, 240, 1); } 100% { background-color: rgba(226, 232, 240, 0); } } /* cinzento claro do tema (#e2e8f0) */
/* Nº de página na margem: clicável para o editar (setup.ts). Mais específico que o CSS do livro, que lhe tira o rato. */
body:not(.mce-content-readonly) span.pagebreak[data-page] { pointer-events: auto; cursor: pointer; padding: 2px 4px; right: 22px; } /* 22px: fora da barra de scroll, que tapava o nº */
/* Botão "+" (inserir bloco): só CSS, ::after do bloco de topo, centrado na borda inferior.
   Sem position:relative no bloco (passaria a ser o contentor de span.pagebreak e deslocava o
   folio): absoluto na posição ESTÁTICA (fim do bloco) e centrado com cqw do próprio bloco.
   Existe SEMPRE (oculto) para aparecer e desaparecer com transição; visibility:hidden também
   o tira do hit-test (não tapa cliques no texto do bloco seguinte).
   Clique reconhecido por coordenadas em useBlockOverlays (pseudo-elementos não têm eventos).
   Com um bloco ativo (${MARK.active}; body.${BODY_CLASS.hasActive}, posta por activeBlock.ts — NÃO usar :has,
   muito lento com milhares de blocos) só ESSE mostra o "+"; sem nenhum, qualquer bloco em hover.
   ${MARK.plusOpen} = menu de inserção aberto (rato saiu do bloco, o "+" fica). */
:is(body:not(.mce-content-readonly), body:not(.mce-content-readonly) .box) > :is(p,h1,h2,h3,h4,h5,h6):not(${BREAK_ATTR}) { container-type: inline-size; }
:is(body:not(.mce-content-readonly), body:not(.mce-content-readonly) .box) > :is(p,h1,h2,h3,h4,h5,h6):not(${BREAK_ATTR})::after {
  content: "+"; position: absolute; z-index: 1; display: block; box-sizing: border-box;
  width: ${PLUS_SIZE}px; height: ${PLUS_SIZE}px; margin: calc(var(--plus-dy, 0px) - ${PLUS_SIZE / 2}px) 0 0 calc(50cqw - ${PLUS_SIZE / 2}px);
  border: 1px solid #e2e8f0; border-radius: 50%; background: #fff;
  color: #334155; font: 400 15px/15.5px system-ui, sans-serif; text-align: center; text-indent: 0;
  letter-spacing: 0; text-transform: none; cursor: pointer; user-select: none;
  visibility: hidden; opacity: 0; transform: scale(.6);
  transition: opacity .2s ease-in, transform .2s ease-in, visibility 0s linear .2s;
}
/* O mesmo "+" na borda inferior da caixa selecionada (medidas em useBlockOverlays). Existe em todas, oculto, para
   aparecer e desaparecer com transição. */
body:not(.mce-content-readonly) .box::after {
  content: "+"; position: absolute; z-index: 1; display: block; box-sizing: border-box;
  width: ${PLUS_SIZE}px; height: ${PLUS_SIZE}px;
  margin: calc(var(--ps-box-y, 0px) - ${PLUS_SIZE / 2}px) 0 0 calc(var(--ps-box-x, 0px) - ${PLUS_SIZE / 2}px);
  border: 1px solid #e2e8f0; border-radius: 50%; background: #fff;
  color: #334155; font: 400 15px/15.5px system-ui, sans-serif; text-align: center; text-indent: 0;
  letter-spacing: 0; text-transform: none; cursor: pointer; user-select: none;
  visibility: hidden; opacity: 0; transform: scale(.6);
  transition: opacity .3s ease, transform .3s ease, visibility 0s linear .3s;
}
body:not(.mce-content-readonly) .box[${MARK.box}]::after {
  visibility: visible; opacity: 1; transform: none;
  transition: opacity .3s ease, transform .3s ease, visibility 0s;
}
/* A entrada usa a transição DESTE estado: atraso de 60ms evita o "piscar" ao passar o rato por vários blocos. */
:is(body:not(.mce-content-readonly):not(.${BODY_CLASS.hasActive}):not(.${BODY_CLASS.gripMenu}), body:not(.mce-content-readonly):not(.${BODY_CLASS.hasActive}):not(.${BODY_CLASS.gripMenu}) .box) > :is(p,h1,h2,h3,h4,h5,h6):not(${BREAK_ATTR}):hover::after,
:is(body:not(.mce-content-readonly):not(.${BODY_CLASS.gripMenu}), body:not(.mce-content-readonly):not(.${BODY_CLASS.gripMenu}) .box) > :is(p,h1,h2,h3,h4,h5,h6):not(${BREAK_ATTR}):is([${MARK.active}]:hover,[${MARK.plusOpen}])::after {
  visibility: visible; opacity: 1; transform: none;
  transition: opacity .22s ease-out .06s, transform .22s ease-out .06s, visibility 0s linear .06s;
}
hr { border: none; box-sizing: content-box; height: 1px; background: #cbd5e1; background-clip: content-box; padding: 8px 0; width: 40%; margin: 1em auto; }
hr.divider-full { width: 100%; }
span.manual-anchor::before { content: '⚓'; font-size: 0.8em; color: #64748b; cursor: default; } /* só-editor: marcador da âncora manual */
span.manual-anchor:hover::after { content: ' ' attr(data-label); font: 11px system-ui, sans-serif; color: #475569; background: #f1f5f9; border-radius: 6px; padding: 0 6px; }
/* content_css:false tira o CSS default do TinyMCE — sem isto as pegas de resize de
   imagem/tabela existem no DOM (editor.plugins.core) mas ficam invisíveis/inertes
   (sem position:absolute nem dimensão), tal como o helper de dimensões e o clone
   fantasma durante o arrasto. Regras replicadas do skin oxide (content.inline.css). */
.mce-resizehandle { background-color: #334155; border: 1px solid #334155; box-sizing: border-box; height: 10px; width: 10px; position: absolute; z-index: 1298; }
.mce-resizehandle:hover { background-color: #1e293b; }
img[data-mce-selected] { outline: 2px solid #334155; outline-offset: 1px; }
::selection { background: #cbd5e1; }
/* Quebras antigas: o azul pode vir do CSS já guardado no livro (injetado depois), daí o body a mais. */
body hr.chapter-break { border-top-color: #334155; }
body hr.chapter-break::after { color: #334155; }
/* Limites de colunas/linhas das tabelas: só ficam ativos (cursor e barra) ao fim de meio segundo em cima (ps-armed, setup.ts). */
.ephox-snooker-resizer-bar { background-color: #334155; opacity: 0; user-select: none; }
.ephox-snooker-resizer-cols.ps-armed { cursor: col-resize; }
.ephox-snooker-resizer-rows.ps-armed { cursor: row-resize; }
.ephox-snooker-resizer-bar.ps-armed, .ephox-snooker-resizer-bar.ephox-snooker-resizer-bar-dragging { opacity: .6; }
.mce-clonedresizable { cursor: default; opacity: .5; outline: 1px dashed #000; position: absolute; z-index: 10001; }
.mce-resize-helper { background: rgba(0,0,0,.75); border: 1px; border-radius: 3px; color: #fff; display: none; font-family: sans-serif; font-size: 12px; line-height: 14px; margin: 5px 10px; padding: 5px; position: absolute; white-space: nowrap; z-index: 10002; }
`;
}

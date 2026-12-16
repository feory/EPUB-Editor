const EDGE = 8;

/**
 * `ref` de um menu absoluto que não pode ficar cortado: desloca-o na vertical para caber na janela (e limita a altura, com scroll,
 * se nem assim cabe). Mede pelo layout (offsetTop), não pelo retângulo: o menu entra com uma animação de deslize.
 */
export const fitInViewport = (el: HTMLElement | null) => {
  const parent = el?.offsetParent;
  if (!el || !parent) return;
  el.style.translate = '';
  el.style.maxHeight = el.style.overflowY = ''; // com scroll próprio os submenus (fora da caixa) ficavam cortados: só se não couber mesmo
  if (el.offsetHeight > window.innerHeight - 2 * EDGE) { el.style.maxHeight = `${window.innerHeight - 2 * EDGE}px`; el.style.overflowY = 'auto'; }
  const top = parent.getBoundingClientRect().top + el.offsetTop;
  const dy = Math.max(EDGE - top, Math.min(0, window.innerHeight - EDGE - (top + el.offsetHeight)));
  if (dy) el.style.translate = `0 ${dy}px`;
};

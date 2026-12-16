/** Para pesquisar sem acentos nem maiúsculas. */
export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

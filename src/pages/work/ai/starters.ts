import type { Suggestion } from './tools/aiTool';

/** O que se oferece num painel vazio, para quem abre o assistente pela primeira vez: o que ele sabe fazer, sem alterar nada. */
export const STARTERS: readonly Suggestion[] = [
    { label: 'O livro está pronto para exportar?', prompt: 'O livro está pronto para exportar?' },
    { label: 'O que está inconsistente?', prompt: 'O que está inconsistente na formatação?' },
    { label: 'Comparar com o PDF', prompt: 'Compara a formatação com o PDF.' },
    { label: 'Relatório de falhas', prompt: 'Prepara um relatório com todas as falhas.' },
];

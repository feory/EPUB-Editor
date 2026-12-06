import type { Suggestion } from './tools/aiTool';
import type { PublicationFacts } from './publicationChecklist';

const READY: Suggestion = { label: 'O livro está pronto para exportar?', prompt: 'O livro está pronto para exportar?', direct: 'check_publication' };
const INCONSISTENT: Suggestion = { label: 'O que está inconsistente?', prompt: 'O que está inconsistente na formatação?' };
const REPORT: Suggestion = { label: 'Relatório de falhas', prompt: 'Prepara um relatório com todas as falhas.', direct: 'build_report' };

/** O que se oferece num painel vazio quando não se sabe nada do livro (modo leitura, ou falhou ler): o que o assistente sabe fazer, sem alterar nada. `direct`: corre no editor e mostra o cartão, sem o modelo. */
export const STARTERS: readonly Suggestion[] = [READY, INCONSISTENT, { label: 'Comparar com o PDF', prompt: 'Compara a formatação com o PDF.' }, REPORT];

const MAX = 5;

/** Só o que se aplica a ESTE livro, por ordem de utilidade: texto alternativo por escrever, Índice por ligar, com PDF compara-se, sem PDF oferece-se carregá-lo. `go`: abre algo da app em vez de pedir ao modelo. */
export function startersFor(facts: PublicationFacts, hasPdf: boolean): Suggestion[] {
    const unlinked = Math.max(0, facts.indice.linkable - facts.indice.linked);
    return [
        READY,
        ...(facts.images.withoutAlt ? [{ label: `Gerar texto alternativo (${facts.images.withoutAlt})`, prompt: 'Gerar texto alternativo', edits: true as const, go: 'gerar_alt' as const }] : []),
        ...(facts.indice.exists && unlinked ? [{ label: `Ligar o Índice (${unlinked} por ligar)`, prompt: 'Ligar o Índice', edits: true as const, go: 'indice' as const }] : []),
        ...(hasPdf ? [{ label: 'Comparar com o PDF', prompt: 'Compara a formatação com o PDF.' }] : [{ label: 'Carregar o PDF de impressão', prompt: 'Carregar o PDF de impressão', go: 'pdfPanel' as const }]),
        INCONSISTENT,
        REPORT,
    ].slice(0, MAX);
}

// Os cartões do painel: o resultado de uma ferramenta desenhado pelo editor (o modelo só escreve uma frase por cima), e as frases que o
// editor escreve sozinho quando a ferramenta corre num botão, sem o modelo. Só dados e texto, sem React.
import type { ChecklistItem } from './publicationChecklist';
import type { ValidationDigest } from '../../../utils/validation-digest';

/** Um grupo de diferenças de estilo face ao PDF, que o utilizador escolhe corrigir ou não. `why` identifica-o. */
export interface StyleGroup { why: string; add: string[]; remove: string[]; cases: { key: string; page: number; text: string }[] }

export type Card =
    | { kind: 'checklist'; items: ChecklistItem[] }
    | { kind: 'validations'; results: { name: string; ok: boolean; problems: number; error?: string; groups: { rule: string; severity: string; count: number; brief: string }[] }[] }
    | { kind: 'matches'; query: string; total: number; hits: { capitulo: number; bloco: number; titulo: string; excerto: string }[] }
    /** `emphasis`: negrito/itálico dentro do texto e maiúsculas (corrigem-se à mão); cartões guardados antes não o têm. */
    | { kind: 'styles'; groups: StyleGroup[]; emphasis?: { page: number; text: string; what: string }[] }
    | { kind: 'counts'; rows: { label: string; n: number }[]; skipped: string[] };

/** A descrição de uma regra de validação só até onde diz O QUE está mal: o "onde resolver" que vem a seguir ("…: em Galeria → …") já está no botão. */
export const brief = (description: string): string => {
    const first = description.split(/: em |\. /)[0].trim();
    return first.length > 100 ? `${first.slice(0, 99)}…` : first;
};

/** Os grupos de um resumo de validação numa linha; regras diferentes com a mesma descrição (o ACE repete-as) juntam-se. */
export function describeGroups(groups: ValidationDigest['groups'], max = 3): string {
    const byBrief = new Map<string, { rules: string[]; n: number }>();
    for (const g of groups) {
        const key = brief(g.description);
        const e = byBrief.get(key) ?? { rules: [], n: 0 };
        e.rules.push(g.rule);
        e.n += g.count;
        byBrief.set(key, e);
    }
    const lines = [...byBrief].slice(0, max).map(([text, e]) => `${e.rules.join(', ')} (${e.n}): ${text}`);
    return `${lines.join('; ')}${byBrief.size > max ? '…' : ''}`;
}

const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} e ${xs.at(-1)}` : xs[0] ?? '');

/** A frase do veredicto da lista de verificação, escrita sem modelo (os botões do painel). */
export function checklistVerdict(items: ChecklistItem[]): string {
    const falta = items.filter((i) => i.estado === 'falta').map((i) => i.item.toLowerCase());
    const aviso = items.filter((i) => i.estado === 'aviso').map((i) => i.item.toLowerCase());
    if (!falta.length && !aviso.length) return 'Está tudo pronto para exportar.';
    return `Ainda não está pronto: ${[falta.length && `falta ${list(falta)}`, aviso.length && `há avisos em ${list(aviso)}`].filter(Boolean).join('; ')}.`;
}

/** A frase do relatório de falhas, escrita sem modelo. */
export function reportVerdict(rows: { label: string; n: number }[], skipped: string[]): string {
    const total = rows.reduce((n, r) => n + r.n, 0);
    const head = total ? `Relatório pronto: ${total} ${total === 1 ? 'falha' : 'falhas'}.` : 'Relatório pronto: sem falhas.';
    return `${head}${skipped.length ? ` Não se fez: ${list(skipped)}.` : ''} Abre-se no botão «Abrir página».`;
}

/** O cartão em texto simples: o que o modelo vê no histórico quando o cartão veio de um botão (para poder responder a perguntas sobre ele). */
export function cardAsText(card: Card): string {
    switch (card.kind) {
        case 'checklist': return card.items.map((i) => `${i.estado === 'ok' ? '✔' : i.estado === 'falta' ? '✘' : i.estado === 'aviso' ? '⚠' : 'ℹ'} ${i.item}${i.detalhe ? ` — ${i.detalhe}` : ''}`).join('\n');
        case 'counts': return card.rows.map((r) => `${r.label}: ${r.n}`).join('\n');
        case 'validations': return card.results.map((r) => `${r.ok ? '✔' : '✘'} ${r.name}${r.problems ? ` — ${r.problems}` : ''}${r.error ? ` — ${r.error}` : ''}`).join('\n');
        case 'styles': return [...card.groups.map((g) => `${g.why}: ${g.cases.length}`), ...(card.emphasis ?? []).map((e) => `p. ${e.page} «${e.text}»: ${e.what}`)].join('\n');
        case 'matches': return `"${card.query}": ${card.total} blocos`;
    }
}

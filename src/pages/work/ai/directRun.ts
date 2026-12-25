// Os botões do painel que correm a ferramenta no editor SEM passar pelo modelo (poupa as 2 viagens, ~4–6 s): o editor mostra o cartão ou a
// proposta e escreve a frase. O modelo só entra se o utilizador perguntar mais — e para isso vê o resultado em texto no histórico.
import { AI_TOOLS } from './tools';
import type { Proposal, Suggestion, ToolContext } from './tools/aiTool';
import type { AiWorkspace } from './aiWorkspace';
import { summarizeProposal } from './aiAgent';
import { cardAsText, checklistVerdict, reportVerdict, type Card } from './cards';

/** `fix_*`: monta a proposta da operação (a mesma que o modelo pediria a preview_rules) e mostra-a para Aplicar. */
export type DirectTool = 'check_publication' | 'build_report' | 'fix_styles' | 'fix_page_list' | 'fix_figures';
const FIXES = new Set<DirectTool>(['fix_styles', 'fix_page_list', 'fix_figures']);

export interface DirectResult { text: string; card: Card | null; proposal: Proposal | null; report: string | null; suggestions: Suggestion[]; /** O que o modelo vê no histórico: a frase e o resultado em texto. */ note: string }

/** `only`: os grupos de diferenças escolhidos no cartão de estilos (fix_styles). */
export async function runDirect(name: DirectTool, workspace: AiWorkspace, only?: string[]): Promise<DirectResult> {
    let card: Card | null = null;
    let report: string | null = null;
    let proposal: Proposal | null = null;
    const suggestions: Suggestion[] = [];
    const ctx: ToolContext = {
        workspace, scope: null, propose: (p) => { proposal = p; }, offerRevert: () => {}, offerCompress: () => {},
        deliver: (r) => { report = r; }, card: (c) => { card = c; }, suggest: (s) => { suggestions.push(s); },
    };
    if (FIXES.has(name)) {
        const res = await AI_TOOLS.find((t) => t.name === 'preview_rules')!.run({ rules: [], operations: [{ type: name, ...(only && { only }) }] }, ctx);
        const p = proposal as Proposal | null;
        if (!p) { const text = res.is_error ? res.content : 'Não há nada que se corrija automaticamente (o que sobra pede decisão tua: vê o que a verificação indicou).'; return { text, card: null, proposal: null, report: null, suggestions: [], note: text }; }
        const lines = summarizeProposal(p);
        const text = `Proposta pronta (${lines.length} ${lines.length === 1 ? 'alteração' : 'alterações'}): vê o que muda e carrega em Aplicar.`;
        return { text, card: null, proposal: p, report: null, suggestions: [], note: `${text}\n${lines.join('\n')}` };
    }
    const res = await AI_TOOLS.find((t) => t.name === name)!.run({}, ctx);
    const shown = card as Card | null;
    if (res.is_error || !shown) return { text: res.content, card: null, proposal: null, report: null, suggestions: [], note: res.content };
    const text = shown.kind === 'checklist' ? checklistVerdict(shown.items) : shown.kind === 'counts' ? reportVerdict(shown.rows, shown.skipped) : '';
    return { text, card: shown, proposal: null, report, suggestions, note: `${text}\n${cardAsText(shown)}` };
}

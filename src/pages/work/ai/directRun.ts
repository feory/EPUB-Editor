// Os botões do painel que correm a ferramenta no editor e mostram o cartão SEM passar pelo modelo (poupa as 2 viagens, ~4–6 s): o
// editor escreve a frase do veredicto. O modelo só entra se o utilizador perguntar mais — e para isso vê o cartão em texto no histórico.
import { AI_TOOLS } from './tools';
import type { Suggestion, ToolContext } from './tools/aiTool';
import type { AiWorkspace } from './aiWorkspace';
import { cardAsText, checklistVerdict, reportVerdict, type Card } from './cards';

export type DirectTool = 'check_publication' | 'build_report';

export interface DirectResult { text: string; card: Card | null; report: string | null; suggestions: Suggestion[]; /** O que o modelo vê no histórico: a frase e o cartão em texto. */ note: string }

export async function runDirect(name: DirectTool, workspace: AiWorkspace): Promise<DirectResult> {
    let card: Card | null = null;
    let report: string | null = null;
    const suggestions: Suggestion[] = [];
    const ctx: ToolContext = {
        workspace, scope: null, propose: () => {}, offerRevert: () => {},
        deliver: (r) => { report = r; }, card: (c) => { card = c; }, suggest: (s) => { suggestions.push(s); },
    };
    const tool = AI_TOOLS.find((t) => t.name === name)!;
    const res = await tool.run({}, ctx);
    const shown = card as Card | null;
    if (res.is_error || !shown) return { text: res.content, card: null, report: null, suggestions: [], note: res.content };
    const text = shown.kind === 'checklist' ? checklistVerdict(shown.items) : shown.kind === 'counts' ? reportVerdict(shown.rows, shown.skipped) : '';
    return { text, card: shown, report, suggestions, note: `${text}\n${cardAsText(shown)}` };
}

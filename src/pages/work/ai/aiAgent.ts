// Ciclo do assistente de IA, sem React nem rede: o servidor (server/routes/ai.js) dá UMA resposta por chamada; aqui
// executam-se as ferramentas que ela pede (têm de correr onde está o livro) e volta-se a chamar até haver texto final.
// O modelo só PROPÕE: `proposal` é a última simulação válida, e aplicá-la é um passo separado, do utilizador.
import type { AiWorkspace } from './aiWorkspace';
import type { AiChange } from '../../../api/ebooks-api';
import type { RuleBlock } from './aiSelection';
import { runPlan } from './aiPlan';
import { AI_TOOLS } from './tools';
import type { Proposal, Suggestion, ToolContext, ToolResult } from './tools/aiTool';
import type { CompressChoice } from './tools/compressImages';
import type { Card } from './cards';
import { charStyles, paragraphStyles } from '../../../utils/user-styles';
import { EDITOR_CLASSES } from '../../../utils/editor-classes';
import { classesForRules } from '../../../utils/book-styles';
import { TOOL_SPECS } from '../../../../shared/ai-contract.js';
import { placePath } from '../../../../shared/app-places.js';

export type Block = { type: string; [key: string]: unknown };
export interface AgentMessage { role: 'user' | 'assistant'; content: string | Block[] }
export interface ChatResponse { content: Block[]; stop_reason: string | null }

export interface AgentResult {
    messages: AgentMessage[];
    text: string;
    proposal: Proposal | null;
    /** O relatório preparado nesta conversa (texto simples), se o modelo o pediu. */
    report: string | null;
    /** A alteração que o modelo propõe reverter (ou repor), à espera de confirmação. */
    revert: AiChange | null;
    /** A compressão das imagens que o modelo propõe, à espera de confirmação. */
    compress: CompressChoice | null;
    /** Passos seguintes que as ferramentas ofereceram (botões no painel), sem repetidos. */
    suggestions: Suggestion[];
    /** O cartão que a última ferramenta pediu para mostrar (null = nenhum). */
    card: Card | null;
}

const MAX_TURNS = 8;

/** Ferramentas que só leem o livro e não escrevem em `ctx`: podem correr juntas (as validações e o PDF demoram segundos). */
const READ_ONLY_TOOLS = new Set(['survey_book', 'run_validation', 'check_publication', 'check_page_list', 'check_styles', 'check_figures', 'check_text', 'search_docs', 'find_text']);

/** O que se diz ao utilizador enquanto cada ferramenta corre (as validações e o PDF demoram segundos): o `step` da especificação partilhada. */
export const stepLabel = (tool: string) => (TOOL_SPECS as Record<string, { step: string } | undefined>)[tool]?.step ?? 'A trabalhar…';
const textOf = (content: Block[]) => content.filter((b) => b.type === 'text').map((b) => String(b.text ?? '')).join('\n').trim();

export async function runAgent(opts: {
    messages: AgentMessage[];
    send: (messages: AgentMessage[], signal?: AbortSignal, onText?: (text: string) => void) => Promise<ChatResponse>;
    /** Parar: cancela o pedido em curso e não volta a chamar o modelo (rejeita com o `reason` do sinal). */
    signal?: AbortSignal;
    /** O livro aberto: as ferramentas leem-no na hora de cada chamada (ver aiWorkspace.ts). */
    workspace: AiWorkspace;
    /** Só este bloco: as regras ficam limitadas a ele e as operações (que mexem no livro todo) recusam-se. */
    scope?: RuleBlock | null;
    /** O que está a acontecer agora ('A pensar…' enquanto o modelo responde; o texto da ferramenta enquanto corre). */
    onStep?: (label: string) => void;
    /** O texto que o modelo escreve nesta volta, acumulado, à medida que chega ('' quando começa uma volta nova). */
    onText?: (text: string) => void;
}): Promise<AgentResult> {
    const messages = opts.messages;
    let proposal: AgentResult['proposal'] = null;
    let report: string | null = null;
    let revert: AiChange | null = null;
    let compress: CompressChoice | null = null;
    const suggestions: Suggestion[] = [];
    let card: Card | null = null;
    const ctx: ToolContext = {
        workspace: opts.workspace, scope: opts.scope ?? null, propose: (p) => { proposal = p; }, deliver: (r) => { report = r; }, offerRevert: (c) => { revert = c; }, offerCompress: (c) => { compress = c; }, card: (c) => { card = c; },
        suggest: (s) => { if (!suggestions.some((x) => x.label === s.label)) suggestions.push(s); },
    };

    const execute = async (call: Block): Promise<ToolResult> => {
        const tool = AI_TOOLS.find((t) => t.name === call.name);
        if (!tool) return { content: `ferramenta desconhecida: ${String(call.name)}`, is_error: true };
        // Uma ferramenta que lança não deita o pedido abaixo: o modelo vê o erro e explica ao utilizador.
        try { return await tool.run((call.input ?? {}) as Record<string, unknown>, ctx); }
        catch (e) { return { content: `a ferramenta ${tool.name} falhou: ${e instanceof Error ? e.message : String(e)}`, is_error: true }; }
    };

    const { messages: out, text: raw } = await runToolLoop({ messages, send: opts.send, signal: opts.signal, onStep: opts.onStep, onText: opts.onText, execute, stepLabel, parallel: (c) => READ_ONLY_TOOLS.has(String(c.name)) });
    const { text, choices } = takeChoices(raw);
    // a resposta manda para o texto alternativo: o atalho abre a Galeria já no gerador
    if (text.includes(placePath('alt'))) ctx.suggest({ label: 'Gerar texto alternativo', prompt: 'Gerar texto alternativo', edits: true, go: 'gerar_alt' });
    // As opções da pergunta vêm primeiro: é a elas que o utilizador está a responder.
    const offered = choices.map((c) => ({ label: c, prompt: c }));
    return { messages: out, text, proposal, report, revert, compress, card, suggestions: [...offered, ...suggestions.filter((s) => !choices.includes(s.label))] };
}

const CHOICE = /\[\[opcao:\s*([^\]\n]{1,80}?)\s*\]\]/g;

/** O modelo acaba uma pergunta com `[[opcao:…]]` por opção: saem do texto e viram botões (que enviam o próprio texto). */
export function takeChoices(text: string): { text: string; choices: string[] } {
    const choices = [...new Set([...text.matchAll(CHOICE)].map((m) => m[1]))].slice(0, 4);
    return { text: text.replace(CHOICE, '').replace(/\n{3,}/g, '\n\n').trim(), choices };
}

/**
 * O ciclo em si, sem ferramentas próprias: chama o modelo, corre as ferramentas que ele pede (`execute`) e volta a chamar até haver
 * texto final. Partilhado pelo assistente do editor (runAgent) e pelo da Importação InDesign (pages/indesign-ai/).
 */
export async function runToolLoop(opts: {
    messages: AgentMessage[];
    send: (messages: AgentMessage[], signal?: AbortSignal, onText?: (text: string) => void) => Promise<ChatResponse>;
    signal?: AbortSignal;
    onStep?: (label: string) => void;
    onText?: (text: string) => void;
    execute: (call: Block) => Promise<ToolResult>;
    stepLabel: (tool: string) => string;
    /** Chamadas seguidas que isto aceite correm em simultâneo; as outras, uma a uma e na ordem pedida. */
    parallel?: (call: Block) => boolean;
}): Promise<{ messages: AgentMessage[]; text: string }> {
    let messages = opts.messages;
    for (let turn = 0; turn < MAX_TURNS; turn++) {
        opts.signal?.throwIfAborted();
        opts.onStep?.('A pensar…');
        opts.onText?.('');
        const res = await opts.send(messages, opts.signal, opts.onText);
        messages = [...messages, { role: 'assistant', content: res.content }];
        if (res.stop_reason !== 'tool_use') {
            const text = textOf(res.content);
            const note = res.stop_reason === 'refusal' ? 'O assistente recusou este pedido.' : res.stop_reason === 'max_tokens' ? 'A resposta foi cortada.' : '';
            return { messages, text: text || note };
        }
        const results: Block[] = [];
        const run = async (group: Block[]) => {
            opts.signal?.throwIfAborted();
            opts.onStep?.(opts.stepLabel(String(group[0].name)));
            const done = await Promise.all(group.map((b) => opts.execute(b)));
            group.forEach((b, i) => results.push({ type: 'tool_result', tool_use_id: b.id, ...done[i] }));
        };
        let group: Block[] = [];
        for (const b of res.content.filter((x) => x.type === 'tool_use')) {
            if (group.length && !(opts.parallel?.(b) && opts.parallel(group[0]))) { await run(group); group = []; }
            group.push(b);
        }
        if (group.length) await run(group);
        messages = [...messages, { role: 'user', content: results }];
    }
    return { messages, text: 'O assistente excedeu o limite de passos. Reformula o pedido.' };
}

/**
 * O que o modelo tem de saber DEPOIS de o utilizador carregar em Aplicar: o botão é da interface, não passa pela conversa, e sem
 * esta nota o modelo achava que "nada foi aplicado". Leva o suficiente (regras, operações, valores antigos dos estilos) para
 * conseguir propor o inverso se o utilizador pedir para reverter.
 */
const INTERNAL_OP_FIELDS = new Set(['pdf', 'pages', 'css']);

export function appliedNote(p: NonNullable<AgentResult['proposal']>): AgentMessage {
    const summary = {
        rules: p.rules,
        // Sem os dados que o editor mete dentro das operações (o PDF inteiro em fix_styles/fix_figures, as páginas em fix_page_list, o CSS):
        // o modelo nunca os viu e, no histórico, passavam do limite do pedido seguinte ("conversa demasiado grande").
        operations: p.ops.filter((o) => o.type !== 'set_image_alts').map((o) => Object.fromEntries(Object.entries(o).filter(([k]) => !INTERNAL_OP_FIELDS.has(k)))),
        new_styles: p.styles,
        deleted_styles: p.removals,
        style_edits: p.edits.map((e) => ({ selector: e.selector, antes: e.before, depois: e.after })),
        blocos_alterados: p.reports.reduce((n, r) => n + r.changed, 0),
    };
    return { role: 'user', content: `[Sistema: o utilizador APLICOU a proposta anterior. As alterações já estão gravadas no livro e a versão anterior ficou no histórico como "Antes de IA".]\n${JSON.stringify(summary)}` };
}

export const discardedNote = (): AgentMessage => ({ role: 'user', content: '[Sistema: o utilizador DESCARTOU a proposta anterior. Nada foi alterado no livro.]' });


/**
 * O utilizador muda o nome de um estilo NOVO da proposta antes de aplicar. A classe nova (c-nome para caracteres) troca-se em
 * todo o lado onde a proposta a usa — o estilo, as regras que a acrescentam e as operações que a aplicam — e a simulação
 * refaz-se, para os exemplos e contagens mostrarem o nome certo. Devolve o erro se o nome não serve ou já existe.
 */
export function renameProposalStyle(p: Proposal, oldCls: string, newName: string, book: { parts: string[]; css: string }): { proposal: Proposal } | { error: string } {
    if (!p.styles.some((s) => s.cls === oldCls)) return { error: 'Esse estilo já não está na proposta.' };
    const kind = charStyles.isStyle(oldCls) ? charStyles : paragraphStyles;
    const cls = kind.classOf(newName);
    if (!cls) return { error: 'Escolhe um nome com letras ou números.' };
    if (cls === oldCls) return { proposal: p };
    const taken = new Set([...EDITOR_CLASSES, ...classesForRules(book.css), ...p.styles.filter((s) => s.cls !== oldCls).map((s) => s.cls)]);
    if (taken.has(cls)) return { error: `Já existe um estilo ".${cls}".` };

    const styles = p.styles.map((s) => (s.cls === oldCls ? { ...s, cls } : s));
    const rules = p.rules.map((r) => ((r.action.type === 'addClass' || r.action.type === 'removeClass') && r.action.value === oldCls ? { ...r, action: { ...r.action, value: cls } } : r));
    const ops = p.ops.map((o) => (o.type === 'inline_style_to_class' && o.cls === oldCls ? { ...o, cls } : o));
    const run = runPlan(book.parts, rules, ops, classesForRules(book.css, styles.map((s) => s.cls)));
    if (run.errors.length) return { error: run.errors.join('; ') };
    return { proposal: { ...p, styles, rules, ops, reports: run.reports, opResults: run.opResults } };
}

/** O resumo legível do que uma proposta fez, para o registo das alterações (até 30 linhas de 300 caracteres). */
export function summarizeProposal(p: Proposal): string[] {
    const lines = [
        ...p.reports.flatMap((r, i) => (r.changed > 0 ? [`Regra ${i + 1}: ${r.changed} ${r.changed === 1 ? 'bloco' : 'blocos'} em ${r.chapters.length} ${r.chapters.length === 1 ? 'capítulo' : 'capítulos'}`] : [])),
        ...p.opResults.filter((o) => o.changed).map((o) => `${o.label}: ${o.summary}`),
        ...p.styles.map((s) => `Estilo novo .${s.cls} { ${s.body} }`),
        ...p.removals.map((cls) => `Estilo apagado .${cls}`),
        ...p.edits.map((e) => `Estilo ${e.selector}: ${e.before || '(sem regra)'} → ${e.after || '(vazio)'}`),
    ];
    return lines.slice(0, 30).map((l) => l.slice(0, 300));
}

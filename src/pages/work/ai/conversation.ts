// A conversa com o assistente, sem React nem rede: as linhas que se mostram, as mensagens da API, a proposta (ou a reversão) à
// espera do utilizador e o que o modelo tem de saber depois de cada decisão. useAiAssistant só a liga ao React. A regra que
// importa: o modelo nunca ouve que algo aconteceu se não aconteceu.
import { stepLabel, runAgent, appliedNote, discardedNote, renameProposalStyle, summarizeProposal, type AgentMessage, type AgentResult, type ChatResponse } from './aiAgent';
import { blockContext, type SelectedBlocks } from './aiSelection';
import type { AiWorkspace } from './aiWorkspace';
import type { AiChange } from '../../../api/ebooks-api';
import { aiErrorMessage } from './aiError';
import { compactHistory, type StoredChat } from './chatStore';
import { surveyBook } from '../../../utils/book-survey';
import { changeAction } from './tools/revertChange';
import type { CompressChoice } from './tools/compressImages';
import type { Proposal, Suggestion } from './tools/aiTool';
import type { Card } from './cards';
import { runDirect, type DirectTool } from './directRun';
import { STARTERS, startersFor } from './starters';

export interface AiLine { role: 'user' | 'assistant'; text: string; /** Cartão desenhado pelo editor por baixo do texto (só nas respostas). */ card?: Card }

export interface ConversationState {
    lines: AiLine[];
    proposal: AgentResult['proposal'];
    /** O relatório preparado (texto): fica até pedir outro ou limpar a conversa; não se guarda ao recarregar a página. */
    report: string | null;
    /** A alteração que o utilizador tem de confirmar reverter (ou repor). */
    pendingRevert: AiChange | null;
    /** As imagens que o utilizador tem de confirmar comprimir (não se desfaz). */
    pendingCompress: CompressChoice | null;
    /** Versões gravadas pela última proposta aplicada: o painel mostra Reverter ao lado da confirmação. */
    lastApplied: { htmlFile?: string; cssFile?: string } | null;
    /** Botões do passo seguinte, até ao pedido seguinte. */
    suggestions: AgentResult['suggestions'];
    busy: boolean;
    /** O que o assistente está a fazer (vazio = nada em especial). */
    step: string;
    /** O que o modelo já escreveu da resposta em curso (vazio fora disso). */
    draft: string;
    error: string;
}

/** "✔ Aplicado: 42 blocos em 5 capítulos, 1 estilo novo." — o que a proposta mudou, para ficar na conversa. */
export function appliedLine(p: Proposal): string {
    const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
    const blocks = p.reports.reduce((t, r) => t + r.changed, 0);
    const chapters = new Set(p.reports.flatMap((r) => (r.changed > 0 ? r.chapters : []))).size;
    const parts = [
        ...(blocks ? [`${n(blocks, 'bloco', 'blocos')} em ${n(chapters, 'capítulo', 'capítulos')}`] : []),
        ...p.opResults.filter((o) => o.changed).map((o) => o.label),
        ...(p.styles.length ? [n(p.styles.length, 'estilo novo', 'estilos novos')] : []),
        ...(p.edits.length ? [n(p.edits.length, 'estilo alterado', 'estilos alterados')] : []),
        ...(p.removals.length ? [n(p.removals.length, 'estilo apagado', 'estilos apagados')] : []),
    ];
    return `✔ Aplicado${parts.length ? `: ${parts.join(', ')}` : ''}.`;
}

const SURVEY_OPEN = '[Resumo do livro agora (o mesmo que survey_book devolve):\n';
const SURVEY_SAME = '[O resumo do livro não mudou desde o último que recebeste.]\n';
// O resumo é JSON numa só linha, por isso termina no primeiro "]" seguido de fim de linha.
const SURVEY_RE = /\[Resumo do livro agora \(o mesmo que survey_book devolve\):\n[^\n]*\]\n/g;
const hasSurvey = (m: AgentMessage) => typeof m.content === 'string' && m.content.includes(SURVEY_OPEN);
const dropSurvey = (m: AgentMessage): AgentMessage => (hasSurvey(m) ? { ...m, content: (m.content as string).replace(SURVEY_RE, '[Resumo antigo do livro omitido.]\n') } : m);
const LOST_PROPOSAL = 'A proposta que estava por aplicar perdeu-se ao recarregar a página; nada foi alterado. Pede de novo se a quiseres.';
const note = (text: string): AgentMessage => ({ role: 'user', content: `[Sistema: ${text}]` });
const EMPTY: ConversationState = { lines: [], proposal: null, report: null, pendingRevert: null, pendingCompress: null, lastApplied: null, suggestions: [], busy: false, step: '', draft: '', error: '' };

export function createConversation({ workspace, chat, stored, save }: {
    workspace: AiWorkspace;
    /** Uma resposta do modelo (o servidor). */
    chat: (messages: AgentMessage[], signal?: AbortSignal, onText?: (text: string) => void) => Promise<ChatResponse>;
    /** A conversa guardada de antes (chatStore.ts), ou null. */
    stored: StoredChat | null;
    save: (chat: StoredChat) => void;
}) {
    // Uma proposta por aplicar não se guarda (o livro pode ter mudado): avisa-se o utilizador e o modelo.
    let history: AgentMessage[] = stored ? (stored.pending ? [...stored.history, note(LOST_PROPOSAL)] : stored.history) : [];
    let state: ConversationState = { ...EMPTY, lines: stored?.pending ? [...stored.lines, { role: 'assistant', text: LOST_PROPOSAL }] : stored?.lines ?? [] };
    let request = '';
    let controller: AbortController | null = null;
    let epoch = 0; // muda com "Nova conversa": o que vinha a caminho da anterior já não se escreve
    const listeners = new Set<() => void>();

    // A frase final do modelo sobre uma proposta está no passado ("Distribuídas 167 notas…"): só aparece depois de Aplicar.
    let held = '';
    const persist = () => save({ lines: state.lines, history, pending: !!state.proposal });
    /** Mudar o estado. As mensagens da API mudam sempre ANTES, junto com `lines` ou `proposal`: é aí que se grava. */
    const set = (patch: Partial<ConversationState>) => {
        state = { ...state, ...patch };
        if ('lines' in patch || 'proposal' in patch) persist();
        listeners.forEach((l) => l());
    };
    const say = (role: AiLine['role'], text: string) => set({ lines: [...state.lines, { role, text }] });
    persist();
    /** Uma proposta por aplicar que sai de cena: sem a nota, o modelo podia julgá-la aplicada. */
    const abandon = () => { if (state.proposal) history = [...history, discardedNote()]; };

    /** `false` se o pedido não chegou a correr, falhou ou foi cancelado (a interface devolve o texto à caixa). `only`: só estes blocos. */
    async function send(text: string, only: SelectedBlocks | null): Promise<boolean> {
        if (!text.trim() || state.busy) return false;
        const block = only ? workspace.locate(only) : null;
        if (only && !block) { set({ error: 'Não encontrei os blocos selecionados no livro. Seleciona-os de novo no editor ou tira o âmbito (×).' }); return false; }
        request = text.trim();
        const mine = epoch;
        const abort = controller = new AbortController();
        abandon();
        say('user', request);
        set({ proposal: null, pendingRevert: null, pendingCompress: null, lastApplied: null, suggestions: [], error: '', busy: true });
        try {
            const asked = block ? blockContext(workspace.parts(), block) + request : request;
            // O resumo do livro (~10k tokens) vai no histórico UMA vez, no pedido em que foi enviado: assim fica no prefixo que o fornecedor
            // põe em cache. Só se reenvia quando o livro mudou (o antigo fica "omitido"), ou quando o corte do histórico o levou. Vê-se pelo próprio histórico, por isso sobrevive a recarregar a página.
            const json = block ? '' : JSON.stringify(surveyBook(workspace.parts(), workspace.css()));
            const fresh = !!json && !history.some((m) => typeof m.content === 'string' && m.content.includes(`${SURVEY_OPEN}${json}]\n`)); // também depois de recarregar: o histórico guardado já o traz
            const base = fresh ? history.map(dropSurvey) : history;
            const survey = block ? '' : fresh ? `${SURVEY_OPEN}${json}]\n` : SURVEY_SAME;
            let previewed = false;
            const result = await runAgent({
                messages: [...base, { role: 'user', content: survey + asked }],
                scope: block, signal: abort.signal, send: chat, workspace,
                onStep: (step) => { if (step === stepLabel('preview_rules')) previewed = true; if (mine === epoch) set({ step }); },
                onText: (draft) => { if (mine === epoch) set({ draft: previewed ? '' : draft }); },
            });
            if (mine !== epoch) return true;
            result.messages[base.length] = { role: 'user', content: fresh ? survey + asked : asked };
            history = compactHistory(result.messages); // só o texto: as ferramentas não se reenviam nos pedidos seguintes (poupa tokens)
            // A frase da proposta ("Alterado…") só aparece ao aplicar; a resposta a uma pergunta é a explicação, e tem de se ver já.
            const hold = !!result.proposal && !request.endsWith('?');
            held = hold ? result.text : '';
            const text = hold ? '' : result.text || (result.card || result.proposal ? '' : '(sem resposta)');
            set({
                lines: text || result.card ? [...state.lines, { role: 'assistant', text, ...(result.card && { card: result.card }) }] : state.lines,
                proposal: result.proposal, pendingRevert: result.revert, pendingCompress: result.compress, suggestions: result.suggestions, report: result.report ?? state.report,
            });
            return true;
        } catch (e) {
            if (mine !== epoch) return true;
            if (abort.signal.aborted) { say('assistant', 'Pedido cancelado.'); return false; }
            set({ error: aiErrorMessage(e) });
            return false;
        } finally { if (mine === epoch) { controller = null; set({ step: '', draft: '', busy: false }); } }
    }

    /** Corre a ferramenta no editor e mostra o cartão, sem o modelo (botões do painel). O modelo vê o pedido e o cartão em texto no histórico. */
    async function direct(ask: string, tool: DirectTool, only?: string[]): Promise<boolean> {
        if (state.busy) return false;
        const mine = epoch;
        request = ask;
        abandon();
        say('user', ask);
        set({ proposal: null, pendingRevert: null, pendingCompress: null, lastApplied: null, suggestions: [], error: '', busy: true, step: stepLabel(tool) });
        try {
            const r = await runDirect(tool, workspace, only);
            if (mine !== epoch) return true;
            held = '';
            history = compactHistory([...history, { role: 'user', content: ask }, { role: 'assistant', content: r.note }]);
            set({ lines: [...state.lines, { role: 'assistant', text: r.text, ...(r.card && { card: r.card }) }], suggestions: r.suggestions, proposal: r.proposal, report: r.report ?? state.report });
            return true;
        } catch (e) {
            if (mine !== epoch) return true;
            set({ error: aiErrorMessage(e) });
            return false;
        } finally { if (mine === epoch) set({ step: '', busy: false }); }
    }

    /** Ao abrir o painel: aquece as validações lentas (ver warmValidations). */
    function warm(): void { workspace.warmValidations(); }

    /** Os botões do painel vazio, à medida do livro; os de sempre se não se conseguiu ler o livro. */
    async function starters(): Promise<readonly Suggestion[]> {
        try {
            const [facts, hasPdf] = await Promise.all([workspace.publicationFacts(), workspace.hasPdf()]);
            return facts ? startersFor(facts, hasPdf) : STARTERS;
        } catch { return STARTERS; }
    }

    async function apply(): Promise<void> {
        const { proposal } = state;
        if (!proposal || state.busy) return;
        const mine = epoch;
        set({ busy: true, error: '' });
        try {
            const result = await workspace.apply(proposal, request, summarizeProposal(proposal));
            if (mine !== epoch) return;
            if (result.status === 'applied') {
                history = [...history, appliedNote(proposal)];
                set({ lines: [...state.lines, { role: 'assistant', text: [held, appliedLine(proposal)].filter(Boolean).join('\n\n') }], proposal: null, lastApplied: result.snapshots });
                return;
            }
            const why = result.status === 'invalid' ? `Não foi aplicado: ${result.errors.join('; ')}` : 'Nada mudou: o livro já está assim.';
            history = [...history, note(`o utilizador carregou em Aplicar, mas a proposta NÃO foi aplicada. ${why} Nada foi alterado no livro.`)];
            set({ proposal: null, error: why });
        } catch { if (mine === epoch) set({ error: 'Não foi possível aplicar (gravar a versão anterior falhou).' }); }
        finally { if (mine === epoch) set({ busy: false }); }
    }

    async function confirmRevert(): Promise<void> {
        const change = state.pendingRevert;
        if (!change || state.busy) return;
        const reverting = changeAction(change) === 'reverter';
        const mine = epoch;
        set({ busy: true, error: '' });
        const ok = await (reverting ? workspace.revert(change) : workspace.restore(change));
        if (mine !== epoch) return;
        if (!ok) { set({ busy: false, error: reverting ? 'Não foi possível reverter.' : 'Não foi possível repor.' }); return; }
        history = [...history, note(reverting
            ? `o utilizador REVERTEU a alteração "${change.request}". O livro e os estilos voltaram ao estado anterior a ela.`
            : `o utilizador REPÔS a alteração "${change.request}": volta a estar aplicada.`)];
        say('assistant', reverting ? 'Alteração revertida.' : 'Alteração reposta.');
        set({ busy: false, pendingRevert: null, proposal: null, lastApplied: null }); // uma proposta calculada antes já não vale
    }

    async function confirmCompress(): Promise<void> {
        const choice = state.pendingCompress;
        if (!choice || state.busy) return;
        const mine = epoch;
        set({ busy: true, error: '', step: stepLabel('compress_images') });
        const res = await workspace.compressImages(choice);
        if (mine !== epoch) return;
        if (!res) { set({ busy: false, step: '', error: 'Não foi possível comprimir as imagens.' }); return; }
        const mb = (n: number) => `${(n / 1e6).toFixed(1)} MB`;
        const saved = `${res.compressed} de ${res.total}, de ${mb(res.before)} para ${mb(res.after)}`;
        history = [...history, note(`o utilizador confirmou e COMPRIMIU as imagens: ${saved}. Não se desfaz.`)];
        say('assistant', `✔ Imagens comprimidas: ${saved}.`);
        set({ busy: false, step: '', pendingCompress: null });
    }

    /** Reverter a proposta acabada de aplicar: abre o mesmo cartão Confirmar que o revert_change. */
    async function revertLast(): Promise<void> {
        const snap = state.lastApplied;
        if (!snap || state.busy) return;
        const change = (await workspace.changes()).find((c) => (snap.htmlFile && c.htmlFile === snap.htmlFile) || (snap.cssFile && c.cssFile === snap.cssFile));
        if (!change || changeAction(change) !== 'reverter') { set({ lastApplied: null, error: 'Não encontrei esta alteração no registo para a reverter.' }); return; }
        set({ pendingRevert: change, lastApplied: null });
    }

    return {
        state: () => state,
        subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
        send, direct, warm, starters, apply, confirmRevert, confirmCompress, revertLast,
        cancelRevert: () => set({ pendingRevert: null }),
        cancelCompress: () => set({ pendingCompress: null }),
        /** Parar: cancela o pedido em curso (o modelo deixa de ser chamado; o que a ferramenta já corria acaba sozinho). */
        stop: () => controller?.abort(),
        discard: () => {
            abandon();
            set({ proposal: null });
        },
        /** O utilizador muda o nome de um estilo novo da proposta; devolve o erro, se o nome não serve. */
        renameStyle: (oldCls: string, name: string): string | null => {
            if (!state.proposal) return null;
            const res = renameProposalStyle(state.proposal, oldCls, name, { parts: workspace.parts(), css: workspace.css() });
            if ('error' in res) return res.error;
            set({ proposal: res.proposal });
            return null;
        },
        reset: () => {
            epoch++;
            controller?.abort();
            controller = null;
            history = [];
            set(EMPTY);
        },
    };
}

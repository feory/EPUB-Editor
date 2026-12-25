// A conversa com o assistente da página inicial, sem React: responde a qualquer pergunta e, quando o utilizador anexa um
// .epub, trabalha sobre ele (Importação InDesign) a pedido. Guarda as linhas que se mostram, as mensagens da API, os textos
// alternativos à espera de aprovação e o EPUB convertido que o utilizador pode importar. Ao contrário do chat do editor, não se
// guarda (o ficheiro não sobrevive a recarregar a página) e o histórico leva as ferramentas: o mapa do analyze_indesign é
// preciso para converter depois das respostas do utilizador. Uma conversa longa vai encurtada (ver shorten.ts).
import { runToolLoop, type AgentMessage, type Block, type ChatResponse } from '../work/ai/aiAgent';
import { shorten } from './shorten';
import { aiErrorMessage } from '../work/ai/aiError';
import type { AiLine } from '../work/ai/conversation';
import { INDESIGN_TOOLS, type AltSuggestion, type CleanProposal, type IndesignApi, type IndesignSession } from './tools';
import { INDESIGN_TOOL_SPECS } from '../../../shared/ai-contract.js';
import { declareConformance, type Problem, type Warning } from '../../services/indesign/commands';
import { writeAlts } from '../../services/indesign/alt-texts';

export interface IndesignAssistantState {
    /** O EPUB anexado (null = nenhum). */
    fileName: string | null;
    lines: AiLine[];
    /** Sugestões de texto alternativo à espera de revisão (null = nenhuma). */
    alts: AltSuggestion[] | null;
    /** O último resultado: "adapt" (adaptado ao editor) importa-se ou descarrega-se; "clean" (optimizado) só se descarrega. Com `problems` (conteúdo perdido), "mesmo assim". */
    converted: { kind: 'clean' | 'adapt' | 'fix' | 'alt' | 'notes'; problems: Problem[]; warnings: Warning[] } | null;
    /** A optimização proposta, à espera do "Aprovar" (null = nenhuma). */
    cleanPlan: CleanProposal | null;
    /** As ações a oferecer como botões depois de anexar (até ao pedido seguinte). */
    choices: readonly AttachAction[];
    busy: boolean;
    step: string;
    error: string;
}

export interface AttachAction { label: string; prompt: string }
/** O que se pode fazer com o EPUB anexado (as ações do skill): o botão envia `prompt`, a conversa mostra `label`. */
export const ATTACH_ACTIONS: readonly AttachAction[] = [
    { label: 'Analisar', prompt: 'Analisa o EPUB.' },
    { label: 'Optimizar', prompt: 'Optimiza o EPUB (só limpar).' },
    { label: 'Adaptar ao editor', prompt: 'Adapta o EPUB ao editor.' },
    { label: 'Validar', prompt: 'Valida o EPUB.' },
    { label: 'Texto alternativo', prompt: 'Descreve as imagens sem texto alternativo.' },
];

const EMPTY: IndesignAssistantState = { fileName: null, lines: [], alts: null, converted: null, cleanPlan: null, choices: [], busy: false, step: '', error: '' };
const stepLabel = (tool: string) => (INDESIGN_TOOL_SPECS as Record<string, { step: string } | undefined>)[tool]?.step ?? 'A trabalhar…';
/** O que o modelo recebe com o pedido seguinte ao anexo (o utilizador vê só o nome do ficheiro e os botões das ações). */
export const attachNote = (name: string) => `[Anexo: "${name}" (EPUB). Substitui qualquer anexo anterior.]`;
export const attachImageNote = (name: string) => `[Anexo: "${name}" (imagem, para trocar no EPUB se o utilizador o pedir).]`;

export function createIndesignAssistant({ chat, api }: {
    chat: (messages: AgentMessage[], signal?: AbortSignal) => Promise<ChatResponse>;
    api: IndesignApi;
}) {
    let state = EMPTY;
    let session: IndesignSession | null = null;
    let history: AgentMessage[] = [];
    const attachments: NonNullable<IndesignSession['attachments']> = []; // imagens anexadas (também antes do EPUB)
    let pendingNote: string | null = null; // a nota do anexo vai com o pedido seguinte (anexar não chama o modelo)
    let controller: AbortController | null = null;
    let epoch = 0; // muda com Nova conversa: o que vinha a caminho já não se escreve
    const listeners = new Set<() => void>();
    const set = (patch: Partial<IndesignAssistantState>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
    const revokeAlts = () => state.alts?.forEach((s) => URL.revokeObjectURL(s.url));

    /** `shown` é o que aparece na conversa; o modelo recebe `text`. */
    async function send(text: string, shown = text): Promise<boolean> {
        if (!text.trim() || state.busy) return false;
        const mine = epoch;
        const abort = controller = new AbortController();
        const own = session;
        const offer: { list: AltSuggestion[] | null; clean: CleanProposal | null } = { list: null, clean: null };
        const content = (pendingNote ? `${pendingNote}\n` : '') + text.trim();
        set({ lines: [...state.lines, { role: 'user', text: shown.trim() }], choices: [], cleanPlan: null, error: '', busy: true });
        const execute = async (call: Block) => {
            const tool = INDESIGN_TOOLS.find((t) => t.name === call.name);
            if (!tool) return { content: `ferramenta desconhecida: ${String(call.name)}`, is_error: true as const };
            try { return await tool.run((call.input ?? {}) as Record<string, unknown>, { session: own, api, signal: abort.signal, offerAlts: (s) => { offer.list = s; }, offerClean: (p) => { offer.clean = p; } }); }
            catch (e) { if (abort.signal.aborted) throw e; return { content: `a ferramenta ${tool.name} falhou: ${e instanceof Error ? e.message : String(e)}`, is_error: true as const }; }
        };
        const messages: AgentMessage[] = [...history, { role: 'user', content }];
        const sent = shorten(messages);
        try {
            const result = await runToolLoop({
                messages: sent, send: chat, signal: abort.signal, execute, stepLabel,
                onStep: (step) => { if (mine === epoch) set({ step }); },
            });
            if (mine !== epoch) return true;
            history = [...messages, ...result.messages.slice(sent.length)];
            pendingNote = null; // só agora: um pedido falhado ou cancelado não entra no histórico, e o seguinte tem de levar o anexo
            if (offer.list) revokeAlts();
            const converted = own === session ? own?.result : undefined; // um anexo novo entretanto: o resultado já não é dele
            set({
                lines: [...state.lines, { role: 'assistant', text: result.text || '(sem resposta)' }],
                alts: offer.list ?? state.alts,
                cleanPlan: own === session ? offer.clean : null,
                converted: converted ? { kind: converted.kind, problems: converted.problems, warnings: converted.warnings } : state.converted,
            });
            return true;
        } catch (e) {
            if (mine !== epoch) return true;
            if (abort.signal.aborted) { set({ lines: [...state.lines, { role: 'assistant', text: 'Pedido cancelado.' }] }); return false; }
            set({ error: aiErrorMessage(e) });
            return false;
        } finally { if (mine === epoch) { controller = null; set({ step: '', busy: false }); } }
    }

    function reset() {
        epoch++;
        controller?.abort();
        controller = null;
        revokeAlts();
        session = null;
        history = [];
        pendingNote = null;
        attachments.length = 0;
        set(EMPTY);
    }

    return {
        state: () => state,
        subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
        send: (text: string) => send(text),
        /** Um dos botões das ações do anexo. */
        choose: (action: AttachAction) => send(action.prompt, action.label),
        stop: () => controller?.abort(),
        reset,
        /** Anexa um EPUB (substitui o anterior, a conversa continua) e oferece as ações em botões; não chama o modelo. */
        attach(file: File, bytes: Uint8Array) {
            if (state.busy) return false;
            revokeAlts();
            session = { file, bytes, alts: {}, attachments };
            pendingNote = [pendingNote, attachNote(file.name)].filter(Boolean).join('\n');
            set({ fileName: file.name, alts: null, converted: null, cleanPlan: null, choices: ATTACH_ACTIONS, lines: [...state.lines, { role: 'user', text: `📎 ${file.name}` }] });
            return true;
        },
        /** Anexa uma imagem (para trocar a capa ou outra imagem do EPUB, a pedido); não chama o modelo. */
        attachImage(file: File, bytes: Uint8Array) {
            if (state.busy) return false;
            attachments.push({ name: file.name, type: file.type, bytes });
            pendingNote = [pendingNote, attachImageNote(file.name)].filter(Boolean).join('\n');
            set({ lines: [...state.lines, { role: 'user', text: `📎 ${file.name}` }] });
            return true;
        },
        /** O utilizador aprovou (e editou) os textos alternativos: ficam logo num ficheiro sem mais mudanças (e entram na optimização
         *  ou adaptação seguinte), e o assistente continua. */
        async approveAlts(approved: AltSuggestion[]) {
            if (!session || state.busy) return;
            for (const s of approved) session.alts[s.path] = { alt: s.decorative ? '' : s.alt.trim(), decorative: s.decorative };
            revokeAlts();
            set({ alts: null, busy: true });
            const own = session;
            try {
                // só com o pedido de texto alternativo sozinho há EPUB só com os textos (forConversion: o resultado vem da optimização/adaptação).
                // Já optimizado/adaptado: não se troca esse resultado; o assistente volta a gerá-lo com os textos
                if (approved.length && !own.forConversion && (!own.result || own.result.kind === 'fix' || own.result.kind === 'alt')) {
                    own.result = { kind: 'alt', bytes: await declareConformance(await writeAlts(own.bytes, own.alts)), problems: [], warnings: [] };
                    if (own !== session) return;
                    set({ converted: { kind: 'alt', problems: [], warnings: [] } });
                }
            } catch (e) {
                if (own === session) set({ busy: false, error: `Não foi possível escrever o texto alternativo: ${e instanceof Error ? e.message : String(e)}` });
                return;
            }
            if (own !== session) return;
            set({ busy: false });
            await send(`Aprovei ${approved.length} ${approved.length === 1 ? 'texto alternativo' : 'textos alternativos'}${approved.length ? '' : ' (nenhum)'}. Continua.`);
        },
        /** O utilizador aprovou a optimização proposta: só essas opções correm, e o assistente continua. */
        approveClean() {
            if (!session || state.busy || !state.cleanPlan) return;
            session.cleanApproved = state.cleanPlan.key;
            void send('Aprovei a optimização proposta. Continua.');
        },
        /** O último resultado (optimizado ou adaptado), pronto a importar ou descarregar (null se ainda não houve). */
        convertedFile: () => (session?.result ? new File([session.result.bytes as Uint8Array<ArrayBuffer>], session.file.name, { type: 'application/epub+zip' }) : null),
    };
}

export type IndesignAssistant = ReturnType<typeof createIndesignAssistant>;

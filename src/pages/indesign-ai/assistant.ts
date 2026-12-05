// A conversa com o assistente da página inicial, sem React: responde a qualquer pergunta e, quando o utilizador anexa um
// .epub, trabalha sobre ele (Importação InDesign) a pedido. Guarda as linhas que se mostram, as mensagens da API, os textos
// alternativos à espera de aprovação e o EPUB convertido que o utilizador pode importar. Ao contrário do chat do editor, não se
// guarda (o ficheiro não sobrevive a recarregar a página) e o histórico vai inteiro ao modelo: o mapa do analyze_indesign é
// preciso para converter depois das respostas do utilizador.
import { runToolLoop, type AgentMessage, type Block, type ChatResponse } from '../work/ai/aiAgent';
import { aiErrorMessage } from '../work/ai/aiError';
import type { AiLine } from '../work/ai/conversation';
import { INDESIGN_TOOLS, type AltSuggestion, type IndesignApi, type IndesignSession } from './tools';
import { INDESIGN_TOOL_SPECS } from '../../../shared/ai-contract.js';
import type { Problem, Warning } from '../../services/indesign/commands';

export interface IndesignAssistantState {
    /** O EPUB anexado (null = nenhum). */
    fileName: string | null;
    lines: AiLine[];
    /** Sugestões de texto alternativo à espera de revisão (null = nenhuma). */
    alts: AltSuggestion[] | null;
    /** O último resultado: "adapt" (adaptado ao editor) importa-se ou descarrega-se; "clean" (optimizado) só se descarrega. Com `problems` (conteúdo perdido), "mesmo assim". */
    converted: { kind: 'clean' | 'adapt'; problems: Problem[]; warnings: Warning[] } | null;
    busy: boolean;
    step: string;
    error: string;
}

const EMPTY: IndesignAssistantState = { fileName: null, lines: [], alts: null, converted: null, busy: false, step: '', error: '' };
const stepLabel = (tool: string) => (INDESIGN_TOOL_SPECS as Record<string, { step: string } | undefined>)[tool]?.step ?? 'A trabalhar…';
/** O que o modelo recebe ao anexar (o utilizador vê só o nome do ficheiro): o prompt manda perguntar o que fazer com ele. */
export const attachNote = (name: string) => `[Anexo: "${name}" (EPUB). Substitui qualquer anexo anterior. O utilizador ainda não disse o que quer fazer com ele.]`;

export function createIndesignAssistant({ chat, api }: {
    chat: (messages: AgentMessage[], signal?: AbortSignal) => Promise<ChatResponse>;
    api: IndesignApi;
}) {
    let state = EMPTY;
    let session: IndesignSession | null = null;
    let history: AgentMessage[] = [];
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
        const offer: { list: AltSuggestion[] | null } = { list: null };
        set({ lines: [...state.lines, { role: 'user', text: shown.trim() }], error: '', busy: true });
        const execute = async (call: Block) => {
            const tool = INDESIGN_TOOLS.find((t) => t.name === call.name);
            if (!tool) return { content: `ferramenta desconhecida: ${String(call.name)}`, is_error: true as const };
            try { return await tool.run((call.input ?? {}) as Record<string, unknown>, { session: own, api, signal: abort.signal, offerAlts: (s) => { offer.list = s; } }); }
            catch (e) { if (abort.signal.aborted) throw e; return { content: `a ferramenta ${tool.name} falhou: ${e instanceof Error ? e.message : String(e)}`, is_error: true as const }; }
        };
        try {
            const result = await runToolLoop({
                messages: [...history, { role: 'user', content: text.trim() }], send: chat, signal: abort.signal, execute, stepLabel,
                onStep: (step) => { if (mine === epoch) set({ step }); },
            });
            if (mine !== epoch) return true;
            history = result.messages;
            if (offer.list) revokeAlts();
            const converted = own === session ? own?.result : undefined; // um anexo novo entretanto: o resultado já não é dele
            set({
                lines: [...state.lines, { role: 'assistant', text: result.text || '(sem resposta)' }],
                alts: offer.list ?? state.alts,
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
        set(EMPTY);
    }

    return {
        state: () => state,
        subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
        send: (text: string) => send(text),
        stop: () => controller?.abort(),
        reset,
        /** Anexa um EPUB (substitui o anterior, a conversa continua): o assistente pergunta o que fazer com ele. */
        attach(file: File, bytes: Uint8Array) {
            if (state.busy) return Promise.resolve(false);
            revokeAlts();
            session = { file, bytes, alts: {} };
            set({ fileName: file.name, alts: null, converted: null });
            return send(attachNote(file.name), `📎 ${file.name}`);
        },
        /** O utilizador aprovou (e editou) os textos alternativos: entram na conversão seguinte e o assistente continua. */
        approveAlts(approved: AltSuggestion[]) {
            if (!session || state.busy) return;
            for (const s of approved) session.alts[s.path] = { alt: s.decorative ? '' : s.alt.trim(), decorative: s.decorative };
            revokeAlts();
            set({ alts: null });
            void send(`Aprovei ${approved.length} ${approved.length === 1 ? 'texto alternativo' : 'textos alternativos'}${approved.length ? '' : ' (nenhum)'}. Continua.`);
        },
        /** O último resultado (optimizado ou adaptado), pronto a importar ou descarregar (null se ainda não houve). */
        convertedFile: () => (session?.result ? new File([session.result.bytes as Uint8Array<ArrayBuffer>], session.file.name, { type: 'application/epub+zip' }) : null),
    };
}

export type IndesignAssistant = ReturnType<typeof createIndesignAssistant>;

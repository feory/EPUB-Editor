// O servidor recusa mais de 60 mensagens ou 500 000 caracteres (server/routes/ai.js). A conversa guarda-se inteira; ao modelo, o
// mais antigo vai resumido em texto na primeira mensagem, com a última análise do EPUB completa (o mapa é preciso para converter).
import type { AgentMessage, Block } from '../work/ai/aiAgent';

const MAX_MESSAGES = 44; // sobram 14 para as ferramentas do pedido em curso
const MAX_CHARS = 300_000; // sobra para os resultados delas
const STEP = 20; // corta-se aos saltos: o início fica igual de pedido para pedido e aproveita a cache do modelo
const OLD_LINES = 200;
const LINE_CHARS = 300;

const blocks = (m: AgentMessage): Block[] => (typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content);

function summarize(old: AgentMessage[], lastAnalysis: unknown): string {
    const lines: { text: string; keep: boolean }[] = [];
    for (const m of old) for (const b of blocks(m)) {
        if (b.type === 'tool_result' && b.tool_use_id === lastAnalysis) lines.push({ text: `Resultado de analyze_indesign: ${String(b.content)}`, keep: true });
        if (b.type !== 'text' || !b.text) continue;
        const text = String(b.text);
        lines.push({ text: `${m.role === 'user' ? 'Utilizador' : 'Assistente'}: ${text.length > LINE_CHARS ? `${text.slice(0, LINE_CHARS)}…` : text}`, keep: text.startsWith('[Anexo:') });
    }
    return `[Início da conversa, resumido]\n${lines.filter((l, i) => l.keep || i >= lines.length - OLD_LINES).map((l) => l.text).join('\n')}\n[Fim do resumo]`;
}

/** As mensagens a enviar. A última tem de ser o pedido do utilizador, em texto. */
export function shorten(messages: AgentMessage[]): AgentMessage[] {
    // só se corta num pedido do utilizador: nunca entre uma ferramenta e o seu resultado
    const cuts = messages.flatMap((m, i) => (i > 0 && m.role === 'user' && typeof m.content === 'string' ? [i] : []));
    const failed = new Set(messages.flatMap(blocks).filter((b) => b.type === 'tool_result' && b.is_error).map((b) => b.tool_use_id));
    const lastAnalysis = messages.flatMap(blocks).filter((b) => b.type === 'tool_use' && b.name === 'analyze_indesign' && !failed.has(b.id)).at(-1)?.id;
    let cut = 0;
    let view = messages;
    while (cuts.length && (view.length > MAX_MESSAGES || JSON.stringify(view).length > MAX_CHARS)) {
        const from = view.length > MAX_MESSAGES ? cut + STEP : cut + 1;
        cut = cuts.find((i) => i >= from) ?? cuts[cuts.length - 1];
        view = [{ role: 'user', content: `${summarize(messages.slice(0, cut), lastAnalysis)}\n\n${String(messages[cut].content)}` }, ...messages.slice(cut + 1)];
        if (cut === cuts[cuts.length - 1]) break;
    }
    return view;
}

// A resposta do assistente em SSE (server/routes/ai.js `streamChat`): `text` por cada pedaço que o modelo escreve e, no fim,
// `done` (a resposta completa) ou `error`. Lê-se sobre o texto acumulado do pedido, que vai crescendo.
import type { ChatResponse } from './aiAgent';

export class AiStreamError extends Error { name = 'AiStreamError'; }

export interface StreamState { text: string; done: ChatResponse | null; error: string | null }

/** Todos os eventos completos do texto SSE acumulado até agora (um evento incompleto no fim fica de fora). */
export function parseSse(raw: string): StreamState {
    const state: StreamState = { text: '', done: null, error: null };
    for (const block of raw.split('\n\n')) {
        const event = /^event: (.+)$/m.exec(block)?.[1];
        const data = /^data: (.+)$/m.exec(block)?.[1];
        if (!event || !data) continue;
        let value: { text?: string; error?: string } & Partial<ChatResponse>;
        try { value = JSON.parse(data); } catch { continue; } // evento ainda a meio
        if (event === 'text') state.text += value.text ?? '';
        else if (event === 'done') state.done = value as ChatResponse;
        else if (event === 'error') state.error = value.error ?? 'Erro da IA';
    }
    return state;
}

/** A resposta final do stream, ou lança `AiStreamError` se o servidor acabou em erro ou a ligação caiu a meio. */
export function finishStream(raw: string): ChatResponse {
    const { done, error } = parseSse(raw);
    if (error) throw new AiStreamError(error);
    if (!done) throw new AiStreamError('A ligação à IA foi interrompida.');
    return done;
}

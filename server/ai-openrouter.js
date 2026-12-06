// Backend OpenRouter para a IA do editor (routes/ai.js). O cliente fala sempre o formato da Anthropic (blocos text /
// tool_use / tool_result); aqui traduz-se de e para o formato "chat completions" da OpenRouter, para o ciclo de
// ferramentas do cliente (pages/work/ai/aiAgent.ts) não saber qual é o fornecedor. Blocos sem equivalente (thinking,
// fallback) deixam-se cair. Erros levam `.status` (o mesmo contrato dos erros do SDK da Anthropic).
const URL = 'https://openrouter.ai/api/v1/chat/completions';
const TIMEOUT_MS = 170_000;
const RETRIES = 2; // tentativas EXTRA depois da primeira
const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);

const FINISH = { stop: 'end_turn', length: 'max_tokens', tool_calls: 'tool_use', content_filter: 'refusal' };

const textOf = (blocks) => blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n');

/** Mensagens da Anthropic → mensagens "chat completions" (system à cabeça). */
export function toOpenAiMessages(system, messages) {
  const out = [{ role: 'system', content: system }];
  for (const m of messages) {
    if (typeof m.content === 'string') { out.push({ role: m.role, content: m.content }); continue; }
    if (m.role === 'user' && m.content.some((b) => b.type === 'image')) {
      // texto + imagens (data URI) num só turno do utilizador; tool_result não vem junto de imagens
      out.push({ role: 'user', content: m.content.flatMap((b) => b.type === 'text' ? [{ type: 'text', text: b.text }]
        : b.type === 'image' ? [{ type: 'image_url', image_url: { url: `data:${b.source.media_type};base64,${b.source.data}` } }] : []) });
      continue;
    }
    if (m.role === 'assistant') {
      const calls = m.content.filter((b) => b.type === 'tool_use')
        .map((b) => ({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } }));
      const text = textOf(m.content);
      out.push({ role: 'assistant', content: text || null, ...(calls.length ? { tool_calls: calls } : {}) });
    } else {
      // cada tool_result é uma mensagem `tool`; o texto solto (se houver) segue como mensagem do utilizador
      for (const b of m.content) if (b.type === 'tool_result') out.push({ role: 'tool', tool_call_id: b.tool_use_id, content: typeof b.content === 'string' ? b.content : JSON.stringify(b.content) });
      const text = textOf(m.content);
      if (text) out.push({ role: 'user', content: text });
    }
  }
  return out;
}

/** Marca o prompt de sistema como cacheável: nos modelos que o suportam (Claude, Gemini) as ferramentas e o sistema, ~20 KB iguais em
 *  todas as chamadas do ciclo, só se pagam por inteiro à 1.ª; os outros fornecedores ignoram a marca (ou fazem cache sozinhos). */
const cacheSystem = (out) => [{ role: 'system', content: [{ type: 'text', text: out[0].content, cache_control: { type: 'ephemeral' } }] }, ...out.slice(1)];

const toOpenAiTools = (tools) => tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } }));

function parseArgs(raw) {
  try { return JSON.parse(raw || '{}'); } catch { return {}; } // JSON inválido → o preview acusa "rules tem de ser uma lista" e o modelo repete
}

/** Resposta "chat completions" → resposta no formato da Anthropic. */
export function fromOpenAiResponse(data) {
  const choice = data?.choices?.[0];
  const msg = choice?.message ?? {};
  const content = [];
  if (msg.content) content.push({ type: 'text', text: msg.content });
  for (const c of msg.tool_calls ?? []) content.push({ type: 'tool_use', id: c.id, name: c.function?.name, input: parseArgs(c.function?.arguments) });
  const hasTools = content.some((b) => b.type === 'tool_use');
  return {
    content,
    stop_reason: hasTools ? 'tool_use' : (FINISH[choice?.finish_reason] ?? 'end_turn'),
    usage: {
      input_tokens: data?.usage?.prompt_tokens ?? 0,
      output_tokens: data?.usage?.completion_tokens ?? 0,
      cache_read_input_tokens: data?.usage?.prompt_tokens_details?.cached_tokens ?? 0,
      // custo real em USD, que a OpenRouter devolve quando se pede `usage.include`
      ...(typeof data?.usage?.cost === 'number' ? { cost_usd: data.usage.cost } : {}),
    },
  };
}

/** Corpo SSE "chat completions" em stream → o mesmo objeto que a resposta sem stream (para `fromOpenAiResponse`); `onText` recebe cada pedaço de texto. */
export async function readStream(body, onText) {
  const msg = { content: '', tool_calls: [] };
  let finish = null;
  let usage;
  const handle = (line) => {
    if (!line.startsWith('data:')) return; // comentários (": OPENROUTER PROCESSING") e linhas vazias
    const raw = line.slice(5).trim();
    if (!raw || raw === '[DONE]') return;
    let chunk;
    try { chunk = JSON.parse(raw); } catch { return; }
    if (chunk.error) throw Object.assign(new Error(`OpenRouter stream: ${String(chunk.error.message ?? '').slice(0, 300)}`), { status: Number(chunk.error.code) || 502 });
    if (chunk.usage) usage = chunk.usage;
    const choice = chunk.choices?.[0];
    if (!choice) return;
    if (choice.finish_reason) finish = choice.finish_reason;
    const delta = choice.delta ?? {};
    if (delta.content) { msg.content += delta.content; onText(delta.content); }
    for (const c of delta.tool_calls ?? []) {
      const call = (msg.tool_calls[c.index ?? 0] ??= { id: '', function: { name: '', arguments: '' } });
      if (c.id) call.id = c.id;
      if (c.function?.name) call.function.name += c.function.name;
      if (c.function?.arguments) call.function.arguments += c.function.arguments;
    }
  };
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const part of body) {
    buffer += decoder.decode(part, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    lines.forEach(handle);
  }
  handle(buffer + decoder.decode());
  return { choices: [{ finish_reason: finish, message: { content: msg.content, tool_calls: msg.tool_calls.filter(Boolean) } }], usage };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Espera antes da tentativa `n` (0-based): o `Retry-After` do fornecedor (até 10 s) ou 0,5 s, 1 s… */
const backoff = (n, res) => {
  const header = Number(res?.headers.get('retry-after'));
  return header > 0 ? Math.min(header, 10) * 1000 : 500 * 2 ** n;
};

/**
 * `fetchImpl` e `sleepImpl` injetáveis (testes). `signal` cancela o pedido (o utilizador carregou em Parar). Repete (até RETRIES vezes) o que costuma ser passageiro: 429/5xx e falhas de
 * rede. NÃO repete o timeout (já esperou TIMEOUT_MS) nem erros do pedido (400, 401, 402…).
 */
export function openrouterBackend({ apiKey, model, provider, maxTokens, fetchImpl = fetch, sleepImpl = sleep }) {
  return {
    meta: { provider: 'openrouter', model },
    async create({ system, tools, messages, signal, onText }) {
      const init = () => ({
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, max_tokens: maxTokens, messages: cacheSystem(toOpenAiMessages(system, messages)), ...(provider && Object.keys(provider).length ? { provider } : {}), usage: { include: true }, ...(onText ? { stream: true } : {}), ...(tools.length ? { tools: toOpenAiTools(tools) } : {}) }),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) : AbortSignal.timeout(TIMEOUT_MS),
      });
      for (let n = 0; ; n++) {
        let res;
        if (signal?.aborted) throw signal.reason ?? Object.assign(new Error('cancelado'), { name: 'AbortError' });
        try { res = await fetchImpl(URL, init()); }
        catch (err) {
          if (n < RETRIES && err?.name !== 'TimeoutError' && err?.name !== 'AbortError') { await sleepImpl(backoff(n)); continue; }
          throw err;
        }
        if (res.ok) return fromOpenAiResponse(onText ? await readStream(res.body, onText) : await res.json());
        if (n < RETRIES && RETRY_STATUS.has(res.status)) { await sleepImpl(backoff(n, res)); continue; }
        throw Object.assign(new Error(`OpenRouter ${res.status}: ${(await res.text()).slice(0, 300)}`), { status: res.status });
      }
    },
  };
}

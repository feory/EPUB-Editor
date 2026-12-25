// Testa o COMPORTAMENTO do modelo do assistente: para cada pedido de server/ai-eval-cases.js, vê se a primeira volta pede a ferramenta
// certa (com o prompt e as ferramentas reais de server/routes/ai.js); para cada pedido de alteração (server/ai-eval-edits.js) corre o
// ciclo inteiro do editor e vê se a proposta final deixa o livro como se pediu, e com quantas chamadas e simulações recusadas. Chama o modelo a sério (custa uns cêntimos): não faz parte do `bun test`.
//   OPENROUTER_API_KEY=… AI_EVAL_MODEL=openai/… bun run ai:eval [--runs 3] [--only texto] [--edits]
// Não lê nem toca no ebooks.db (base em memória) nem na chave do Painel.
process.env.EPUB_DB = ':memory:';
process.env.JWT_SECRET ??= 'eval';
const { OPENROUTER_API_KEY: apiKey, AI_EVAL_MODEL: model } = process.env;
if (!apiKey || !model) { console.error('Faltam OPENROUTER_API_KEY e AI_EVAL_MODEL.'); process.exit(2); }

await import('../src/services/indesign/happy-dom.ts'); // DOMParser no bun
const { SYSTEM, TOOLS } = await import('../server/routes/ai.js');
const { openrouterBackend } = await import('../server/ai-openrouter.js');
const { CASES } = await import('../server/ai-eval-cases.js');
const { EDIT_CASES } = await import('../server/ai-eval-edits.js');
const { evalWorkspace, outcome } = await import('./ai-eval-book.js');
const { runAgent } = await import('../src/pages/work/ai/aiAgent.ts');
const { surveyBook } = await import('../src/utils/book-survey.ts');

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const runs = Number(arg('runs') ?? 1);
const only = arg('only')?.toLowerCase();
const wanted = (c) => !only || c.ask.toLowerCase().includes(only);
const book = evalWorkspace();
const SURVEY = `[Resumo do livro agora (o mesmo que survey_book devolve):\n${JSON.stringify(surveyBook(book.parts(), book.css()))}]\n`;
const backend = openrouterBackend({ apiKey, model, maxTokens: 4000 });
const usage = { input: 0, output: 0, cost: 0 };
const send = async (messages) => {
  const res = await backend.create({ system: SYSTEM, tools: TOOLS, messages }).catch((e) => { console.error(`Falhou o pedido ao modelo: ${e.message}`); process.exit(2); });
  usage.input += res.usage?.input_tokens ?? 0; usage.output += res.usage?.output_tokens ?? 0; usage.cost += res.usage?.cost_usd ?? 0;
  return res;
};
/** `work` sobre cada caso, 6 de cada vez; as linhas saem pela ordem dos casos. */
const each = async (cases, work) => {
  const out = [];
  let next = 0;
  await Promise.all(Array.from({ length: 6 }, async () => { while (next < cases.length) { const i = next++; out[i] = await work(cases[i]); } }));
  if (out.length) console.log(out.join('\n'));
};
const times = (fn) => Promise.all(Array.from({ length: runs }, fn));

let failed = 0;
await each(process.argv.includes('--edits') ? [] : CASES.filter(wanted), async ({ ask, tools }) => {
  const got = await times(async () => {
    const res = await send([{ role: 'user', content: SURVEY + ask }]);
    return res.content.filter((b) => b.type === 'tool_use').map((b) => b.name).join('+') || '(texto)';
  });
  const want = tools.length ? tools : ['(texto)'];
  const ok = got.filter((g) => want.some((w) => g.split('+').includes(w) || (w === '(texto)' && g === w))).length;
  if (ok < runs) failed++;
  return `${ok === runs ? '✔' : '✘'} ${ask}\n    esperado: ${want.join(' ou ')} · obtido: ${got.join(', ')}`;
});

const total = { ok: 0, calls: 0, refused: 0 };
const edits = EDIT_CASES.filter(wanted);
await each(edits, async ({ ask, check }) => {
  const got = await times(async () => {
    const { messages, proposal, text } = await runAgent({ messages: [{ role: 'user', content: SURVEY + ask }], send, workspace: evalWorkspace() });
    const blocks = messages.flatMap((m) => (Array.isArray(m.content) ? m.content : []));
    const errors = blocks.filter((b) => b.type === 'tool_result').flatMap((b) => { if (b.is_error) return [[b.content]]; try { return [JSON.parse(b.content).errors ?? []]; } catch { return [[]]; } }).filter((e) => e.length);
    return { ok: outcome(proposal, check), calls: messages.filter((m) => m.role === 'assistant').length, errors, last: blocks.findLast((b) => b.type === 'tool_use')?.input, text };
  });
  const ok = got.filter((g) => g.ok).length;
  total.ok += ok;
  for (const g of got) { total.calls += g.calls; total.refused += g.errors.length; }
  if (ok < runs) failed++;
  const lines = [`${ok === runs ? '✔' : '✘'} ${ok}/${runs} ${ask}`];
  for (const g of got) {
    for (const e of g.errors) lines.push(`    recusado: ${e.join('; ').slice(0, 200)}`);
    if (!g.ok) lines.push(`    errado: ${JSON.stringify(g.last)?.slice(0, 400)} · ${g.text.slice(0, 160)}`);
  }
  return lines.join('\n');
});
if (edits.length) console.log(`\nAlterações: ${total.ok}/${edits.length * runs} certas · ${(total.calls / edits.length / runs).toFixed(2)} chamadas por pedido · ${total.refused} simulações recusadas`);
console.log(`Consumo: ${usage.input} + ${usage.output} tokens, $${usage.cost.toFixed(4)}`);
console.log(failed ? `\n${failed} pedido(s) falharam.` : '\nTudo certo.');
process.exit(failed ? 1 : 0);

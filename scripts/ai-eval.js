// Testa o COMPORTAMENTO do modelo do assistente: para cada pedido de server/ai-eval-cases.js, vê se a primeira volta pede a ferramenta
// certa (com o prompt e as ferramentas reais de server/routes/ai.js). Chama o modelo a sério (custa uns cêntimos): não faz parte do `bun test`.
//   OPENROUTER_API_KEY=… AI_EVAL_MODEL=openai/… bun run ai:eval [--runs 3] [--only texto]
// Não lê nem toca no ebooks.db (base em memória) nem na chave do Painel.
process.env.EPUB_DB = ':memory:';
process.env.JWT_SECRET ??= 'eval';
const { OPENROUTER_API_KEY: apiKey, AI_EVAL_MODEL: model } = process.env;
if (!apiKey || !model) { console.error('Faltam OPENROUTER_API_KEY e AI_EVAL_MODEL.'); process.exit(2); }

const { SYSTEM, TOOLS } = await import('../server/routes/ai.js');
const { openrouterBackend } = await import('../server/ai-openrouter.js');
const { CASES } = await import('../server/ai-eval-cases.js');

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const runs = Number(arg('runs') ?? 1);
const only = arg('only')?.toLowerCase();
// O pedido real leva o resumo do livro no início; aqui, um mínimo (o modelo só precisa de saber que o recebeu).
const SURVEY = '[Resumo do livro agora (o mesmo que survey_book devolve):\n{"title":"Livro de teste","chapters":[{"index":1,"title":"Um","level":1}],"blocks":{"p":120,"h1":1}}]\n';
const backend = openrouterBackend({ apiKey, model, maxTokens: 2000 });

let failed = 0;
for (const { ask, tools } of CASES.filter((c) => !only || c.ask.toLowerCase().includes(only))) {
  const got = [];
  for (let i = 0; i < runs; i++) {
    const res = await backend.create({ system: SYSTEM, tools: TOOLS, messages: [{ role: 'user', content: SURVEY + ask }] }).catch((e) => { console.error(`Falhou o pedido ao modelo: ${e.message}`); process.exit(2); });
    const first = res.content.filter((b) => b.type === 'tool_use').map((b) => b.name);
    got.push(first.length ? first.join('+') : '(texto)');
  }
  const want = tools.length ? tools : ['(texto)'];
  const ok = got.filter((g) => want.some((w) => g.split('+').includes(w) || (w === '(texto)' && g === w))).length;
  if (ok < runs) failed++;
  console.log(`${ok === runs ? '✔' : '✘'} ${ask}\n    esperado: ${want.join(' ou ')} · obtido: ${got.join(', ')}`);
}
console.log(failed ? `\n${failed} pedido(s) falharam.` : '\nTudo certo.');
process.exit(failed ? 1 : 0);

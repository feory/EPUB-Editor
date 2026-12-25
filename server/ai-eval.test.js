import { test, expect } from 'bun:test';
import '../src/services/indesign/happy-dom'; // DOMParser no bun (regras e resumo do livro)
process.env.JWT_SECRET ??= 'test-secret';
const { TOOLS } = await import('./routes/ai.js');
const { CASES } = await import('./ai-eval-cases.js');
const { EDIT_CASES, BOOK, BOOK_CSS } = await import('./ai-eval-edits.js');
const { evalWorkspace, outcome } = await import('../scripts/ai-eval-book.js');
const { previewRulesTool } = await import('../src/pages/work/ai/tools/previewRules.ts');

test('os pedidos de avaliação do modelo (scripts/ai-eval.js) só esperam ferramentas que existem', () => {
  const names = new Set(TOOLS.map((t) => t.name));
  for (const c of CASES) for (const t of c.tools) expect(names.has(t)).toBe(true);
  const asks = [...CASES, ...EDIT_CASES].map((c) => c.ask);
  expect(new Set(asks).size).toBe(asks.length);
});

test('cada pedido de alteração tem solução: a resposta certa passa, o livro por mexer não', async () => {
  const doc = new DOMParser().parseFromString(BOOK, 'text/html');
  for (const { ask, good, check } of EDIT_CASES) {
    let proposal = null;
    const { content } = await previewRulesTool.run(good, { workspace: evalWorkspace(), scope: null, propose: (p) => { proposal = p; } });
    expect({ ask, errors: JSON.parse(content).errors, ok: outcome(proposal, check) }).toEqual({ ask, errors: [], ok: true });
    expect({ ask, untouched: check(doc, BOOK_CSS) }).toEqual({ ask, untouched: false });
  }
});

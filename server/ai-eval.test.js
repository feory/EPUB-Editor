import { test, expect } from 'bun:test';
process.env.JWT_SECRET ??= 'test-secret';
const { TOOLS } = await import('./routes/ai.js');
const { CASES } = await import('./ai-eval-cases.js');

test('os pedidos de avaliação do modelo (scripts/ai-eval.js) só esperam ferramentas que existem', () => {
  const names = new Set(TOOLS.map((t) => t.name));
  for (const c of CASES) for (const t of c.tools) expect(names.has(t)).toBe(true);
  expect(new Set(CASES.map((c) => c.ask)).size).toBe(CASES.length);
});

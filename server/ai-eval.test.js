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

/** O que há em `value` que o formato não prevê (só o que os nossos schemas usam). */
function mismatches(value, schema, at = '$') {
  if (schema.anyOf) return schema.anyOf.some((s) => !mismatches(value, s, at).length) ? [] : [at];
  if (schema.type === 'array') return Array.isArray(value) ? value.flatMap((v, i) => mismatches(v, schema.items, `${at}[${i}]`)) : [at];
  if (schema.type === 'object') return [...(schema.required ?? []).filter((k) => !(k in value)).map((k) => `falta ${at}.${k}`),
    ...Object.entries(value).flatMap(([k, v]) => { const s = schema.properties?.[k] ?? schema.additionalProperties; return s ? mismatches(v, s, `${at}.${k}`) : [`a mais ${at}.${k}`]; })];
  return (schema.type === 'integer' ? Number.isInteger(value) : typeof value === schema.type) && (!schema.enum || schema.enum.includes(value)) ? [] : [at];
}

test('as respostas certas cabem no formato que o modelo recebe para o preview_rules', () => {
  const schema = TOOLS.find((t) => t.name === 'preview_rules').input_schema;
  for (const { ask, good } of EDIT_CASES) expect({ ask, wrong: mismatches(good, schema) }).toEqual({ ask, wrong: [] });
  expect(mismatches({ rules: [{ select: { tags: ['p'] }, action: { type: 'bold' } }] }, schema)).toEqual(['falta $.rules[0].select.tag', 'a mais $.rules[0].select.tags', '$.rules[0].action.type']);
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

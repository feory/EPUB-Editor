// A regra "o que é dúvida numa importação InDesign" vive em shared/indesign-rules.js e tem de chegar inteira à modal, ao Bruno e ao skill.
import { test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';

process.env.JWT_SECRET ??= 'test-secret'; // config.js exige-o ao ser importado
const { INDESIGN_SYSTEM } = await import('./routes/ai.js');
const { MAP_CHECKLIST, MANY_CHAPTERS } = await import('../shared/indesign-rules.js');

test('o prompt do Bruno leva a checklist e o limiar partilhados', () => {
  for (const line of MAP_CHECKLIST) expect(INDESIGN_SYSTEM).toContain(line);
  expect(INDESIGN_SYSTEM).toContain(`h1/h2 em ${MANY_CHAPTERS} ou mais parágrafos,`);
});

test('o SKILL.md leva a mesma checklist entre marcadores (copiar as linhas de MAP_CHECKLIST, com "- ")', () => {
  const skill = readFileSync(new URL('../.claude/skills/epub-indesign/SKILL.md', import.meta.url), 'utf8');
  const block = skill.match(/<!-- regras:início -->\n([\s\S]*?)\n<!-- regras:fim -->/)?.[1];
  expect(block).toBe(MAP_CHECKLIST.map((line) => `- ${line}`).join('\n'));
});

test('a modal usa o limiar partilhado, sem o seu próprio número', () => {
  const modal = readFileSync(new URL('../src/pages/IndesignImportModal.tsx', import.meta.url), 'utf8');
  expect(modal).toContain("import { MANY_CHAPTERS } from '../../shared/indesign-rules.js'");
  expect(modal).not.toMatch(/const MANY_CHAPTERS\s*=/);
});

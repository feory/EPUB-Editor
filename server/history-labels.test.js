import { test, expect, afterAll } from 'bun:test';
import { mkdirSync, writeFileSync, rmSync, utimesSync, existsSync, readdirSync } from 'fs';
import { join } from 'path';

process.env.JWT_SECRET ??= 'test-secret';
const { DATA_DIR } = await import('./config.js');
const { readLabels, setLabel } = await import('./history-labels.js');
const { purgeOldExceptNewest, runHistoryCleanup } = await import('./scheduled-cleanup.js');
const { addChange, listChanges } = await import('./ai-changes.js');

const isbn = `test-labels-${process.pid}`;
const dir = join(DATA_DIR, isbn, 'history');
mkdirSync(dir, { recursive: true });
afterAll(() => rmSync(join(DATA_DIR, isbn), { recursive: true, force: true }));

test('setLabel: guarda, apara, limita e remove com texto vazio', () => {
  expect(setLabel(isbn, 'content_a.html.gz', '  Antes da revisão  ')).toBe('Antes da revisão');
  expect(readLabels(isbn)).toEqual({ 'content_a.html.gz': 'Antes da revisão' });
  expect(setLabel(isbn, 'content_b.html.gz', 'x'.repeat(200)).length).toBe(80);
  expect(setLabel(isbn, 'content_a.html.gz', '')).toBe('');
  expect(Object.keys(readLabels(isbn))).toEqual(['content_b.html.gz']);
});

test('limpeza: apaga versões velhas, mas poupa a mais recente e as marcadas', async () => {
  const old = Date.now() / 1000 - 30 * 24 * 3600;
  for (const f of ['content_1.html.gz', 'content_2.html.gz', 'content_3.html.gz']) {
    writeFileSync(join(dir, f), 'x');
    utimesSync(join(dir, f), old, old);
  }
  writeFileSync(join(dir, 'content_4.html.gz'), 'x'); // a mais recente
  const r = await purgeOldExceptNewest(dir, f => f.startsWith('content_'), Date.now() - 7 * 24 * 3600 * 1000, new Set(['content_2.html.gz']));
  expect(r.count).toBe(2);
  expect(existsSync(join(dir, 'content_2.html.gz'))).toBe(true);
  expect(existsSync(join(dir, 'content_4.html.gz'))).toBe(true);
  expect(existsSync(join(dir, 'content_1.html.gz'))).toBe(false);
});

test('limpeza: a mais recente decide-se pelo nome, e um .tmp nunca conta', async () => {
  const d = join(dir, 'nomes');
  mkdirSync(d, { recursive: true });
  const at = (f, days) => { writeFileSync(join(d, f), 'x'); const t = Date.now() / 1000 - days * 24 * 3600; utimesSync(join(d, f), t, t); };
  at('content_2026-01.html', 10); // data do ficheiro mais nova (rename de ISBN), versão mais antiga
  at('content_2026-02.html', 11);
  at('content_2026-03.html.tmp', 9); // gravação interrompida
  await purgeOldExceptNewest(d, f => f.startsWith('content_'), Date.now() - 7 * 24 * 3600 * 1000);
  expect(readdirSync(d)).toEqual(['content_2026-02.html']);
});

test('limpeza: as versões velhas da IA saem (texto e estilos) e o registo deixa de as oferecer; as recentes e as do utilizador ficam', async () => {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const old = Date.now() / 1000 - 30 * 24 * 3600;
  const make = (f, label) => { writeFileSync(join(dir, f), 'x'); utimesSync(join(dir, f), old, old); if (label) setLabel(isbn, f, label); };
  make('content_ia.html.gz', 'Antes de IA: aspas');
  make('style_ia.css', 'Antes de IA: aspas');
  make('content_marca.html.gz', 'Antes da revisão');
  make('content_recente.html.gz', 'Antes de IA: hoje'); // ficheiro antigo, alteração de hoje
  make('style_zz.css', 'Antes de IA: último'); // o mais recente de cada tipo fica sempre
  utimesSync(join(dir, 'style_zz.css'), old + 60, old + 60);
  writeFileSync(join(dir, 'content_novo.html.gz'), 'x');
  expect(setLabel(isbn, 'content_marca.html.gz', 'Antes de IA: outra')).toBe('Antes da revisão'); // a IA não rouba a marca
  addChange(isbn, { by: 'a', request: 'recente', lines: [], htmlFile: 'content_recente.html.gz' });
  const file = join(DATA_DIR, isbn, 'ai-changes.json');
  const entries = JSON.parse(await Bun.file(file).text());
  entries.unshift({ id: 'velha', at: new Date(old * 1000).toISOString(), by: 'a', request: 'aspas', lines: [], htmlFile: 'content_ia.html.gz', cssFile: 'style_ia.css' });
  writeFileSync(file, JSON.stringify(entries));

  await runHistoryCleanup(7);

  expect(['content_ia.html.gz', 'style_ia.css'].filter((f) => existsSync(join(dir, f)))).toEqual([]);
  for (const f of ['content_marca.html.gz', 'content_recente.html.gz', 'style_zz.css', 'content_novo.html.gz']) expect(existsSync(join(dir, f))).toBe(true);
  expect(Object.keys(readLabels(isbn))).not.toContain('content_ia.html.gz');
  const [recent, stale] = listChanges(isbn);
  expect(recent.htmlFile).toBe('content_recente.html.gz');
  expect(stale.htmlFile ?? stale.cssFile).toBeUndefined();
});

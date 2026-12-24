// Limpeza do histórico: as versões do EPUB (`ebook_<data>.epub`) saem todas; o `<isbn>.epub` fica sempre.
import { test, expect } from 'bun:test';
import { mkdirSync, readdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { DATA_DIR } from './config.js';
import { uid } from './test-helpers.js';
import { getEpubHistory } from './routes/epub.js';
import { runHistoryCleanup } from './scheduled-cleanup.js';

const book = (current) => {
  const isbn = uid('isbn');
  const dir = join(DATA_DIR, isbn, 'Epub');
  mkdirSync(dir, { recursive: true });
  for (const f of ['ebook_2026-01-01.epub', 'ebook_2026-01-02.epub', ...(current ? [`${isbn}.epub`] : [])]) writeFileSync(join(dir, f), 'x');
  return { isbn, dir };
};

test('saem todas as versões, mesmo as de hoje; sem o <isbn>.epub fica a mais recente', async () => {
  const [normal, orphan] = [book(true), book(false)];
  await runHistoryCleanup(7);
  expect(readdirSync(normal.dir)).toEqual([`${normal.isbn}.epub`]);
  expect(readdirSync(orphan.dir)).toEqual(['ebook_2026-01-02.epub']);
});

test('Histórico: mostra as versões; depois da limpeza mostra o <isbn>.epub', async () => {
  const { isbn } = book(true);
  const list = async () => (await (await getEpubHistory(isbn)).json()).epubs;
  expect((await list()).map((e) => e.filename)).toEqual(['ebook_2026-01-02.epub', 'ebook_2026-01-01.epub']);
  await runHistoryCleanup(7);
  expect(await list()).toEqual([{ filename: `${isbn}.epub`, timestamp: expect.stringMatching(/^\d{4}-\d\d-\d\dT/), size: 1 }]);
});

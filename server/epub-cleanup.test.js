// Limpeza do histórico: as versões do EPUB (`ebook_<data>.epub`) fora do prazo saem todas; o `<isbn>.epub` fica sempre.
import { test, expect } from 'bun:test';
import { mkdirSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'fs';
import { join } from 'path';
import { DATA_DIR } from './config.js';
import { uid } from './test-helpers.js';
import { getEpubHistory } from './routes/epub.js';
import { runHistoryCleanup } from './scheduled-cleanup.js';

const DAY = 24 * 3600;
const book = (current, days = 8) => {
  const isbn = uid('isbn');
  const dir = join(DATA_DIR, isbn, 'Epub');
  mkdirSync(dir, { recursive: true });
  for (const f of ['ebook_2026-01-01.epub', 'ebook_2026-01-02.epub', ...(current ? [`${isbn}.epub`] : [])]) {
    writeFileSync(join(dir, f), 'x');
    const at = Date.now() / 1000 - days * DAY;
    utimesSync(join(dir, f), at, at);
  }
  return { isbn, dir };
};

test('com mais de 7 dias saem todas, com menos ficam; sem o <isbn>.epub fica a mais recente', async () => {
  const [normal, recent, orphan] = [book(true), book(true, 6), book(false)];
  await runHistoryCleanup(7);
  expect(readdirSync(normal.dir)).toEqual([`${normal.isbn}.epub`]);
  expect(readdirSync(recent.dir).sort()).toEqual([`${recent.isbn}.epub`, 'ebook_2026-01-01.epub', 'ebook_2026-01-02.epub'].sort());
  expect(readdirSync(orphan.dir)).toEqual(['ebook_2026-01-02.epub']);
});

test('Histórico: mostra as versões; depois da limpeza mostra o <isbn>.epub', async () => {
  const { isbn } = book(true);
  const list = async () => (await (await getEpubHistory(isbn)).json()).epubs;
  expect((await list()).map((e) => e.filename)).toEqual(['ebook_2026-01-02.epub', 'ebook_2026-01-01.epub']);
  await runHistoryCleanup(7);
  expect(await list()).toEqual([{ filename: `${isbn}.epub`, timestamp: expect.stringMatching(/^\d{4}-\d\d-\d\dT/), size: 1 }]);
});

test('um livro que dá erro não impede a limpeza dos outros, e conta como falhado', async () => {
  const books = [book(true), book(true), book(true)];
  const bad = join(DATA_DIR, books[1].isbn, 'history');
  mkdirSync(bad);
  mkdirSync(join(bad, 'content_2026-01-01.html')); // uma pasta não se apaga com unlink
  writeFileSync(join(bad, 'content_2026-01-02.html'), 'x');
  const at = Date.now() / 1000 - 8 * DAY;
  utimesSync(join(bad, 'content_2026-01-01.html'), at, at);

  const { failed } = await runHistoryCleanup(7);

  expect(failed).toEqual([books[1].isbn]);
  for (const i of [0, 2]) expect(readdirSync(books[i].dir)).toEqual([`${books[i].isbn}.epub`]);
  rmSync(join(DATA_DIR, books[1].isbn), { recursive: true });
});

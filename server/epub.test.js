// Um livro tem um só EPUB em disco (`<isbn>.epub`); as cópias `ebook_<data>.epub` de antes saem com a limpeza do histórico.
import { test, expect } from 'bun:test';
import { mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'fs';
import { join } from 'path';
import { DATA_DIR } from './config.js';
import { uid } from './test-helpers.js';
import { saveEpub, getEpubHistory } from './routes/epub.js';
import { runHistoryCleanup } from './scheduled-cleanup.js';

const upload = (text) => {
  const fd = new FormData();
  fd.append('epub', new Blob([text]), 'ebook.epub');
  return new Request('http://x', { method: 'POST', body: fd });
};
const folder = (isbn) => join(DATA_DIR, isbn, 'Epub');

test('exportar duas vezes deixa um ficheiro, o último, e é esse que o Histórico mostra', async () => {
  const isbn = uid('isbn');
  mkdirSync(join(DATA_DIR, isbn), { recursive: true });
  await saveEpub(upload('primeiro'), isbn);
  await saveEpub(upload('segundo!'), isbn);
  expect(readdirSync(folder(isbn))).toEqual([`${isbn}.epub`]);
  expect(readFileSync(join(folder(isbn), `${isbn}.epub`), 'utf8')).toBe('segundo!');
  const { epubs } = await (await getEpubHistory(isbn)).json();
  expect(epubs).toEqual([{ filename: `${isbn}.epub`, timestamp: expect.stringMatching(/^\d{4}-\d\d-\d\dT/), size: 8 }]);
});

test('limpeza: as cópias antigas saem todas; sem o ficheiro atual fica a mais recente', async () => {
  const [withCurrent, without] = [uid('isbn'), uid('isbn')];
  const old = Date.now() / 1000 - 30 * 24 * 3600;
  for (const isbn of [withCurrent, without]) {
    mkdirSync(folder(isbn), { recursive: true });
    const files = ['ebook_2026-01-01.epub', 'ebook_2026-01-02.epub', ...(isbn === withCurrent ? [`${isbn}.epub`] : [])];
    for (const f of files) { writeFileSync(join(folder(isbn), f), 'x'); utimesSync(join(folder(isbn), f), old, old); }
  }
  await runHistoryCleanup(7);
  expect(readdirSync(folder(withCurrent))).toEqual([`${withCurrent}.epub`]);
  expect(readdirSync(folder(without))).toEqual(['ebook_2026-01-02.epub']);
});

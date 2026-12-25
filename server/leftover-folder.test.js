// Uma pasta em data/ sem registo na BD (o apagar definitivo falhou a remover ficheiros) não pode passar para um livro novo com o mesmo ISBN.
import { test, expect } from 'bun:test';
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { stmt } from './database.js';
import { DATA_DIR } from './config.js';
import { makeUser, makeEbook, uid, post, put } from './test-helpers.js';
import { createEbook, updateMetadata } from './routes/ebooks.js';

const leftover = (isbn) => {
  mkdirSync(join(DATA_DIR, isbn, 'history'), { recursive: true });
  writeFileSync(join(DATA_DIR, isbn, 'history', 'content_2026-01-01.html'), 'UNCOMPRESSED:<p>antigo</p>');
};

test('criar um livro sobre uma pasta que sobrou é recusado, com explicação', async () => {
  const user = makeUser(), isbn = uid('isbn');
  leftover(isbn);
  const res = await createEbook(post({ ebook_isbn: isbn, title: 'T', author: 'A' }), user);
  expect(res.status).toBe(409);
  expect((await res.json()).error).toContain('ficheiros de um livro apagado');
  expect(stmt.getEbook.get(isbn)).toBeNull();
});

test('uma pasta vazia não impede: não há nada antigo para mostrar', async () => {
  const user = makeUser(), isbn = uid('isbn');
  mkdirSync(join(DATA_DIR, isbn), { recursive: true });
  expect((await createEbook(post({ ebook_isbn: isbn, title: 'T', author: 'A' }), user)).status).toBe(200);
});

test('mudar o ISBN para o de uma pasta que sobrou é recusado, também num livro ainda sem pasta', async () => {
  const user = makeUser(), taken = uid('isbn');
  leftover(taken);
  for (const withFolder of [true, false]) {
    const isbn = makeEbook(user);
    if (withFolder) mkdirSync(join(DATA_DIR, isbn), { recursive: true });
    const res = await updateMetadata(put({ title: 'T', author: 'A', ebook_isbn: taken }), isbn);
    expect(res.status).toBe(409);
    expect(existsSync(join(DATA_DIR, isbn))).toBe(withFolder);
    expect(stmt.getEbook.get(isbn)).toBeTruthy();
  }
});

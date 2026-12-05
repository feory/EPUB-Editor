// Mudar o ISBN de um livro (PUT /metadata com ebook_isbn novo): tudo o que é do livro segue para o ISBN novo — pasta, histórico
// (URLs das imagens reescritos), EPUB atual, partilhas, comentários, notificações, gramática — e nada fica no antigo.
import { test, expect } from 'bun:test';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { db, stmt } from './database.js';
import { DATA_DIR } from './config.js';
import { makeUser, makeEbook, uid, put } from './test-helpers.js';
import { updateMetadata } from './routes/ebooks.js';

const count = (sql, isbn) => db.query(sql).get(isbn).n;

test('mudar o ISBN leva a pasta, o histórico, o EPUB atual e as linhas da BD para o ISBN novo', async () => {
  const owner = makeUser(), friend = makeUser();
  const oldIsbn = makeEbook(owner), newIsbn = uid('isbn');
  const dir = join(DATA_DIR, oldIsbn);
  mkdirSync(join(dir, 'history'), { recursive: true });
  mkdirSync(join(dir, 'Epub'), { recursive: true });
  writeFileSync(join(dir, 'history', 'content_2026-01-01.html'), `UNCOMPRESSED:<img src="/api/ebooks/${oldIsbn}/images/a.jpg">`);
  writeFileSync(join(dir, 'Epub', `${oldIsbn}.epub`), 'epub');
  stmt.shareEbook.run(oldIsbn, friend.id);
  stmt.insertComment.run(oldIsbn, 'a1', null, owner.id, 'nota');
  db.run('INSERT INTO notifications (user_id, ebook_isbn, type, actor_id) VALUES (?, ?, ?, ?)', [friend.id, oldIsbn, 'share', owner.id]);
  db.run("INSERT INTO grammar_sessions (isbn, matches) VALUES (?, '[]')", [oldIsbn]);

  const res = await updateMetadata(put({ title: 'Novo', author: 'A', ebook_isbn: newIsbn }), oldIsbn);
  expect(res.status).toBe(200);

  const newDir = join(DATA_DIR, newIsbn);
  expect(existsSync(dir)).toBe(false);
  expect(readFileSync(join(newDir, 'history', 'content_2026-01-01.html'), 'utf8')).toBe(`UNCOMPRESSED:<img src="/api/ebooks/${newIsbn}/images/a.jpg">`);
  expect(existsSync(join(newDir, 'Epub', `${newIsbn}.epub`))).toBe(true);
  expect(stmt.getEbook.get(oldIsbn)).toBeNull();
  expect(stmt.getEbook.get(newIsbn).title).toBe('Novo');
  for (const [table, col] of [['ebook_shares', 'ebook_isbn'], ['comments', 'ebook_isbn'], ['notifications', 'ebook_isbn'], ['grammar_sessions', 'isbn']]) {
    expect(count(`SELECT COUNT(*) AS n FROM ${table} WHERE ${col} = ?`, oldIsbn)).toBe(0);
    expect(count(`SELECT COUNT(*) AS n FROM ${table} WHERE ${col} = ?`, newIsbn)).toBe(1);
  }
});

test('um ISBN que já existe é recusado (409) sem mexer na pasta', async () => {
  const owner = makeUser();
  const a = makeEbook(owner), b = makeEbook(owner);
  mkdirSync(join(DATA_DIR, a), { recursive: true });
  const res = await updateMetadata(put({ title: 'T', author: 'A', ebook_isbn: b }), a);
  expect(res.status).toBe(409);
  expect(existsSync(join(DATA_DIR, a))).toBe(true);
});

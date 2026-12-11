import { test, expect } from 'bun:test';
import { existsSync, mkdirSync } from 'fs';
import { join } from 'path';

process.env.JWT_SECRET ??= 'test-secret';
const { db, stmt, purgeOldTrash } = await import('./database.js');
const { DATA_DIR } = await import('./config.js');
const { makeUser, makeEbook } = await import('./test-helpers.js');

test('purgeOldTrash: apaga só o que está na reciclagem há mais que o prazo, com registos e pasta', () => {
  const owner = makeUser();
  const [old, recent, active] = [makeEbook(owner), makeEbook(owner), makeEbook(owner)];
  for (const isbn of [old, recent, active]) {
    mkdirSync(join(DATA_DIR, isbn), { recursive: true });
    stmt.shareEbook.run(isbn, makeUser().id);
  }
  db.run("UPDATE ebooks SET deleted_at = datetime('now', '-4000 days') WHERE ebook_isbn = ?", [old]);
  stmt.softDeleteEbook.run(recent);

  purgeOldTrash(3000); // prazo enorme: a BD é partilhada com os outros testes

  expect(stmt.getEbook.get(old)).toBeNull();
  expect(stmt.listSharesForEbook.all(old)).toHaveLength(0);
  expect(existsSync(join(DATA_DIR, old))).toBe(false);
  for (const isbn of [recent, active]) {
    expect(stmt.getEbook.get(isbn)).toBeTruthy();
    expect(stmt.listSharesForEbook.all(isbn)).toHaveLength(1);
    expect(existsSync(join(DATA_DIR, isbn))).toBe(true);
  }
});

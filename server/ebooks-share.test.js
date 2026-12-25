import { test, expect } from 'bun:test';
import { mkdirSync, rmSync } from 'fs';
import { join } from 'path';
import { db, stmt } from './database.js';
import { DATA_DIR } from './config.js';
import { deleteEbook, getEbook, unshareEbook, listEbooks } from './routes/ebooks.js';
import { makeUser, makeEbook, uid } from './test-helpers.js';

// SQL real, base em memória (test-setup.js).
const owner = makeUser({ first: 'Rita', last: 'Dias' });
const guest = makeUser();
const stranger = makeUser();
const admin = makeUser({ role: 'admin' });
const isbn = makeEbook(owner);
stmt.shareEbook.run(isbn, guest.id);
const req = new Request('http://x');
const trashed = () => !!stmt.getEbook.get(isbn).deleted_at;

test('quem recebeu a partilha não apaga o ebook (403), o dono e o admin sim', () => {
  expect(deleteEbook(req, isbn, guest).status).toBe(403);
  expect(deleteEbook(req, isbn, stranger).status).toBe(403);
  expect(trashed()).toBe(false);
  expect(deleteEbook(req, isbn, owner).status).toBe(200);
  expect(trashed()).toBe(true);
  stmt.restoreEbook.run(isbn);
  expect(deleteEbook(req, isbn, admin).status).toBe(200);
  stmt.restoreEbook.run(isbn);
});

test('quem recebeu a partilha remove só a sua; a dos outros não', () => {
  const other = makeUser();
  stmt.shareEbook.run(isbn, other.id);
  expect(unshareEbook(isbn, String(other.id), guest).status).toBe(403);
  expect(stmt.hasShareAccess.get(isbn, other.id)).toBeTruthy();
  expect(unshareEbook(isbn, String(guest.id), guest).status).toBe(200);
  expect(stmt.hasShareAccess.get(isbn, guest.id)).toBeFalsy();
  expect(unshareEbook(isbn, String(other.id), owner).status).toBe(200);
  expect(stmt.hasShareAccess.get(isbn, other.id)).toBeFalsy();
  stmt.shareEbook.run(isbn, guest.id);
});

test('a lista traz o acesso e o dono por ebook (SQL real)', async () => {
  const mine = (await listEbooks(req, owner).json()).data.find(e => e.ebook_isbn === isbn);
  expect(mine.access).toEqual({ relation: 'owner', delete: true, manageShares: true, leave: false });
  const theirs = (await listEbooks(req, guest).json()).data.find(e => e.ebook_isbn === isbn);
  expect(theirs.access).toEqual({ relation: 'shared', delete: false, manageShares: false, leave: true });
  expect(theirs.owner_name).toBe('Rita Dias');
  expect((await listEbooks(req, stranger).json()).data.some(e => e.ebook_isbn === isbn)).toBe(false);
});

test('needs_import: só livros da plataforma antiga ainda sem conteúdo no editor', async () => {
  const user = makeUser();
  const [legacy, normal] = [makeEbook(user), makeEbook(user)];
  db.run("UPDATE ebooks SET legacy_loaded_at = '2026-12-25' WHERE ebook_isbn = ?", [legacy]);
  const needs = async () => Object.fromEntries((await listEbooks(req, user).json()).data.map(e => [e.ebook_isbn, e.needs_import]));
  expect(await needs()).toEqual({ [legacy]: true, [normal]: false });
  mkdirSync(join(DATA_DIR, legacy, 'history'), { recursive: true });
  expect((await needs())[legacy]).toBe(false);
  rmSync(join(DATA_DIR, legacy), { recursive: true });
});

test('lista: vem sem a sinopse (pesa mais do que tudo o resto junto); o livro aberto tem-na', async () => {
  const user = makeUser(), admin = makeUser({ role: 'admin' }), isbn = uid('isbn');
  stmt.insertEbook.run(isbn, null, 'T', 'A', 'in_progress', user.id, 'Sinopse longa', 'Editora', 'pt', '2026-01-01');
  const req = new Request('http://x');
  for (const who of [user, admin]) {
    const row = (await listEbooks(req, who).json()).data.find(e => e.ebook_isbn === isbn);
    expect(row).not.toHaveProperty('description');
    expect(row).toMatchObject({ title: 'T', author: 'A', publisher: 'Editora', language: 'pt', pub_date: '2026-01-01', status: 'in_progress', user_id: user.id, owner_email: user.email });
    for (const col of ['physical_isbn', 'subjects', 'created_at', 'legacy_loaded_at']) expect(row).toHaveProperty(col);
  }
  expect((await getEbook(isbn).json()).data.description).toBe('Sinopse longa');
});

import { test, expect } from 'bun:test';
import { db, stmt } from './database.js';
import { seedAdmin } from './seed-admin.js';

test('administrador inicial: criado uma vez; mudar-lhe o email não o faz voltar no arranque seguinte', async () => {
  db.run('BEGIN'); // a base é partilhada pelos testes do processo: tudo se desfaz no fim
  try {
    db.run("UPDATE users SET role = 'user'");
    expect(await seedAdmin(undefined, undefined)).toBeNull();
    const id = Number(await seedAdmin('inicial@t.pt', 'segredo'));
    expect(stmt.getUserById.get(id).role).toBe('admin');
    expect(await seedAdmin('inicial@t.pt', 'segredo')).toBe(id);

    db.run('UPDATE users SET email = ? WHERE id = ?', ['novo@t.pt', id]);
    expect(await seedAdmin('inicial@t.pt', 'segredo')).toBe(id);
    expect(stmt.getUserByEmail.get('inicial@t.pt')).toBeNull();
  } finally {
    db.run('ROLLBACK');
  }
});

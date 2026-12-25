import { db, stmt } from './database.js';

// Administrador inicial, do .env: só enquanto não houver nenhum. Procurar apenas pelo email recriava-o, com a palavra-passe
// antiga, no arranque a seguir a alguém mudar o email do administrador no Painel. Devolve o id de um administrador.
export async function seedAdmin(email, password) {
  if (!email || !password) return null;
  const existing = stmt.getUserByEmail.get(email) ?? db.query("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").get();
  if (existing) return existing.id;
  const result = stmt.createUser.run(email, await Bun.password.hash(password), 'admin', null, null);
  console.log(`Admin user created: ${email}`);
  return result.lastInsertRowid;
}

import { test, expect } from 'bun:test';
import { createHash } from 'crypto';
import { stmt } from './database.js';
import { logout, refresh } from './routes/auth.js';
import { makeUser } from './test-helpers.js';

const user = makeUser();
const hash = (token) => createHash('sha256').update(token).digest('hex');
const req = (token) => new Request('http://x', { method: 'POST', headers: { cookie: `refresh_token=${token}` } });

test('sair: a sessão deixa de valer no servidor e os dois cookies expiram', async () => {
  stmt.insertRefreshToken.run(user.id, hash('sessao-a'), '2099-01-01 00:00:00');
  const res = await logout(req('sessao-a'));
  expect(res.status).toBe(204);
  expect(stmt.getRefreshToken.get(hash('sessao-a'))).toBeFalsy();
  const cookies = res.headers.getSetCookie();
  expect(cookies.map((c) => c.match(/Path=([^;]+)/)[1])).toEqual(['/api/auth', '/api/auth/refresh']);
  for (const c of cookies) expect(c).toContain('Max-Age=0');
});

test('renovar: o cookie novo chega também ao logout, e o do caminho antigo é expirado', async () => {
  stmt.insertRefreshToken.run(user.id, hash('sessao-b'), '2099-01-01 00:00:00');
  const res = await refresh(req('sessao-b'));
  expect(res.status).toBe(200);
  const [current, old] = res.headers.getSetCookie();
  expect(current).toMatch(/^refresh_token=[^;]+;.*HttpOnly.*Path=\/api\/auth; Max-Age=[1-9]/);
  expect(old).toMatch(/^refresh_token=;.*Path=\/api\/auth\/refresh; Max-Age=0$/);
});

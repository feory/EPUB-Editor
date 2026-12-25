import { test, expect } from 'bun:test';
import { loginRateLimit, loginSucceeded } from './middleware/rateLimit.js';
import { login } from './routes/auth.js';
import { makeUser } from './test-helpers.js';

const from = (ip, body) => new Request('http://x', { method: 'POST', headers: { 'x-real-ip': ip }, body: body && JSON.stringify(body) });
const attempt = (ip, email) => loginRateLimit(from(ip), {}, email)?.status ?? 'ok';

test('limite de logins: 40 entradas certas do mesmo IP não bloqueiam ninguém', async () => {
  const password = 'palavra-passe-certa';
  const passwordHash = await Bun.password.hash(password, { algorithm: 'argon2id', memoryCost: 8, timeCost: 1 });
  const { email } = makeUser({ passwordHash });
  for (let i = 0; i < 40; i++) expect((await login(from('10.9.0.1', { email, password }))).status).toBe(200);
});

test('limite de logins: 15 falhas bloqueiam essa conta nesse IP (maiúsculas incluídas), não os colegas', async () => {
  const { email } = makeUser();
  for (let i = 0; i < 15; i++) expect(attempt('10.9.0.2', email)).toBe('ok');
  const blocked = await login(from('10.9.0.2', { email: email.toUpperCase(), password: 'x' }));
  expect(blocked.status).toBe(429);
  expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0);
  expect(attempt('10.9.0.2', 'colega@t.pt')).toBe('ok');
  expect(attempt('10.9.0.3', email)).toBe('ok');
});

test('limite de logins: pedidos em paralelo contam todos; entrar limpa as falhas da conta', async () => {
  const wrong = await Promise.all(Array.from({ length: 30 }, () => login(from('10.9.0.4', { email: 'ninguem@t.pt', password: 'x' }))));
  expect(wrong.filter((r) => r.status === 401)).toHaveLength(15);
  loginSucceeded(from('10.9.0.4'), 'ninguem@t.pt');
  expect(attempt('10.9.0.4', 'ninguem@t.pt')).toBe('ok');
});

test('limite de logins: um IP a experimentar muitos emails para nas 100 falhas', () => {
  for (let i = 0; i < 100; i++) expect(attempt('10.9.0.5', `e${i}@t.pt`)).toBe('ok');
  expect(attempt('10.9.0.5', 'outro@t.pt')).toBe(429);
});

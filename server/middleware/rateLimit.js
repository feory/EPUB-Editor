import { getClientIp } from '../response.js';

const store = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_ACCOUNT = 15; // por IP e email
const MAX_PER_IP = 100;     // todas as contas juntas: um escritório inteiro cabe, experimentar emails em série não
const MAX_STORE_SIZE = 10_000;

const keysOf = (req, email) => {
  const ip = getClientIp(req) ?? 'unknown';
  return [[`${ip} ${email.toLowerCase()}`, MAX_PER_ACCOUNT], [ip, MAX_PER_IP]];
};

/**
 * Conta a tentativa ANTES de verificar a palavra-passe (contar só depois de falhar deixava passar pedidos em paralelo) e devolve
 * o 429 se já não couber. Quem chama desconta-a com `loginSucceeded`: só as falhas gastam o limite.
 */
export function loginRateLimit(req, headers, email) {
  const now = Date.now();
  const keys = keysOf(req, email);
  for (const [key, max] of keys) {
    const entry = store.get(key);
    if (!entry || entry.resetAt < now || entry.count < max) continue;
    return new Response(
      JSON.stringify({ error: 'Too many login attempts. Try again later.' }),
      { status: 429, headers: { ...headers, 'Retry-After': String(Math.ceil((entry.resetAt - now) / 1000)) } }
    );
  }
  if (store.size >= MAX_STORE_SIZE) purgeRateLimitStore();
  for (const [key] of keys) {
    const entry = store.get(key);
    if (!entry || entry.resetAt < now) store.set(key, { count: 1, resetAt: now + WINDOW_MS });
    else entry.count++;
  }
  return null;
}

export function loginSucceeded(req, email) {
  const [[account], [ip]] = keysOf(req, email);
  store.delete(account);
  const entry = store.get(ip);
  if (entry?.count > 0) entry.count--;
}

export function purgeRateLimitStore() {
  const now = Date.now();
  for (const [ip, entry] of store) {
    if (entry.resetAt < now) store.delete(ip);
  }
}

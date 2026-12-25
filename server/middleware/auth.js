import { jwtVerify } from 'jose';
import { JWT_SECRET } from '../config.js';
import { corsHeaders } from '../response.js';
import { stmt } from '../database.js';

export const SECRET = new TextEncoder().encode(JWT_SECRET);

export async function requireAuth(req) {
  const authHeader = req.headers.get('authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return [null, new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: corsHeaders })];
  }
  const token = authHeader.slice(7);
  try {
    const { payload } = await jwtVerify(token, SECRET);
    // O token dura 15 min: quem foi apagado ou mudou de papel entretanto perde logo o acesso.
    const user = stmt.getUserById.get(Number(payload.sub));
    if (!user) throw new Error('utilizador apagado');
    return [{ ...payload, role: user.role, email: user.email }, null];
  } catch {
    return [null, new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: corsHeaders })];
  }
}

export function requireAdmin(user) {
  if (user.role !== 'admin') {
    return new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403, headers: corsHeaders });
  }
  return null;
}

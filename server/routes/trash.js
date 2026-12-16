import { stmt, destroyEbook } from '../database.js';
import { corsHeaders, jsonResponse } from '../response.js';
import { logActivity, actorFromUser } from '../log-activity.js';

export function listTrash(req, user) {
  const data = user.role === 'admin'
    ? stmt.listTrash.all()
    : stmt.listTrashByUser.all(Number(user.sub));
  return jsonResponse({ data }, req, corsHeaders);
}

export function restoreEbook(isbn) {
  stmt.restoreEbook.run(isbn);
  return Response.json({ message: 'Ebook restored' }, { headers: corsHeaders });
}

export function hardDeleteEbook(req, isbn, user) {
  const ebook = stmt.getEbook.get(isbn);
  // Só do lixo: um livro ativo apagado aqui perdia-se de vez, sem passar pelo prazo do lixo.
  if (!ebook?.deleted_at) return new Response(JSON.stringify({ error: 'Not Found' }), { status: 404, headers: corsHeaders });
  destroyEbook(isbn);
  logActivity(actorFromUser(user), 'ebook_delete_permanent',
    { target: isbn, meta: { title: ebook?.title }, req });
  return Response.json({ message: 'Ebook permanently deleted' }, { headers: corsHeaders });
}

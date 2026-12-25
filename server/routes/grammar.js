import { db, stmt } from '../database.js';
import { corsHeaders, jsonResponse } from '../response.js';

export function getGrammar(req, isbn) {
  const rows = stmt.grammarGetAll.all(isbn);
  const session = stmt.grammarSessionGet.get(isbn);
  const cache = {};
  for (const r of rows) {
    try { cache[r.hash] = JSON.parse(r.matches); } catch { cache[r.hash] = []; }
  }
  let matches = [];
  try { matches = JSON.parse(session?.matches ?? '[]'); } catch { /* empty */ }
  return jsonResponse({ matches, cache }, req, corsHeaders); // a cache de um livro grande passa de 3 MB: gzip
}

const MAX_MATCHES = 10_000;
const MAX_CACHE_BYTES = 8_000_000; // um livro grande passa de 1 M; o corpo leva também os problemas (ver maxBody em ebook-routes.js)

export async function saveGrammar(req, isbn) {
  const { cache, matches, keep } = await req.json();
  if (cache && typeof cache === 'object') {
    if (JSON.stringify(cache).length > MAX_CACHE_BYTES) {
      return Response.json({ error: 'Cache too large' }, { status: 400, headers: corsHeaders });
    }
    db.transaction(() => {
      for (const [hash, m] of Object.entries(cache)) {
        stmt.grammarUpsert.run(isbn, hash, JSON.stringify(m));
      }
    })();
  }
  // Verificação do livro inteiro: `keep` são todos os hashes em uso; o resto é texto que já não existe (a cache só crescia).
  if (Array.isArray(keep) && keep.every((h) => typeof h === 'string')) {
    db.run('DELETE FROM grammar_cache WHERE isbn = ? AND hash NOT IN (SELECT value FROM json_each(?))', [isbn, JSON.stringify(keep)]);
  }
  if (Array.isArray(matches)) {
    if (matches.length > MAX_MATCHES) {
      return Response.json({ error: 'Too many matches' }, { status: 400, headers: corsHeaders });
    }
    stmt.grammarSessionUpsert.run(isbn, JSON.stringify(matches));
  }
  return Response.json({ message: 'Grammar saved' }, { headers: corsHeaders });
}

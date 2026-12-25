import { existsSync, mkdirSync, renameSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { db, stmt } from '../database.js';
import { corsHeaders, jsonResponse, safeSegment } from '../response.js';
import { DATA_DIR } from '../config.js';
import { debugLog } from '../log.js';
import { logActivity, actorFromUser } from '../log-activity.js';
import { emit } from './notifications.js';
import { ebookAccess, publicAccess } from '../access.js';

export function listEbooks(req, user) {
  const rows = user.role === 'admin'
    ? stmt.listEbooks.all()
    : stmt.listEbooksByUser.all(Number(user.sub), Number(user.sub));
  // A consulta já só traz os do próprio e os partilhados: quem não é dono está partilhado (sem 1 SELECT por livro).
  // needs_import: veio da plataforma antiga só como ficheiro; sem conteúdo gravado, abri-lo no editor dava um livro vazio.
  const data = rows.map(e => ({
    ...e,
    access: publicAccess(ebookAccess(e, user, () => true)),
    needs_import: !!e.legacy_loaded_at && !existsSync(join(DATA_DIR, e.ebook_isbn, 'history')),
  }));
  return jsonResponse({ data }, req, corsHeaders);
}

// Ficheiros de um livro já sem registo (o apagar definitivo não conseguiu removê-los): passavam para o livro novo com o mesmo ISBN.
const LEFTOVER = 'O servidor ainda tem ficheiros de um livro apagado com este ISBN. Pede a um administrador para os apagar no Painel (Pastas sem registo).';
const hasLeftover = (isbn) => {
  const dir = join(DATA_DIR, isbn);
  return existsSync(dir) && readdirSync(dir).length > 0;
};

export async function createEbook(req, user) {
  const body = await req.json();
  const { ebook_isbn, physical_isbn, title, author, description, publisher, language, pub_date } = body;
  if (!ebook_isbn || !title || !author)
    return new Response("Missing fields", { status: 400, headers: corsHeaders });
  if (!safeSegment(ebook_isbn))
    return new Response("Invalid ISBN", { status: 400, headers: corsHeaders });
  if (stmt.getEbook.get(ebook_isbn))
    return Response.json({ error: 'Já existe um ebook com este ISBN.' }, { status: 409, headers: corsHeaders });
  if (hasLeftover(ebook_isbn)) return Response.json({ error: LEFTOVER }, { status: 409, headers: corsHeaders });
  const ebookDir = join(DATA_DIR, ebook_isbn);
  if (!existsSync(ebookDir)) mkdirSync(ebookDir, { recursive: true });
  // Sinopse/editora/língua/data do formulário de criação (antes ignoradas: o editar dos metadados abria-as vazias).
  stmt.insertEbook.run(ebook_isbn, physical_isbn, title, author, 'in_progress', Number(user.sub),
    description || null, publisher || null, language || null, pub_date || null);
  logActivity(actorFromUser(user), 'ebook_create',
    { target: ebook_isbn, meta: { title, author }, req });
  return Response.json({ message: 'success', data: body }, { headers: corsHeaders });
}

export function getEbook(isbn) {
  return Response.json({ data: stmt.getEbook.get(isbn) }, { headers: corsHeaders });
}

export function deleteEbook(req, isbn, user) {
  const ebook = stmt.getEbook.get(isbn);
  // Quem tem o ebook partilhado não o apaga (para todos): só remove a sua partilha (unshareEbook).
  if (!ebookAccess(ebook, user).delete)
    return Response.json({ error: 'Forbidden' }, { status: 403, headers: corsHeaders });
  stmt.softDeleteEbook.run(isbn);
  logActivity(actorFromUser(user), 'ebook_trash',
    { target: isbn, meta: { title: ebook?.title }, req });
  return Response.json({ message: 'Ebook moved to trash' }, { headers: corsHeaders });
}

export async function updateStatus(req, isbn, user) {
  const { status } = await req.json();
  const before = stmt.getEbook.get(isbn);
  stmt.updateStatus.run(status, isbn);
  logActivity(actorFromUser(user), 'ebook_status_change',
    { target: isbn, meta: { title: before?.title, from: before?.status, to: status }, req });
  return Response.json({ message: 'Status updated', status }, { headers: corsHeaders });
}

// O conteúdo gravado (parágrafos de imagem) referencia a capa/galeria por URL absoluto
// "/api/ebooks/<isbn>/images/..." (não por data-image-id só — precisa de um src real para o
// TinyMCE mostrar) — fica preso ao ISBN antigo em cada versão do histórico. Reescreve todas
// (não só a mais recente: restaurar uma versão antiga tem de continuar a funcionar).
// Formato do ficheiro (ver src/utils/compression.ts): "UNCOMPRESSED:<html>" em texto, ou
// base64 de gzip sem prefixo — Bun.gunzipSync lê qualquer gzip standard, independente da lib
// que o gerou (fflate no browser).
function rewriteIsbnInHistory(ebookDir, oldIsbn, newIsbn) {
  const historyDir = join(ebookDir, 'history');
  if (!existsSync(historyDir)) return;
  const oldPath = `/api/ebooks/${oldIsbn}/`;
  const newPath = `/api/ebooks/${newIsbn}/`;
  for (const file of readdirSync(historyDir)) {
    if (!file.startsWith('content_') || !(file.endsWith('.html') || file.endsWith('.html.gz'))) continue;
    const filePath = join(historyDir, file);
    const raw = readFileSync(filePath, 'utf8');
    let html, compressed;
    if (raw.startsWith('UNCOMPRESSED:')) {
      html = raw.slice('UNCOMPRESSED:'.length);
      compressed = false;
    } else {
      try {
        html = Buffer.from(Bun.gunzipSync(Buffer.from(raw, 'base64'))).toString('utf8');
        compressed = true;
      } catch (err) {
        console.error(`Skip rewrite (not valid gzip): ${file}`, err.message);
        continue;
      }
    }
    if (!html.includes(oldPath)) continue;
    const rewritten = html.split(oldPath).join(newPath);
    const out = compressed
      ? Buffer.from(Bun.gzipSync(Buffer.from(rewritten, 'utf8'))).toString('base64')
      : `UNCOMPRESSED:${rewritten}`;
    writeFileSync(`${filePath}.tmp`, out); // .tmp + rename: parar a meio não deixa a versão cortada
    renameSync(`${filePath}.tmp`, filePath);
  }
}

// A última exportação EPUB é gravada como "<isbn>.epub" (ver saveEpub em epub.js) — o NOME do
// ficheiro fica preso ao ISBN antigo mesmo depois de mover a pasta toda. Versões do histórico
// (`ebook_<timestamp>.epub`) não têm isbn no nome — não precisam de fix.
function renameLatestEpubFile(ebookDir, oldIsbn, newIsbn) {
  const epubDir = join(ebookDir, 'Epub');
  const oldPath = join(epubDir, `${oldIsbn}.epub`);
  if (existsSync(oldPath)) renameSync(oldPath, join(epubDir, `${newIsbn}.epub`));
}

export async function updateMetadata(req, isbn) {
  try {
    const body = await req.json();
    debugLog('Updating metadata for ISBN:', isbn, body);
    const { title, author, description, publisher, language, subjects, pub_date, physical_isbn, ebook_isbn } = body;
    const newIsbn = ebook_isbn && ebook_isbn !== isbn ? ebook_isbn : isbn;

    if (newIsbn !== isbn) {
      if (!safeSegment(newIsbn)) return Response.json({ error: 'ISBN inválido' }, { status: 400, headers: corsHeaders });
      if (stmt.getEbook.get(newIsbn)) return Response.json({ error: 'Já existe um ebook com este ISBN.' }, { status: 409, headers: corsHeaders });
      if (hasLeftover(newIsbn)) return Response.json({ error: LEFTOVER }, { status: 409, headers: corsHeaders });
      // Pasta física do ebook (DATA_DIR/<isbn>) primeiro — se falhar, aborta antes de tocar na BD.
      const oldDir = join(DATA_DIR, isbn);
      if (existsSync(oldDir)) renameSync(oldDir, join(DATA_DIR, newIsbn));
    }

    try {
      db.transaction(() => {
        stmt.updateMetadata.run(title, author, description, publisher, language, subjects, pub_date, physical_isbn, newIsbn, isbn);
        if (newIsbn !== isbn) {
          stmt.renameEbookShares.run(newIsbn, isbn);
          stmt.renameGrammarCache.run(newIsbn, isbn);
          stmt.renameGrammarSession.run(newIsbn, isbn);
          stmt.renameComments.run(newIsbn, isbn);
          stmt.renameNotifications.run(newIsbn, isbn);
        }
      })();
    } catch (dbErr) {
      // Rollback da pasta se a transação falhar depois do rename em disco.
      if (newIsbn !== isbn && existsSync(join(DATA_DIR, newIsbn))) renameSync(join(DATA_DIR, newIsbn), join(DATA_DIR, isbn));
      throw dbErr;
    }

    if (newIsbn !== isbn) {
      rewriteIsbnInHistory(join(DATA_DIR, newIsbn), isbn, newIsbn);
      renameLatestEpubFile(join(DATA_DIR, newIsbn), isbn, newIsbn);
    }

    return Response.json({ message: 'Metadata updated', ebook_isbn: newIsbn }, { headers: corsHeaders });
  } catch (dbErr) {
    console.error('Database Error during metadata update:', dbErr);
    return Response.json({ error: 'Internal server error' }, { status: 500, headers: corsHeaders });
  }
}

// Só o dono do ebook (ou admin) pode gerir a lista de partilha.
export function listShares(isbn, user) {
  const ebook = stmt.getEbook.get(isbn);
  if (!ebookAccess(ebook, user).manageShares)
    return Response.json({ error: 'Forbidden' }, { status: 403, headers: corsHeaders });
  return Response.json({ data: stmt.listSharesForEbook.all(isbn) }, { headers: corsHeaders });
}

export async function shareEbook(req, isbn, user) {
  const ebook = stmt.getEbook.get(isbn);
  if (!ebookAccess(ebook, user).manageShares)
    return Response.json({ error: 'Forbidden' }, { status: 403, headers: corsHeaders });
  const { userId } = await req.json();
  if (!userId) return Response.json({ error: 'Missing userId' }, { status: 400, headers: corsHeaders });
  stmt.shareEbook.run(isbn, Number(userId));
  emit({ kind: 'share', isbn, actorId: Number(user.sub), targetUserId: Number(userId) });
  return Response.json({ data: stmt.listSharesForEbook.all(isbn) }, { headers: corsHeaders });
}

export function unshareEbook(isbn, targetUserId, user) {
  const ebook = stmt.getEbook.get(isbn);
  // Dono/admin removem qualquer partilha; quem recebeu a partilha remove só a sua ("sair").
  const access = ebookAccess(ebook, user);
  if (!access.manageShares && !(access.leave && Number(targetUserId) === Number(user.sub)))
    return Response.json({ error: 'Forbidden' }, { status: 403, headers: corsHeaders });
  stmt.unshareEbook.run(isbn, Number(targetUserId));
  return Response.json({ data: stmt.listSharesForEbook.all(isbn) }, { headers: corsHeaders });
}

import { existsSync, mkdirSync, renameSync, rmSync, utimesSync } from 'fs';
import { readdir, stat } from 'fs/promises';
import { join, resolve } from 'path';
import { corsHeaders, handleGetFile, safeSegment } from '../response.js';
import { DATA_DIR } from '../config.js';
import { debugLog } from '../log.js';

const MAX_EPUB_SIZE = 30_000_000;
const MAX_COVER_SIZE = 3_000_000;

// .tmp + rename: um servidor parado a meio não deixa o CSS ou a capa cortados. Nome único: dois saves em simultâneo não se pisam.
async function writeAtomic(path, data, mtime) {
  const tmp = `${path}.${crypto.randomUUID()}.tmp`;
  await Bun.write(tmp, data);
  if (mtime) utimesSync(tmp, mtime, mtime);
  renameSync(tmp, path);
}

export async function saveEpub(req, isbn) {
  const formData = await req.formData();
  const epubFile = formData.get('epub');
  if (!epubFile) return Response.json({ error: "No EPUB file" }, { status: 400, headers: corsHeaders });
  if (epubFile.size > MAX_EPUB_SIZE) return Response.json({ error: "File too large" }, { status: 413, headers: corsHeaders });

  const epubDir = join(DATA_DIR, isbn, 'Epub');
  if (!existsSync(epubDir)) mkdirSync(epubDir, { recursive: true });

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const versionedPath = join(epubDir, `ebook_${timestamp}.epub`);
  const latestPath = join(epubDir, `${isbn}.epub`);
  const tmpPath = join(epubDir, `${isbn}.epub.tmp`);
  await Bun.write(versionedPath, epubFile);
  await Bun.write(tmpPath, epubFile);
  renameSync(tmpPath, latestPath);

  return Response.json({ message: 'EPUB saved', filename: `${isbn}.epub` }, { headers: corsHeaders });
}

export function getEpub(isbn) {
  return handleGetFile(join(DATA_DIR, isbn, 'Epub', `${isbn}.epub`), corsHeaders);
}

export async function getEpubHistory(isbn) {
  const epubDir = join(DATA_DIR, isbn, 'Epub');
  if (!existsSync(epubDir)) return Response.json({ epubs: [] }, { headers: corsHeaders });
  const all = await readdir(epubDir);
  const versions = all.filter(f => f.endsWith('.epub') && f.startsWith('ebook_'));
  // Fora do prazo a limpeza apaga as versões todas: resta o `<isbn>.epub`, que com versões seria repetido (é igual à mais recente).
  const names = versions.length ? versions : all.filter(f => f === `${isbn}.epub`);
  const files = (await Promise.all(names.map(async f => {
    const st = await stat(join(epubDir, f));
    return { filename: f, timestamp: versions.length ? f.replace('ebook_', '').replace('.epub', '') : st.mtime.toISOString(), size: st.size };
  }))).sort((a, b) => b.filename.localeCompare(a.filename));
  return Response.json({ epubs: files }, { headers: corsHeaders });
}

export function getEpubFile(isbn, filename) {
  if (!safeSegment(filename)) return new Response("Not Found", { status: 404, headers: corsHeaders });
  const filePath = join(DATA_DIR, isbn, 'Epub', filename);
  if (!resolve(filePath).startsWith(resolve(join(DATA_DIR, isbn, 'Epub')) + '/')) {
    return new Response("Not Found", { status: 404, headers: corsHeaders });
  }
  return handleGetFile(filePath, corsHeaders);
}

export async function getStyle(isbn) {
  try {
    const text = await Bun.file(join(DATA_DIR, isbn, 'style.css')).text();
    return new Response(text, { headers: { ...corsHeaders, 'Content-Type': 'text/css' } });
  } catch {
    return new Response(null, { status: 404, headers: corsHeaders });
  }
}

export async function saveStyle(req, isbn) {
  const { css } = await req.json();
  if (typeof css !== 'string') return new Response("Missing css", { status: 400, headers: corsHeaders });
  await writeAtomic(join(DATA_DIR, isbn, 'style.css'), css);
  return Response.json({ ok: true }, { headers: corsHeaders });
}

// `?thumbnail=true`: 400 px para as listas da página inicial (cerca de 20× menos bytes). Faz-se no primeiro pedido e leva a data da capa
// de que veio: data diferente = a capa mudou, refaz-se.
export async function getCover(req, isbn, url) {
  const coverPath = join(DATA_DIR, isbn, 'cover.jpg');
  if (url.searchParams.get('thumbnail') !== 'true' || !existsSync(coverPath)) return handleGetFile(coverPath, corsHeaders, req);
  const thumbPath = join(DATA_DIR, isbn, 'cover-thumb.jpg');
  const { mtimeMs, mtime } = await stat(coverPath);
  const made = await stat(thumbPath).catch(() => null);
  if (!made || Math.abs(made.mtimeMs - mtimeMs) >= 2) {
    try {
      const sharp = (await import('sharp')).default;
      const data = await sharp(await Bun.file(coverPath).arrayBuffer()).rotate().resize({ width: 400, withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
      await writeAtomic(thumbPath, data, mtime);
    } catch (err) {
      debugLog(`[Capa] miniatura de ${isbn} falhou:`, err.message);
      return handleGetFile(coverPath, corsHeaders, req);
    }
  }
  return handleGetFile(thumbPath, corsHeaders, req);
}

export async function saveCover(req, isbn) {
  const formData = await req.formData();
  const cover = formData.get('cover');
  if (!cover || typeof cover === 'string') {
    return Response.json({ error: 'Invalid cover file' }, { status: 400, headers: corsHeaders });
  }
  if (cover.size > MAX_COVER_SIZE) return Response.json({ error: 'File too large' }, { status: 413, headers: corsHeaders });
  // Só JPEG (pelos bytes, não pelo tipo declarado): fica em cover.jpg e o export declara-a image/jpeg. O cliente converte antes de enviar.
  const magic = new Uint8Array(await cover.slice(0, 3).arrayBuffer());
  if (magic[0] !== 0xFF || magic[1] !== 0xD8 || magic[2] !== 0xFF) {
    return Response.json({ error: 'A capa tem de ser JPEG' }, { status: 400, headers: corsHeaders });
  }
  await writeAtomic(join(DATA_DIR, isbn, 'cover.jpg'), cover);
  return Response.json({ message: 'Cover saved' }, { headers: corsHeaders });
}

export function deleteCover(isbn) {
  for (const name of ['cover.jpg', 'cover-thumb.jpg']) rmSync(join(DATA_DIR, isbn, name), { force: true });
  return Response.json({ message: 'Cover deleted' }, { headers: corsHeaders });
}

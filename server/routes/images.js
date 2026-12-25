import { existsSync, mkdirSync, unlinkSync } from 'fs';
import { stat, readdir, rename } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { corsHeaders, handleGetFile, safeSegment } from '../response.js';
import { DATA_DIR } from '../config.js';
import { debugLog } from '../log.js';
import { compressOptions, compressImageBuffer } from '../image-compress.js';
import { runTool } from '../run-tool.js';

const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'PNG', 'JPG', 'JPEG', 'GIF', 'WEBP'];
const MAX_IMAGE_SIZE = 2_000_000;
// EPS/PSD são ficheiros de ORIGEM (naturalmente maiores — vetorial com preview embutido, ou
// Photoshop com layers), convertidos para PNG e descartados de imediato; limite próprio, mais
// alto, só para o upload cru (o ficheiro final guardado continua sujeito ao MAX_IMAGE_SIZE).
const MAX_SOURCE_IMAGE_SIZE = 50_000_000;

// File may vanish between existence check and unlink (TOCTOU); ignore missing-file errors.
function safeUnlink(path) {
  try { unlinkSync(path); } catch (err) { if (err.code !== 'ENOENT') throw err; }
}

// Substituir uma imagem: apagar as variantes do mesmo id noutra extensão e todas as miniaturas
// (senão uma antiga vencia no findImagePath ou a miniatura velha continuava a servir).
function clearImageVariants(imagesDir, thumbnailsDir, id, keepFilename) {
  for (const e of IMAGE_EXTENSIONS) {
    if (`${id}.${e}` !== keepFilename) safeUnlink(join(imagesDir, `${id}.${e}`));
    safeUnlink(join(thumbnailsDir, `${id}.${e}`));
  }
}

// Se a pasta desaparecer a meio do pedido (ENOENT no open; bind mount do Docker no macOS), recria-a e tenta uma vez.
async function writeImageFile(imagesDir, name, data) {
  const path = join(imagesDir, name);
  try { await Bun.write(path, data); }
  catch (err) {
    if (err.code !== 'ENOENT') throw err;
    mkdirSync(imagesDir, { recursive: true });
    await Bun.sleep(50);
    await Bun.write(path, data);
  }
}

// Grava ao lado (.tmp) e só com a imagem nova em disco apaga as variantes: uma escrita falhada não perde a que havia.
// (Apagar depois de gravar com o nome final não serve: num disco que não distingue maiúsculas, apagar fig.PNG levava a fig.png nova.)
async function replaceImage(imagesDir, thumbnailsDir, id, filename, data) {
  const tmp = `${filename}.tmp`;
  try { await writeImageFile(imagesDir, tmp, data); }
  catch (err) { safeUnlink(join(imagesDir, tmp)); throw err; }
  clearImageVariants(imagesDir, thumbnailsDir, id, filename);
  await rename(join(imagesDir, tmp), join(imagesDir, filename));
}

// Um ficheiro defeituoso pode pendurar o Ghostscript/ImageMagick: ao fim do limite o processo é morto e conta como conversão falhada.
export async function convertImage(cmd, timeout = 60_000) {
  const { exitCode, interrupted } = await runTool(cmd, timeout);
  if (interrupted) console.warn(`[images] ${cmd[0]} interrompido (limite de ${timeout / 1000} s)`);
  return exitCode === 0 && !interrupted;
}

// Rasteriza um EPS (Illustrator vetorial) para PNG a 300dpi com Ghostscript (cor, nítido).
// Fallback: o preview raster embutido no DOS-EPS (cinza, baixa-res) via sharp, se o gs faltar.
// Antialiasing (-dTextAlphaBits/-dGraphicsAlphaBits=4): sem ele o gs desenha texto e traços vetoriais sem suavizar.
// ponytail: 300dpi fixo — subir -r se precisar de mais nitidez. Requer `ghostscript` no PATH.
let warnedNoGs = false;
async function epsToPng(buffer) {
  const base = join(tmpdir(), `eps-${crypto.randomUUID()}`);
  const epsPath = `${base}.eps`, pngPath = `${base}.png`;
  await Bun.write(epsPath, buffer);
  try {
    const ok = await convertImage(
      ['gs', '-q', '-dSAFER', '-dBATCH', '-dNOPAUSE', '-dEPSCrop', '-sDEVICE=png16m', '-dTextAlphaBits=4', '-dGraphicsAlphaBits=4', '-r300', `-sOutputFile=${pngPath}`, epsPath]);
    if (ok && existsSync(pngPath)) return await Bun.file(pngPath).arrayBuffer();
  } catch { /* gs ausente */ }
  finally { safeUnlink(epsPath); safeUnlink(pngPath); }
  // Fallback sem gs: preview TIFF embutido (DOS-EPS, magic C5D0D3C6; offset/len em 20/24, LE). Baixa resolução (~320 px): avisa, para não degradar em silêncio.
  if (!warnedNoGs) { warnedNoGs = true; console.warn('[images] Ghostscript (gs) não encontrado ou falhou: os EPS saem com o preview embutido, em baixa resolução. Instala o ghostscript (brew install ghostscript / apt install ghostscript).'); }
  const dv = new DataView(buffer);
  if (buffer.byteLength > 28 && dv.getUint32(0) === 0xC5D0D3C6) {
    const off = dv.getUint32(20, true), len = dv.getUint32(24, true);
    if (off && len) {
      const sharp = await import('sharp').catch(() => null);
      if (sharp) return await sharp.default(Buffer.from(buffer, off, len), { failOn: 'none' }).png().toBuffer();
    }
  }
  return null;
}

// Rasteriza um PSD (Photoshop) para PNG com ImageMagick (composite/frame [0], não as layers
// individuais). `magick` (IMv7, ex. Homebrew) ou `convert` (IMv6, ex. apt Debian) — nomes do
// binário diferem consoante a distribuição/versão instalada.
async function psdToPng(buffer) {
  const base = join(tmpdir(), `psd-${crypto.randomUUID()}`);
  const psdPath = `${base}.psd`, pngPath = `${base}.png`;
  await Bun.write(psdPath, buffer);
  try {
    for (const cmd of ['magick', 'convert']) {
      try {
        const ok = await convertImage([cmd, `psd:${psdPath}[0]`, pngPath]);
        if (ok && existsSync(pngPath)) return await Bun.file(pngPath).arrayBuffer();
      } catch { /* binário ausente — tenta o próximo */ }
    }
  } finally { safeUnlink(psdPath); safeUnlink(pngPath); }
  return null;
}

// Rasteriza um TIFF (fotografia de alta resolução vinda da Links/ do InDesign, sem suporte
// nativo em browsers) para JPEG com sharp — já é dependência opcional do projeto, sem binário
// externo a instalar (ao contrário do EPS/PSD, que precisam de Ghostscript/ImageMagick). JPEG,
// não PNG: fotografia não comprime bem sem perdas (testado: só 5.6% menor); qualidade 90 mesmo
// padrão do pdfToJpeg client-side (idml-importer.ts).
async function tiffToJpeg(buffer) {
  const sharp = await import('sharp').catch(() => null);
  if (!sharp) return null;
  try { return await sharp.default(buffer, { failOn: 'none' }).jpeg({ quality: 90 }).toBuffer(); }
  catch (err) { debugLog('[TIFF] conversão falhou:', err.message); return null; }
}

// Tem de gerar o MESMO nome que sanitizeImageFilename (src/utils/format.ts) — o import IDML
// prevê o imageId com essa função para casar imagem↔figura na colocação.
function sanitizeName(name) {
  return name
    .normalize('NFC') // pastas/ficheiros extraídos no macOS vêm em NFD ("ç" = "c"+cedilha combinável);
    // sem normalizar, o mesmo nome sanitiza para IDs diferentes consoante a forma Unicode de origem.
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/\.{2,}/g, '.') // "..": safeSegment recusa-o e a imagem não se abria nem apagava
    .replace(/^[._]+|[._]+$/g, '') || 'image';
}

// One readdir instead of up to 9 existsSync probes (non-blocking + fewer syscalls).
export async function findImagePath(dir, imageId) {
  let entries;
  try { entries = await readdir(dir); } catch { return null; }
  // Prefer `${imageId}.${ext}` for a known extension, then a raw `imageId` file.
  const withExt = entries.find(f => {
    const dot = f.lastIndexOf('.');
    return dot > 0 && f.slice(0, dot) === imageId && IMAGE_EXTENSIONS.includes(f.slice(dot + 1));
  });
  if (withExt) return join(dir, withExt);
  return entries.includes(imageId) ? join(dir, imageId) : null;
}

export async function listImages(req, isbn) {
  const imagesDir = join(DATA_DIR, isbn, 'images');
  if (!existsSync(imagesDir)) return Response.json({ images: [] }, { headers: corsHeaders });

  const sharp = await import('sharp').catch(() => null);

  const filesPromises = (await readdir(imagesDir))
    .filter(f => f.match(/\.(png|jpg|jpeg|gif|webp)$/i))
    .map(async f => {
      const filePath = join(imagesDir, f);
      const st = await stat(filePath);
      const id = f.replace(/\.(png|jpg|jpeg|gif|webp)$/i, '');
      let dimensions = null;
      if (sharp) {
        try {
          const metadata = await sharp.default(filePath).metadata(); // pelo caminho: lê só o cabeçalho, não a imagem inteira
          dimensions = { width: metadata.width, height: metadata.height };
        } catch (err) {
          debugLog(`[Metadata] Erro ao obter dimensões de ${f}:`, err.message);
        }
      }
      return { id, filename: f, size: st.size, modified: st.mtimeMs, dimensions };
    });

  const files = await Promise.all(filesPromises);
  return Response.json({ images: files.sort((a, b) => b.modified - a.modified) }, { headers: corsHeaders });
}

export async function getImage(isbn, imageId, url, req) {
  const imagesDir = join(DATA_DIR, isbn, 'images');
  const thumbnailsDir = join(DATA_DIR, isbn, 'thumbnails');
  const imagePath = await findImagePath(imagesDir, imageId);
  if (!imagePath) return new Response("Image not found", { status: 404, headers: corsHeaders });

  if (url.searchParams.get('thumbnail') !== 'true') return handleGetFile(imagePath, corsHeaders, req);

  if (!existsSync(thumbnailsDir)) mkdirSync(thumbnailsDir, { recursive: true });
  const imageFilename = imagePath.split('/').pop();
  const thumbPath = join(thumbnailsDir, imageFilename);
  if (existsSync(thumbPath)) return handleGetFile(thumbPath, corsHeaders, req);

  try {
    const sharp = await import('sharp').catch(() => null);
    if (sharp) {
      const buffer = await Bun.file(imagePath).arrayBuffer();
      const thumbnail = await sharp.default(buffer)
        .resize(200, 200, { fit: 'inside', withoutEnlargement: true })
        .png()
        .toBuffer();
      await Bun.write(thumbPath, thumbnail);
      debugLog(`[Thumbnail] Gerado: ${imageFilename}`);
      return new Response(thumbnail, { headers: { ...corsHeaders, 'Content-Type': 'image/png' } });
    }
  } catch (err) {
    debugLog('[Thumbnail] Erro ao gerar thumbnail:', err.message);
  }

  return handleGetFile(imagePath, corsHeaders);
}

export async function renameImage(req, isbn, imageId) {
  const imagesDir = join(DATA_DIR, isbn, 'images');
  const thumbnailsDir = join(DATA_DIR, isbn, 'thumbnails');
  const { newName } = await req.json();
  if (!newName) return Response.json({ error: "New name required" }, { status: 400, headers: corsHeaders });

  const oldPath = await findImagePath(imagesDir, imageId);
  if (!oldPath) return Response.json({ error: "Image not found" }, { status: 404, headers: corsHeaders });

  let sanitizedName = sanitizeName(newName);
  const extension = oldPath.split('.').pop();
  if (!sanitizedName.match(/\.(png|jpg|jpeg|gif|webp)$/i)) sanitizedName += `.${extension}`;

  const newPath = join(imagesDir, sanitizedName);
  const newImageId = sanitizedName.replace(/\.(png|jpg|jpeg|gif|webp)$/i, '');
  // O livro liga a imagem pelo id (o nome sem extensão): `b.jpg` ocupa o nome `b`, também para um PNG.
  const taken = await findImagePath(imagesDir, newImageId);
  if (existsSync(newPath) || (taken && taken !== oldPath))
    return Response.json({ error: 'Já existe uma imagem com este nome.' }, { status: 409, headers: corsHeaders });

  await Bun.write(newPath, Bun.file(oldPath));
  safeUnlink(oldPath);

  const oldFilename = oldPath.split('/').pop();
  const oldThumbPath = join(thumbnailsDir, oldFilename);
  if (existsSync(oldThumbPath)) {
    await Bun.write(join(thumbnailsDir, sanitizedName), Bun.file(oldThumbPath));
    safeUnlink(oldThumbPath);
    debugLog(`Thumbnail renomeado: ${oldFilename} → ${sanitizedName}`);
  }

  debugLog(`Imagem renomeada: ${imageId} → ${newImageId}`);
  return Response.json({ message: 'Image renamed', oldId: imageId, newId: newImageId, filename: sanitizedName }, { headers: corsHeaders });
}

export async function deleteImage(isbn, imageId) {
  const imagesDir = join(DATA_DIR, isbn, 'images');
  const thumbnailsDir = join(DATA_DIR, isbn, 'thumbnails');
  const imagePath = await findImagePath(imagesDir, imageId);
  if (!imagePath) return new Response("Image not found", { status: 404, headers: corsHeaders });

  const filename = imagePath.split('/').pop();
  safeUnlink(imagePath);
  debugLog(`Imagem apagada: ${filename}`);

  const thumbPath = join(thumbnailsDir, filename);
  if (existsSync(thumbPath)) { safeUnlink(thumbPath); debugLog(`Thumbnail apagado: ${filename}`); }

  return Response.json({ message: 'Image deleted', id: imageId }, { headers: corsHeaders });
}

export async function saveSingleImage(req, isbn, imageId) {
  if (!safeSegment(imageId)) {
    return Response.json({ error: 'Invalid image id' }, { status: 400, headers: corsHeaders });
  }
  const imagesDir = join(DATA_DIR, isbn, 'images');
  const thumbnailsDir = join(DATA_DIR, isbn, 'thumbnails');
  if (!existsSync(imagesDir)) mkdirSync(imagesDir, { recursive: true });
  if (!existsSync(thumbnailsDir)) mkdirSync(thumbnailsDir, { recursive: true });
  const formData = await req.formData();
  const image = formData.get('image');
  if (!image) return Response.json({ error: 'No image' }, { status: 400, headers: corsHeaders });
  if (image.size > MAX_IMAGE_SIZE) return Response.json({ error: 'Image too large' }, { status: 413, headers: corsHeaders });
  const rawExt = (image.type?.split('/')[1] || 'png').replace(/[^a-z]/gi, '').toLowerCase();
  const validExts = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp']);
  const ext = validExts.has(rawExt) ? rawExt : 'png';
  await replaceImage(imagesDir, thumbnailsDir, imageId, `${imageId}.${ext}`, image);
  return Response.json({ message: 'Image saved' }, { headers: corsHeaders });
}

export async function batchImages(req, isbn) {
  const imagesDir = join(DATA_DIR, isbn, 'images');
  const thumbnailsDir = join(DATA_DIR, isbn, 'thumbnails');
  if (!existsSync(imagesDir)) mkdirSync(imagesDir, { recursive: true });
  if (!existsSync(thumbnailsDir)) mkdirSync(thumbnailsDir, { recursive: true });

  const formData = await req.formData();
  const images = formData.getAll('images');
  const saved = [];

  if (images.some(f => f.size > (/\.(eps|psd|tiff?)$/i.test(f.name) ? MAX_SOURCE_IMAGE_SIZE : MAX_IMAGE_SIZE))) {
    return Response.json({ error: 'Image too large' }, { status: 413, headers: corsHeaders });
  }

  // Em série: com a pasta num bind mount do Docker (macOS) muitas escritas em paralelo davam ENOENT no open.
  for (const file of images) {
    // EPS vetorial → rasterizar com Ghostscript (cor, alta-res) e guardar como PNG.
    if (/\.eps$/i.test(file.name)) {
      const id = sanitizeName(file.name.replace(/\.eps$/i, ''));
      const png = await epsToPng(await file.arrayBuffer());
      if (png) { await replaceImage(imagesDir, thumbnailsDir, id, `${id}.png`, png); saved.push({ id, filename: `${id}.png` }); }
      else debugLog(`[EPS] conversão falhou (gs ausente?): ${file.name}`);
      continue;
    }
    // PSD (Photoshop) → rasterizar com ImageMagick e guardar como PNG.
    if (/\.psd$/i.test(file.name)) {
      const id = sanitizeName(file.name.replace(/\.psd$/i, ''));
      const png = await psdToPng(await file.arrayBuffer());
      if (png) { await replaceImage(imagesDir, thumbnailsDir, id, `${id}.png`, png); saved.push({ id, filename: `${id}.png` }); }
      else debugLog(`[PSD] conversão falhou (ImageMagick ausente?): ${file.name}`);
      continue;
    }
    // TIFF (fotografia de alta resolução) → sem suporte em browsers, rasterizar para JPEG.
    if (/\.tiff?$/i.test(file.name)) {
      const id = sanitizeName(file.name.replace(/\.tiff?$/i, ''));
      const jpeg = await tiffToJpeg(await file.arrayBuffer());
      if (jpeg) { await replaceImage(imagesDir, thumbnailsDir, id, `${id}.jpg`, jpeg); saved.push({ id, filename: `${id}.jpg` }); }
      else debugLog(`[TIFF] conversão falhou (sharp ausente?): ${file.name}`);
      continue;
    }
    let filename = sanitizeName(file.name);
    if (!filename.match(/\.(png|jpg|jpeg|gif|webp)$/i)) filename += '.png';
    const id = filename.replace(/\.(png|jpg|jpeg|gif|webp)$/i, '');
    await replaceImage(imagesDir, thumbnailsDir, id, filename, file);
    saved.push({ id, filename });
  }

  return Response.json({ message: 'Batch saved', saved }, { headers: corsHeaders });
}

/**
 * Comprime as imagens do livro (reduz largura + recodifica, mesmo nome e extensão). Substitui os ficheiros no disco — não há
 * volta atrás. Em série (bind mounts do Docker falham com escritas em paralelo) e com escrita atómica (.tmp + rename).
 */
export async function compressImages(req, isbn) {
  const body = await req.json().catch(() => ({}));
  const opts = compressOptions(body ?? {});
  if (opts.error) return Response.json({ error: opts.error }, { status: 400, headers: corsHeaders });
  const imagesDir = join(DATA_DIR, isbn, 'images');
  const thumbnailsDir = join(DATA_DIR, isbn, 'thumbnails');
  const files = existsSync(imagesDir) ? (await readdir(imagesDir)).filter(f => /\.(png|jpe?g|webp)$/i.test(f)) : [];
  let before = 0, after = 0, compressed = 0;
  const changed = [];
  for (const f of files) {
    const path = join(imagesDir, f);
    const input = Buffer.from(await Bun.file(path).arrayBuffer());
    before += input.length;
    const out = await compressImageBuffer(input, f.slice(f.lastIndexOf('.') + 1), opts);
    if (!out) { after += input.length; continue; }
    const tmp = `${path}.tmp`;
    await Bun.write(tmp, out.buffer);
    await rename(tmp, path);
    safeUnlink(join(thumbnailsDir, f));
    after += out.buffer.length;
    compressed++;
    changed.push({ filename: f, before: input.length, after: out.buffer.length });
  }
  return Response.json({ total: files.length, compressed, before, after, changed, ...opts }, { headers: corsHeaders });
}

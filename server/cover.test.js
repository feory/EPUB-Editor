// A capa fica em cover.jpg e o export declara-a image/jpeg: o servidor só aceita JPEG, verificado pelos bytes.
import { test, expect } from 'bun:test';
import { mkdirSync, existsSync, readdirSync } from 'fs';
import { join } from 'path';
import { DATA_DIR } from './config.js';
import { uid } from './test-helpers.js';
import sharp from 'sharp';
import { deleteCover, saveCover } from './routes/epub.js';
import { handleRequest } from './router.js';

const upload = (bytes, type) => {
  const fd = new FormData();
  fd.append('cover', new Blob([new Uint8Array(bytes)], { type }), 'cover.jpg');
  return new Request('http://x', { method: 'POST', body: fd });
};

test('JPEG é guardado; PNG (mesmo declarado image/jpeg) é recusado', async () => {
  const isbn = uid('isbn');
  mkdirSync(join(DATA_DIR, isbn), { recursive: true });
  const png = await saveCover(upload([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A], 'image/jpeg'), isbn);
  expect(png.status).toBe(400);
  expect(existsSync(join(DATA_DIR, isbn, 'cover.jpg'))).toBe(false);
  const jpeg = await saveCover(upload([0xFF, 0xD8, 0xFF, 0xE0, 0, 0x10], 'image/jpeg'), isbn);
  expect(jpeg.status).toBe(200);
  expect(existsSync(join(DATA_DIR, isbn, 'cover.jpg'))).toBe(true);
});

const jpeg = async (color, width = 1600) => new Uint8Array(await sharp({ create: { width, height: Math.round(width * 1.5), channels: 3, background: color } }).jpeg().toBuffer());
const get = (isbn, { thumb = false, headers = {} } = {}) => {
  const url = `http://x/api/ebooks/${isbn}/cover${thumb ? '?t=1&thumbnail=true' : ''}`;
  return handleRequest(new Request(url, { headers }));
};
const bytes = async (res) => Buffer.from(await res.arrayBuffer());

test('capa: miniatura de 400 px, guardada uma vez; o browser que já a tem recebe 304', async () => {
  const isbn = uid('isbn');
  mkdirSync(join(DATA_DIR, isbn), { recursive: true });
  await saveCover(upload(await jpeg('#c00'), 'image/jpeg'), isbn);

  const full = await get(isbn);
  expect((await sharp(await bytes(full)).metadata()).width).toBe(1600);
  expect((await get(isbn, { headers: { 'If-None-Match': full.headers.get('ETag') } })).status).toBe(304);

  const thumb = await get(isbn, { thumb: true });
  expect(await sharp(await bytes(thumb)).metadata()).toMatchObject({ width: 400, height: 600, format: 'jpeg' });
  expect((await get(isbn, { thumb: true, headers: { 'If-None-Match': thumb.headers.get('ETag') } })).status).toBe(304);
});

test('capa: trocar de capa troca a miniatura; remover tira as duas', async () => {
  const isbn = uid('isbn');
  mkdirSync(join(DATA_DIR, isbn), { recursive: true });
  const red = async () => (await sharp(await bytes(await get(isbn, { thumb: true }))).stats()).channels[0].mean;
  await saveCover(upload(await jpeg('#ff0000'), 'image/jpeg'), isbn);
  expect(await red()).toBeGreaterThan(200);
  await Bun.sleep(5);
  await saveCover(upload(await jpeg('#0000ff'), 'image/jpeg'), isbn);
  expect(await red()).toBeLessThan(50);

  deleteCover(isbn);
  expect((await get(isbn, { thumb: true })).status).toBe(404);
  expect(readdirSync(join(DATA_DIR, isbn))).toEqual([]);
});

test('capa: um ficheiro que o sharp não lê é servido como está, e vários pedidos juntos dão todos a miniatura', async () => {
  const isbn = uid('isbn');
  mkdirSync(join(DATA_DIR, isbn), { recursive: true });
  await saveCover(upload([0xFF, 0xD8, 0xFF, 0xE0, 0, 0x10], 'image/jpeg'), isbn);
  expect((await bytes(await get(isbn, { thumb: true }))).length).toBe(6);
  await Bun.sleep(5);
  await saveCover(upload(await jpeg('#0a0'), 'image/jpeg'), isbn);
  const all = await Promise.all(Array.from({ length: 8 }, async () => (await sharp(await bytes(await get(isbn, { thumb: true }))).metadata()).width));
  expect(all).toEqual(Array(8).fill(400));
  expect(readdirSync(join(DATA_DIR, isbn)).sort()).toEqual(['cover-thumb.jpg', 'cover.jpg']);
});

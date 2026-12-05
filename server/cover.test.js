// A capa fica em cover.jpg e o export declara-a image/jpeg: o servidor só aceita JPEG, verificado pelos bytes.
import { test, expect } from 'bun:test';
import { mkdirSync, existsSync } from 'fs';
import { join } from 'path';
import { DATA_DIR } from './config.js';
import { uid } from './test-helpers.js';
import { saveCover } from './routes/epub.js';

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

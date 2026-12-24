import { test, expect } from 'bun:test';
import { convertImage } from './routes/images.js';
import { languageTool } from './routes/maintenance.js';
import { post } from './test-helpers.js';

test('convertImage: um conversor pendurado é morto e conta como falha', async () => {
  const started = Date.now();
  expect(await convertImage(['sleep', '20'], 100)).toBe(false);
  expect(Date.now() - started).toBeLessThan(5000);
  expect(await convertImage(['true'])).toBe(true);
  expect(await convertImage(['false'])).toBe(false);
});

test('languageTool: um servidor que não responde dá 504 em vez de prender o pedido', async () => {
  const hanging = Bun.serve({ port: 0, fetch: () => new Promise(() => {}) });
  const original = process.env.LANGUAGETOOL_URL;
  process.env.LANGUAGETOOL_URL = `http://localhost:${hanging.port}`;
  try {
    expect((await languageTool(post({}), 100)).status).toBe(504);
  } finally {
    if (original === undefined) delete process.env.LANGUAGETOOL_URL; else process.env.LANGUAGETOOL_URL = original;
    hanging.stop(true);
  }
});

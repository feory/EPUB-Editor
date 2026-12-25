import { test, expect } from 'bun:test';
import { parseEpubcheck, createLimit, runValidator } from './routes/validation.js';

test('EPUBCheck que falha sem erros legíveis não dá o livro como válido', () => {
  expect(() => parseEpubcheck(1, 'Error: Invalid or corrupt jarfile x.jar')).toThrow('EPUBCheck falhou');
  expect(parseEpubcheck(1, 'ERROR(RSC-005): a\nWARNING(X): b').errors).toHaveLength(1);
  expect(parseEpubcheck(0, 'No errors or warnings detected.').errors).toHaveLength(0);
});

test('createLimit: no máximo 2 em simultâneo, e uma falha liberta o lugar', async () => {
  const limit = createLimit(2);
  let now = 0, peak = 0;
  const task = (fail) => limit(async () => {
    peak = Math.max(peak, ++now);
    await Bun.sleep(5);
    now--;
    if (fail) throw new Error('x');
  });
  await Promise.allSettled([task(true), task(), task(), task(), task()]);
  expect(peak).toBe(2);
});

test('runValidator: uma ferramenta pendurada é morta, e a espera pela vez conta para o limite', async () => {
  const started = Date.now();
  const runs = await Promise.all([1, 2, 3].map(() => runValidator(['sleep', '20'], 300)));
  expect(runs.every((r) => r.interrupted)).toBe(true);
  expect(Date.now() - started).toBeLessThan(5000);
  expect((await runValidator(['echo', 'ok'], 5000)).stdout).toBe('ok\n');
});

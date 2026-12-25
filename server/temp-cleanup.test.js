import { test, expect } from 'bun:test';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { cleanupTempDir } from './temp-cleanup.js';

test('limpeza de temporários: apaga ficheiros e pastas com mais de uma hora e deixa os recentes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'temp-cleanup-'));
  const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
  mkdirSync(join(dir, 'ace-reports', 'report_1'), { recursive: true });
  writeFileSync(join(dir, 'ace-reports', 'report_1', 'report.json'), '{}');
  for (const f of ['a.epub', 'z.epub', 'recente.epub']) writeFileSync(join(dir, f), 'x');
  for (const f of ['a.epub', 'ace-reports', 'z.epub']) utimesSync(join(dir, f), old, old);
  await cleanupTempDir(dir);
  expect(readdirSync(dir)).toEqual(['recente.epub']);
  rmSync(dir, { recursive: true });
  await cleanupTempDir(dir); // pasta inexistente: não rebenta
});

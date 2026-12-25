// Outro processo com a base presa por instantes (sqlite3, script de migração, reinício sobreposto) não pode fazer falhar as gravações.
import { test, expect } from 'bun:test';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

test('uma escrita espera que a base fique livre em vez de falhar logo', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'busy-test-'));
  const env = { PATH: process.env.PATH, EPUB_DB: join(dir, 't.db'), EPUB_DATA: dir, JWT_SECRET: 'x' };
  const code = `const { db, stmt } = await import(${JSON.stringify(join(import.meta.dir, 'database.js'))});
    const holder = new Worker('data:text/javascript,' + encodeURIComponent(\`
      import { Database } from 'bun:sqlite';
      const other = new Database(${JSON.stringify(join(dir, 't.db'))});
      other.run('BEGIN IMMEDIATE'); postMessage('presa');
      setTimeout(() => other.run('COMMIT'), 400);\`));
    await new Promise((r) => { holder.onmessage = r; });
    try { stmt.setSetting.run('a', 'b'); console.log('gravou'); } catch (err) { console.log(err.code); }
    process.exit(0);`;
  const proc = Bun.spawn([process.execPath, '-e', code], { cwd: dir, env, stderr: 'pipe' });
  expect((await new Response(proc.stdout).text()).trim().split('\n').pop()).toBe('gravou');
}, 10_000);

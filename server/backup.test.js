import { test, expect } from 'bun:test';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

// Processo à parte: o config.js lê as chaves do B2 ao ser importado, e o `rclone` é um falso que só regista as chamadas.
function run(failing, script) {
  const dir = mkdtempSync(join(tmpdir(), 'backup-test-'));
  const log = join(dir, 'calls.log');
  writeFileSync(log, '');
  writeFileSync(join(dir, 'rclone'), `#!/bin/sh\necho "$1" >> "${log}"\nsleep 0.05\necho "Transferred: ok" >&2\n[ "${failing}" = preso ] && [ "$1" = sync ] && [ $(grep -c sync "${log}") = 1 ] && sleep 20\n[ "$1" != "${failing}" ]\n`);
  chmodSync(join(dir, 'rclone'), 0o755);
  const code = `const { performBackup } = await import(${JSON.stringify(join(import.meta.dir, 'backup.js'))});
    const { db } = await import(${JSON.stringify(join(import.meta.dir, 'database.js'))});
    const attempt = (timeouts) => performBackup('manual', timeouts).then(() => 'ok', (e) => e.message);
    const results = ${script};
    console.log('RESULT' + JSON.stringify({ results, runs: db.query('SELECT status FROM backup_runs').all().map((r) => r.status) }));
    process.exit(0);`;
  const proc = Bun.spawnSync([process.execPath, '-e', code], {
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, EPUB_DB: ':memory:', EPUB_DATA: dir, JWT_SECRET: 'x', B2_KEY_ID: 'k', B2_APPLICATION_KEY: 'a', B2_BUCKET_NAME: 'b' },
  });
  const line = proc.stdout.toString().split('\n').find((l) => l.startsWith('RESULT'));
  if (!line) throw new Error(proc.stderr.toString());
  return { ...JSON.parse(line.slice(6)), calls: readFileSync(log, 'utf8').trim().split('\n') };
}

test('backup: a falha ao copiar data/ não impede a cópia da base de dados, e o erro fica registado', () => {
  const { results, runs, calls } = run('sync', '[await attempt()]');
  expect(calls).toEqual(['copyto', 'sync']);
  expect(results[0]).toContain('rclone sync falhou');
  expect(runs).toEqual(['error']);
});

test('backup: a falha da base de dados não impede a cópia de data/', () => {
  const { results, runs, calls } = run('copyto', '[await attempt()]');
  expect(calls).toEqual(['copyto', 'sync']);
  expect(results[0]).toContain('base de dados');
  expect(runs).toEqual(['error']);
});

test('backup: um segundo pedido em simultâneo é recusado; depois de acabar volta a poder correr', () => {
  const { results, runs } = run('nada', '[...await Promise.all([attempt(), attempt()]), await attempt()]');
  expect(results).toEqual(['ok', 'Já há um backup em curso.', 'ok']);
  expect(runs).toEqual(['success', 'success']);
});

test('backup: um rclone preso é interrompido no prazo, fica registado e o backup seguinte corre', () => {
  const started = Date.now();
  const { results, runs } = run('preso', '[await attempt({ database: 10000, data: 300 }), await attempt()]');
  expect(Date.now() - started).toBeLessThan(15_000);
  expect(results[0]).toContain('rclone sync interrompido');
  expect(results[1]).toBe('ok');
  expect(runs).toEqual(['error', 'success']);
});

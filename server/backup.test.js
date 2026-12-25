import { test, expect } from 'bun:test';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

// Processo à parte: o config.js lê as chaves do B2 ao ser importado, e o `rclone` é um falso que só regista as chamadas.
function run(failing, script) {
  const dir = mkdtempSync(join(tmpdir(), 'backup-test-'));
  const log = join(dir, 'calls.log');
  writeFileSync(log, '');
  writeFileSync(join(dir, 'rclone'), `#!/bin/sh\necho "$1" >> "${log}"\necho "2026/12/25 11:48:35 INFO  :     1.500 MiB / 8 MiB, 19%, 1.050 MiB/s, ETA 6s" >&2\nsleep 0.2\n[ "${failing}" = preso ] && [ "$1" = sync ] && [ $(grep -c sync "${log}") = 1 ] && sleep 20\n[ "$1" != "${failing}" ]\n`);
  chmodSync(join(dir, 'rclone'), 0o755);
  const code = `const { performBackup, backupProgress } = await import(${JSON.stringify(join(import.meta.dir, 'backup.js'))});
    const { db } = await import(${JSON.stringify(join(import.meta.dir, 'database.js'))});
    const attempt = (timeouts) => performBackup('manual', timeouts).then(() => 'ok', (e) => e.message);
    const results = ${script};
    console.log('RESULT' + JSON.stringify({ results, runs: db.query('SELECT status FROM backup_runs ORDER BY id').all().map((r) => r.status) }));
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

test('arranque: um backup que ficou "em curso" num servidor que reiniciou passa a interrompido; os outros não mudam', async () => {
  const { closeInterruptedRuns } = await import('./backup.js');
  const { db, stmt } = await import('./database.js');
  const done = stmt.startBackupRun.run('cron').lastInsertRowid;
  stmt.finishBackupRun.run('success', 'ok', done);
  const cut = stmt.startBackupRun.run('manual').lastInsertRowid;
  closeInterruptedRuns();
  const row = (id) => db.query('SELECT status, summary, finished_at FROM backup_runs WHERE id = ?').get(id);
  expect(row(done)).toMatchObject({ status: 'success', summary: 'ok' });
  expect(row(cut)).toMatchObject({ status: 'error', summary: expect.stringContaining('reiniciou') });
  expect(row(cut).finished_at).toBeTruthy();
});

test('progresso: disponível enquanto corre, limpo no fim', () => {
  const { results } = run('nada', '[await (async () => { const p = attempt(); for (let i = 0; i < 100 && !backupProgress(); i++) await Bun.sleep(20); const seen = backupProgress(); return [seen, await p, backupProgress()]; })()]');
  expect(results[0]).toEqual([{ done: '1.500 MiB', total: '8 MiB', percent: 19, speed: '1.050 MiB/s', eta: '6s' }, 'ok', null]);
});

test('backup: de uma falha guarda-se só o fim do registo, onde está o motivo, e sem credenciais', async () => {
  const { logTail } = await import('./backup.js');
  expect(logTail('erro curto\n')).toBe('erro curto');
  // a chave atravessa o ponto do corte: esconde-se antes de cortar
  const raw = `INFO  : livro.epub: Copied (new)\n`.repeat(50_000) + `Failed for ":b2,account=ID1,key=SEGREDO:x"\n`.repeat(200) + 'ERROR : Attempt 3/3 failed with 2 errors';
  const tail = logTail(raw);
  expect(tail.length).toBeLessThanOrEqual(4100);
  expect(tail).toStartWith('… (início cortado)\n');
  expect(tail).toEndWith('failed with 2 errors');
  expect(tail).not.toContain('SEGREDO');
});

test('hideKeys: as credenciais do B2 não passam para o registo', async () => {
  const { hideKeys } = await import('./backup.js');
  expect(hideKeys('Failed for ":b2,account=ID1,key=SEGREDO:bucket/data": x')).toBe('Failed for ":b2,account=…,key=…:bucket/data": x');
});

test('parseProgress: a última linha conta; sem percentagem não há progresso', async () => {
  const { parseProgress } = await import('./backup.js');
  expect(parseProgress('INFO : 1 B / 9 B, 11%, 0 B/s, ETA -\nINFO : 1.2 GiB / 3 GiB, 40%, 2 MiB/s, ETA 15m2s (xfr#3/9)\n')).toEqual({ done: '1.2 GiB', total: '3 GiB', percent: 40, speed: '2 MiB/s', eta: '15m2s' });
  expect(parseProgress('INFO :           0 B / 0 B, -, 0 B/s, ETA -')).toBeFalsy();
  expect(parseProgress('INFO  : livro.epub: Copied (new)')).toBeFalsy();
});

// Mirror para o B2 (rclone sync) + agendamento — módulo à parte de routes/maintenance.js
// (que fica só com handlers HTTP finos) para setBackupSchedule poder chamar rescheduleBackup()
// sem import circular (maintenance.js → backup.js, nunca o inverso).
import { mkdirSync, rmSync } from 'fs';
import { join } from 'path';
import { db, stmt } from './database.js';
import { DATA_DIR, TEMP_DIR } from './config.js';
import { b2Configured, b2RcloneRemote } from './b2-client.js';
import { runTool } from './run-tool.js';
import { createScheduler } from './scheduled-cleanup.js';

const DEFAULT_SCHEDULE = '0 3 * * *'; // 03:00 diariamente — usado sem valor guardado, ou valor inválido

// Prazos largos (o primeiro envio pode levar horas); sem eles um rclone preso deixava `running` ligado e recusava todos os backups seguintes.
const TIMEOUTS = { database: 60 * 60_000, data: 12 * 60 * 60_000 };

async function rclone(args, label, timeoutMs) {
  const { exitCode, stderr, interrupted } = await runTool(['rclone', ...args], timeoutMs);
  if (interrupted) throw new Error(`${label} interrompido antes de acabar (limite de ${Math.round(timeoutMs / 60_000)} min): ${stderr}`);
  if (exitCode !== 0) throw new Error(`${label} falhou (${exitCode}): ${stderr}`);
  return stderr;
}

// Mirror de data/ inteira (todos os livros: ativos, Reciclagem, histórico, relatórios ACE)
// para "<bucket>/data" no B2, via `rclone sync` — só transfere o que mudou desde a última
// corrida (ao contrário de um tar.gz novo de cada vez). `sync` apaga no B2 o que já não existe
// localmente (livro purgado, history/ rodado) para ficar espelho fiel; isto é seguro aqui
// porque o bucket não tem lifecycle rule nenhuma (verificado via b2_list_buckets) — o B2
// mantém TODAS as versões antigas por omissão, portanto um "delete" do sync não perde nada,
// só deixa de ser a versão corrente (recuperável por b2_list_file_versions se precisar).
// Partilhado pelo botão manual (runBackup, exige admin) e pelo agendamento (source='cron').
// A base de dados (utilizadores, registo dos livros, partilhas, comentários, definições) fica fora de data/: sem isto, repor o
// B2 dava só pastas órfãs. VACUUM INTO tira uma cópia consistente com a BD em uso; vai para "<bucket>/db/ebooks.db".
async function backupDatabase(timeoutMs) {
  const tmp = join(TEMP_DIR, `ebooks-backup-${Date.now()}.db`);
  mkdirSync(TEMP_DIR, { recursive: true });
  try {
    db.run('VACUUM INTO ?', [tmp]);
    await rclone(['copyto', tmp, b2RcloneRemote('db/ebooks.db')], 'rclone copyto (base de dados)', timeoutMs);
  } finally {
    rmSync(tmp, { force: true });
  }
}

async function syncData(timeoutMs) {
  const stderr = await rclone(['sync', DATA_DIR, b2RcloneRemote('data'), '--fast-list', '-v', '--stats-one-line'], 'rclone sync', timeoutMs);
  // --stats-one-line escreve 1 linha de resumo (Transferred/Checks/Deleted/...) em cada tick +
  // no fim — a última linha não-vazia do stderr é sempre essa.
  return stderr.trim().split('\n').filter(Boolean).pop() ?? 'sem resumo';
}

let running = false; // um processo só: o botão manual e o cron nunca correm dois mirrors ao mesmo tempo

export async function performBackup(source = 'manual', timeouts = TIMEOUTS) {
  if (!b2Configured()) throw new Error('B2 não configurado (B2_KEY_ID/B2_APPLICATION_KEY/B2_BUCKET_NAME em falta no .env).');
  if (running) throw new Error('Já há um backup em curso.');
  running = true;
  try {
    const runId = stmt.startBackupRun.run(source).lastInsertRowid;
    // A BD primeiro (pequena e a mais difícil de refazer) e cada cópia por si: um ficheiro de data/ que mude a meio do sync
    // não pode deixar a BD sem backup, nem o contrário.
    const errors = [];
    const attempt = (copy) => copy().catch((err) => { errors.push(err.message); });
    await attempt(() => backupDatabase(timeouts.database));
    const summary = await attempt(() => syncData(timeouts.data));
    if (errors.length) {
      const message = errors.join('\n');
      stmt.finishBackupRun.run('error', message, runId);
      throw new Error(message);
    }
    stmt.finishBackupRun.run('success', summary, runId);
    return { summary };
  } finally {
    running = false;
  }
}

// Corre performBackup e regista sucesso/erro nos logs do servidor — partilhado pelo botão
// manual (runBackup, maintenance.js) e pelo disparo do cron abaixo, mesma mensagem nos dois.
export async function runAndLog(source) {
  try {
    const r = await performBackup(source);
    console.log(`💾 [Mirror B2] ${r.summary}`);
  } catch (err) {
    console.error('💾 [Mirror B2] falhou:', err.message);
  }
}

// Sem B2 não se agenda nada: as variáveis só mudam com um reinício do servidor.
const scheduler = createScheduler('backup_schedule', DEFAULT_SCHEDULE, '💾 [Mirror B2]', () => runAndLog('cron'));

export function startBackupScheduler() { if (b2Configured()) scheduler.start(); }
export function rescheduleBackup() { startBackupScheduler(); } // chamado por setBackupSchedule (maintenance.js) depois de guardar
export function stopBackupScheduler() { scheduler.stop(); }

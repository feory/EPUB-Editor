// Limpeza automática de histórico + purga da Reciclagem, com horário configurável (separador
// Sistema do Painel) — módulo à parte de routes/maintenance.js (mesma razão do backup.js: os
// handlers HTTP de lá chamam reschedule() daqui depois de guardar, sem import circular).
import { existsSync } from 'fs';
import { readdir, unlink, stat } from 'fs/promises';
import { join } from 'path';
import { stmt, purgeOldTrash } from './database.js';
import { DATA_DIR } from './config.js';
import { nextRun, runAt } from './cron-schedule.js';
import { readLabels, dropMissingLabels } from './history-labels.js';
import { filesInUseSince, dropMissingFiles } from './ai-changes.js';
import { isAiVersionLabel } from '../shared/ai-contract.js';

const CLEANUP_RETENTION_DEFAULT = 7;
const TRASH_RETENTION_DEFAULT = 30;
export const CLEANUP_SCHEDULE_DEFAULT = '0 2 * * *';
export const TRASH_SCHEDULE_DEFAULT = '30 2 * * *'; // desfasado da limpeza de histórico (mesmo tick evitado, sem necessidade real de correr em simultâneo)

function scheduleString(key, fallback) {
  const row = stmt.getSetting.get(key);
  return row?.value?.trim() || fallback;
}
export function cleanupSchedule() { return scheduleString('cleanup_schedule', CLEANUP_SCHEDULE_DEFAULT); }
export function trashSchedule() { return scheduleString('trash_schedule', TRASH_SCHEDULE_DEFAULT); }

function settingNumber(key, fallback) {
  const row = stmt.getSetting.get(key);
  const n = Number(row?.value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function cleanupRetentionDays() { return settingNumber('cleanup_retention_days', CLEANUP_RETENTION_DEFAULT); }
export function trashRetentionDays() { return settingNumber('trash_retention_days', TRASH_RETENTION_DEFAULT); }

// Apaga, dentro de `dir`, os ficheiros que passam `filter` e têm mais de `limit` (mtime) —
// preservando SEMPRE o mais recente e os de `keep` (nomes de ficheiro). Devolve { count, bytes } apagados.
// O mais recente é o de maior NOME (data ISO), como a app o escolhe ao abrir: a mtime muda com o rename do ISBN.
// Um `.tmp` (gravação interrompida) nunca conta como mais recente. `dropNewest`: nem o mais recente fica (há outro ficheiro atual).
export async function purgeOldExceptNewest(dir, filter, limit, keep = new Set(), dropNewest = false) {
  if (!existsSync(dir)) return { count: 0, bytes: 0 };
  const files = (await readdir(dir)).filter(filter);
  const newest = dropNewest ? null : files.filter(f => !f.endsWith('.tmp')).sort().pop();
  let count = 0, bytes = 0;
  for (const f of files) {
    if (f === newest || keep.has(f)) continue; // o mais recente e as versões marcadas ficam
    const p = join(dir, f);
    const st = await stat(p);
    if (st.mtimeMs < limit) { bytes += st.size; await unlink(p); count++; }
  }
  return { count, bytes };
}

// Núcleo puro (sem Response/auth) — partilhado pelo botão manual (cleanupHistory, em
// routes/maintenance.js) e pelo disparo agendado (performHistoryCleanup abaixo).
export async function runHistoryCleanup(retentionDays) {
  const limit = Date.now() - retentionDays * 24 * 3600 * 1000;
  let count = 0;
  let totalBytes = 0;
  const failed = []; // um ficheiro que não se deixa ler ou apagar não pode parar a limpeza dos outros livros
  const isbns = await readdir(DATA_DIR);
  for (const isbn of isbns) {
    try {
      // Ficam as versões marcadas pelo utilizador e as que a IA ainda pode reverter dentro do prazo; as outras da IA saem.
      const labels = readLabels(isbn);
      const marked = Object.keys(labels).filter(f => !isAiVersionLabel(labels[f]));
      const keep = new Set([...marked, ...filesInUseSince(isbn, limit)]);
      const historyDir = join(DATA_DIR, isbn, 'history');
      for (const filter of [f => f.startsWith('content_'), f => f.startsWith('style_') && isAiVersionLabel(labels[f])]) {
        const history = await purgeOldExceptNewest(historyDir, filter, limit, keep);
        count += history.count; totalBytes += history.bytes;
      }
      dropMissingLabels(isbn);
      dropMissingFiles(isbn);
      // Versões do EPUB exportado (Epub/ebook_<data>.epub): fora do prazo saem todas, também a mais recente — fica sempre o
      // `<isbn>.epub`, que é a exportação atual. Se ele faltar, fica a versão mais recente.
      const epubDir = join(DATA_DIR, isbn, 'Epub');
      const epubs = await purgeOldExceptNewest(
        epubDir, f => f.startsWith('ebook_') && f.endsWith('.epub'), limit, new Set(), existsSync(join(epubDir, `${isbn}.epub`)));
      count += epubs.count; totalBytes += epubs.bytes;
    } catch (err) {
      failed.push(isbn);
      console.error(`🧹 [Limpeza] ${isbn} falhou:`, err.message);
    }
  }
  return { count, sizeSavedMB: (totalBytes / 1024 / 1024).toFixed(2), failed };
}

async function performHistoryCleanup() {
  try {
    const { count, sizeSavedMB, failed } = await runHistoryCleanup(cleanupRetentionDays());
    stmt.setSetting.run('cleanup_last_run', JSON.stringify({ at: new Date().toISOString(), status: 'success', deletedCount: count, sizeSavedMB, failedBooks: failed.length }));
    if (count > 0) console.log(`🧹 [Limpeza automática] ${count} ficheiros removidos (${sizeSavedMB} MB)`);
  } catch (err) {
    stmt.setSetting.run('cleanup_last_run', JSON.stringify({ at: new Date().toISOString(), status: 'error', error: err.message }));
    console.error('🧹 [Limpeza automática] falhou:', err.message);
  }
}

async function performTrashPurge() {
  try {
    const count = purgeOldTrash(trashRetentionDays());
    stmt.setSetting.run('trash_purge_last_run', JSON.stringify({ at: new Date().toISOString(), status: 'success', deletedCount: count }));
  } catch (err) {
    stmt.setSetting.run('trash_purge_last_run', JSON.stringify({ at: new Date().toISOString(), status: 'error', error: err.message }));
    console.error('🗑️ [Purga Reciclagem] falhou:', err.message);
  }
}

// Fábrica de agendador cron (setTimeout, relê o horário guardado a cada disparo — uma
// alteração a meio do intervalo é sempre aplicada na hora, nunca só na volta seguinte).
// Usado aqui por history-cleanup e trash-purge e pelo backup (server/backup.js), cada um com a sua settings key + default + tarefa.
export function createScheduler(settingsKey, defaultCron, label, taskFn) {
  let cancel = () => {};
  function schedule() {
    cancel();
    const row = stmt.getSetting.get(settingsKey);
    const expr = row?.value?.trim() || defaultCron;
    let when;
    try {
      when = nextRun(expr);
    } catch (err) {
      console.error(`${label} agendamento "${expr}" inválido (${err.message}), a usar default "${defaultCron}"`);
      when = nextRun(defaultCron);
    }
    console.log(`${label} próxima corrida agendada: ${when.toLocaleString('pt-PT')}`);
    cancel = runAt(when, async () => {
      await taskFn();
      schedule(); // reagenda a seguir
    });
  }
  return { start: schedule, reschedule: schedule, stop: () => cancel() };
}

const cleanupScheduler = createScheduler('cleanup_schedule', CLEANUP_SCHEDULE_DEFAULT, '🧹 [Limpeza automática]', performHistoryCleanup);
const trashScheduler = createScheduler('trash_schedule', TRASH_SCHEDULE_DEFAULT, '🗑️ [Purga Reciclagem]', performTrashPurge);

export function startScheduledCleanup() { cleanupScheduler.start(); trashScheduler.start(); }
export function rescheduleCleanup() { cleanupScheduler.reschedule(); }
export function rescheduleTrashPurge() { trashScheduler.reschedule(); }
export function stopScheduledCleanup() { cleanupScheduler.stop(); trashScheduler.stop(); }

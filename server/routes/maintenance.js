import { existsSync, mkdirSync } from 'fs';
import { readdir, unlink, stat, rm } from 'fs/promises';
import { requireAdmin } from '../middleware/auth.js';
import { join } from 'path';
import { corsHeaders, safeSegment } from '../response.js';
import { DATA_DIR, EPUBCHECK_JAR } from '../config.js';
import { debugLog } from '../log.js';
import { stmt } from '../database.js';
import { b2Configured } from '../b2-client.js';
import { runAndLog, rescheduleBackup } from '../backup.js';
import { parseCron } from '../cron-schedule.js';
import * as presence from '../presence.js';
import pkg from '../../package.json' with { type: 'json' };
import {
  runHistoryCleanup, cleanupRetentionDays, cleanupSchedule, rescheduleCleanup,
  trashRetentionDays, trashSchedule, rescheduleTrashPurge,
} from '../scheduled-cleanup.js';

function readLastRun(key) {
  const row = stmt.getSetting.get(key);
  return row?.value ? JSON.parse(row.value) : null;
}

// Botão manual "Limpar agora" (separador Sistema) — a corrida agendada é a automática
// (scheduled-cleanup.js); esta não toca em `cleanup_last_run` para "Última execução
// automática" no Painel não ficar enganadora quanto ao que a acionou.
export async function cleanupHistory(user) {
  const adminErr = requireAdmin(user);
  if (adminErr) return adminErr;
  const { count, sizeSavedMB } = await runHistoryCleanup(cleanupRetentionDays());
  return Response.json({ message: 'Cleanup done', deletedCount: count, sizeSavedMB }, { headers: corsHeaders });
}

export async function getCleanupSettings(user) {
  const adminErr = requireAdmin(user);
  if (adminErr) return adminErr;
  return Response.json({
    retentionDays: cleanupRetentionDays(),
    schedule: cleanupSchedule(),
    lastRun: readLastRun('cleanup_last_run'),
  }, { headers: corsHeaders });
}

export async function setCleanupSettings(req, user) {
  const adminErr = requireAdmin(user);
  if (adminErr) return adminErr;
  const { retentionDays, schedule } = await req.json();
  const n = Number(retentionDays);
  if (!Number.isFinite(n) || n < 1 || n > 365) {
    return Response.json({ error: 'retentionDays tem de ser um número entre 1 e 365.' }, { status: 400, headers: corsHeaders });
  }
  if (schedule?.trim()) {
    try { parseCron(schedule); } catch (err) {
      return Response.json({ error: `Cron inválido: ${err.message}` }, { status: 400, headers: corsHeaders });
    }
  }
  stmt.setSetting.run('cleanup_retention_days', String(Math.round(n)));
  stmt.setSetting.run('cleanup_schedule', schedule ?? '');
  rescheduleCleanup();
  return Response.json({ retentionDays: Math.round(n), schedule: cleanupSchedule() }, { headers: corsHeaders });
}

export async function getTrashSettings(user) {
  const adminErr = requireAdmin(user);
  if (adminErr) return adminErr;
  return Response.json({
    retentionDays: trashRetentionDays(),
    schedule: trashSchedule(),
    lastRun: readLastRun('trash_purge_last_run'),
  }, { headers: corsHeaders });
}

export async function setTrashSettings(req, user) {
  const adminErr = requireAdmin(user);
  if (adminErr) return adminErr;
  const { retentionDays, schedule } = await req.json();
  const n = Number(retentionDays);
  if (!Number.isFinite(n) || n < 1 || n > 365) {
    return Response.json({ error: 'retentionDays tem de ser um número entre 1 e 365.' }, { status: 400, headers: corsHeaders });
  }
  if (schedule?.trim()) {
    try { parseCron(schedule); } catch (err) {
      return Response.json({ error: `Cron inválido: ${err.message}` }, { status: 400, headers: corsHeaders });
    }
  }
  stmt.setSetting.run('trash_retention_days', String(Math.round(n)));
  stmt.setSetting.run('trash_schedule', schedule ?? '');
  rescheduleTrashPurge();
  return Response.json({ retentionDays: Math.round(n), schedule: trashSchedule() }, { headers: corsHeaders });
}

// Soma recursiva de bytes de uma pasta (não existia utilitário nenhum no código — mesmo
// idioma do purgeOldExceptNewest acima: guarda existsSync, readdir, stat por entrada).
async function dirSizeBytes(dir) {
  if (!existsSync(dir)) return 0;
  const entries = await readdir(dir, { withFileTypes: true });
  const sizes = await Promise.all(entries.map(entry => {
    const p = join(dir, entry.name);
    return entry.isDirectory() ? dirSizeBytes(p) : stat(p).then(st => st.size);
  }));
  return sizes.reduce((a, b) => a + b, 0);
}

// Divisão por categoria de um livro: Epub (versões exportadas), history (saves), images,
// thumbnails, ace-reports (validação de acessibilidade — nunca purgado por nada), e misc
// (print.pdf + cover.jpg + style.css, ficheiros soltos na raiz da pasta do isbn).
async function isbnUsage(isbn) {
  const dir = join(DATA_DIR, isbn);
  const [epub, history, images, thumbnails, aceReports] = await Promise.all([
    dirSizeBytes(join(dir, 'Epub')),
    dirSizeBytes(join(dir, 'history')),
    dirSizeBytes(join(dir, 'images')),
    dirSizeBytes(join(dir, 'thumbnails')),
    dirSizeBytes(join(dir, 'ace-reports')),
  ]);
  let misc = 0;
  for (const f of ['print.pdf', 'cover.jpg', 'style.css']) {
    const p = join(dir, f);
    if (existsSync(p)) misc += (await stat(p)).size;
  }
  return { epub, history, images, thumbnails, aceReports, misc, total: epub + history + images + thumbnails + aceReports + misc };
}

export async function diskUsage(user) {
  const adminErr = requireAdmin(user);
  if (adminErr) return adminErr;

  const byIsbn = new Map([...stmt.listEbooks.all(), ...stmt.listTrash.all()].map(e => [e.ebook_isbn, e]));
  const emailById = new Map(stmt.listBasicUsers.all().map(u => [u.id, u.email]));
  const diskIsbns = existsSync(DATA_DIR) ? await readdir(DATA_DIR) : [];

  // Pastas independentes entre si — varridas em paralelo (cada isbnUsage já paraleliza as
  // suas próprias categorias por dentro).
  const results = (await Promise.all(diskIsbns.map(async (isbn) => {
    const dirStat = await stat(join(DATA_DIR, isbn));
    if (!dirStat.isDirectory()) return null;
    const ebook = byIsbn.get(isbn);
    return {
      isbn, title: ebook?.title ?? null, author: ebook?.author ?? null,
      creator: emailById.get(ebook?.user_id) ?? null,
      // pasta em disco sem registo na BD (nem ativo, nem reciclagem) — só reporta, não apaga.
      status: ebook?.deleted_at ? 'trashed' : ebook ? 'active' : 'orphaned',
      deletedAt: ebook?.deleted_at ?? null,
      ...(await isbnUsage(isbn)),
    };
  }))).filter(Boolean);

  const bucket = (status) => results.filter(r => r.status === status).sort((a, b) => b.total - a.total);
  const sum = (list, key) => list.reduce((s, r) => s + r[key], 0);
  const toBucketJson = (list) => ({
    count: list.length, totalBytes: sum(list, 'total'),
    categoryTotals: {
      epub: sum(list, 'epub'), history: sum(list, 'history'), images: sum(list, 'images'),
      thumbnails: sum(list, 'thumbnails'), aceReports: sum(list, 'aceReports'), misc: sum(list, 'misc'),
    },
    books: list,
  });

  const active = bucket('active'), trash = bucket('trashed'), orphaned = bucket('orphaned');
  return Response.json({
    generatedAt: new Date().toISOString(),
    active: toBucketJson(active),
    trash: toBucketJson(trash),
    orphaned: { count: orphaned.length, totalBytes: sum(orphaned, 'total'), books: orphaned },
    grandTotalBytes: sum(results, 'total'),
  }, { headers: corsHeaders });
}

// Apaga do disco uma pasta ISBN "órfã" (sem registo na BD, nem ativo nem Reciclagem — ver
// diskUsage). Confere de novo aqui, no servidor, que não há registo nenhum antes de apagar
// (nunca confiar só no status que veio do diskUsage do cliente — evita apagar um livro real
// por uma corrida entre o load da lista e o clique).
export async function purgeOrphan(user, isbn) {
  const adminErr = requireAdmin(user);
  if (adminErr) return adminErr;
  if (!safeSegment(isbn)) return Response.json({ error: 'Invalid isbn' }, { status: 400, headers: corsHeaders });
  if (stmt.getEbook.get(isbn)) {
    return Response.json({ error: 'Este ISBN tem registo na base de dados — não é uma pasta órfã.' }, { status: 400, headers: corsHeaders });
  }
  const dir = join(DATA_DIR, isbn);
  if (!existsSync(dir)) return Response.json({ error: 'Pasta não encontrada.' }, { status: 404, headers: corsHeaders });
  await rm(dir, { recursive: true, force: true });
  debugLog(`🗑️ [Órfã] ${isbn} apagada`);
  return Response.json({ message: 'Pasta apagada.' }, { headers: corsHeaders });
}

// "Quem está a editar agora" (Painel) — snapshot da presença ativa (server/presence.js) com
// título por isbn (mesmo mapa da diskUsage) e minutos decorridos calculados aqui, no momento
// do pedido (evita problemas de relógio entre servidor/cliente).
export async function getPresence(user) {
  const adminErr = requireAdmin(user);
  if (adminErr) return adminErr;
  const byIsbn = new Map([...stmt.listEbooks.all(), ...stmt.listTrash.all()].map(e => [e.ebook_isbn, e]));
  const now = Date.now();
  const data = presence.listAll().map(p => ({
    isbn: p.isbn,
    title: byIsbn.get(p.isbn)?.title ?? null,
    holderEmail: p.holderEmail,
    minutesAgo: Math.floor((now - p.since) / 60_000),
    others: p.others,
  }));
  return Response.json({ data }, { headers: corsHeaders });
}

export async function migrateEpubs(user) {
  const adminErr = requireAdmin(user);
  if (adminErr) return adminErr;
  let migratedCount = 0;
  const errors = [];
  try {
    for (const isbn of await readdir(DATA_DIR)) {
      const ebookDir = join(DATA_DIR, isbn);
      if (!(await stat(ebookDir)).isDirectory()) continue;
      const allFiles = await readdir(ebookDir);
      const files = [];
      for (const f of allFiles) {
        if (f.endsWith('.epub') && (await stat(join(ebookDir, f))).isFile()) files.push(f);
      }
      if (files.length === 0) continue;
      const epubDir = join(ebookDir, 'Epub');
      if (!existsSync(epubDir)) mkdirSync(epubDir, { recursive: true });
      for (const file of files) {
        try {
          const oldPath = join(ebookDir, file);
          const newPath = join(epubDir, file);
          await Bun.write(newPath, Bun.file(oldPath));
          await unlink(oldPath);
          migratedCount++;
          debugLog(`Migrated: ${isbn}/${file}`);
        } catch (err) {
          errors.push(`${isbn}/${file}: ${err.message}`);
        }
      }
    }
    return Response.json({
      success: true, message: 'Migration completed', migratedCount,
      ...(errors.length ? { errors } : {}),
    }, { headers: corsHeaders });
  } catch (err) {
    return Response.json({ success: false, error: err.message, migratedCount, errors }, { status: 500, headers: corsHeaders });
  }
}

export async function getBackupLog(user) {
  const adminErr = requireAdmin(user);
  if (adminErr) return adminErr;
  return Response.json({ data: stmt.listBackupRuns.all() }, { headers: corsHeaders });
}

// Horário do cron de backup (separador Backup do Painel) — aplicado de imediato ao
// agendamento real via rescheduleBackup() (server/backup.js), sem esperar pela corrida atual.
export async function getBackupSchedule(user) {
  const adminErr = requireAdmin(user);
  if (adminErr) return adminErr;
  const row = stmt.getSetting.get('backup_schedule');
  return Response.json({ schedule: row?.value ?? '' }, { headers: corsHeaders });
}

export async function setBackupSchedule(req, user) {
  const adminErr = requireAdmin(user);
  if (adminErr) return adminErr;
  const { schedule } = await req.json();
  if (typeof schedule !== 'string') return Response.json({ error: 'Invalid schedule' }, { status: 400, headers: corsHeaders });
  if (schedule.trim()) {
    try { parseCron(schedule); } catch (err) {
      return Response.json({ error: `Cron inválido: ${err.message}` }, { status: 400, headers: corsHeaders });
    }
  }
  stmt.setSetting.run('backup_schedule', schedule);
  rescheduleBackup();
  return Response.json({ schedule }, { headers: corsHeaders });
}

// Dispara e não espera: uma sincronização pode levar minutos (testado: ~5min só para 86MB,
// muitos ficheiros pequenos — overhead da API do B2 por ficheiro, não largura de banda), bem
// acima do idleTimeout máximo que o Bun aceita (255s) para aguentar synchronamente numa
// request HTTP. O resultado fica só nos logs do servidor (mesmo padrão do cron diário,
// server/index.js) — sem isto, o botão do Painel rebentava em timeout na 1ª sincronização.
export async function runBackup(user) {
  const adminErr = requireAdmin(user);
  if (adminErr) return adminErr;
  if (!b2Configured()) {
    return Response.json({ error: 'B2 não configurado (B2_KEY_ID/B2_APPLICATION_KEY/B2_BUCKET_NAME em falta no .env).' }, { status: 400, headers: corsHeaders });
  }
  runAndLog('manual');
  return Response.json({ message: 'Mirror iniciado em background — confere os logs do servidor quando terminar.' }, { headers: corsHeaders });
}

// A versão só muda com um deploy, e o /api/health é público: um Java por pedido deixava qualquer um encher a memória.
// Guarda-se a promessa (pedidos em simultâneo partilham o mesmo Java); uma falha não se guarda.
let epubcheckVersion = null;
function readEpubcheckVersion() {
  epubcheckVersion ??= (async () => {
    try {
      const proc = Bun.spawn(["java", "-jar", EPUBCHECK_JAR, "--version"], { stdout: "pipe", stderr: "pipe" });
      const version = await Bun.readableStreamToText(proc.stdout);
      await proc.exited;
      if (proc.exitCode === 0) return version.trim();
    } catch {}
    epubcheckVersion = null;
    return "not installed";
  })();
  return epubcheckVersion;
}

export async function healthCheck() {
  const epubcheckStatus = await readEpubcheckVersion();
  return Response.json({
    status: "ok",
    version: pkg.version,
    runtime: "Bun " + Bun.version,
    uptime: process.uptime(),
    memory: process.memoryUsage(),
    deps: { epubcheck: epubcheckStatus },
  }, { headers: corsHeaders });
}

// Disponibilidade do LanguageTool (o cliente esconde a Revisão Gramatical se estiver em baixo).
export async function languageToolStatus() {
  const ltBase = (process.env.LANGUAGETOOL_URL || "https://api.languagetool.org").replace(/\/$/, "");
  let available = false;
  try {
    available = (await fetch(`${ltBase}/v2/languages`, { signal: AbortSignal.timeout(3000) })).ok;
  } catch { /* indisponível */ }
  return new Response(JSON.stringify({ available }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

export async function languageTool(req) {
  const ltBase = (process.env.LANGUAGETOOL_URL || "https://api.languagetool.org").replace(/\/$/, "");
  const body = await req.text();
  const ltResp = await fetch(`${ltBase}/v2/check`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = await ltResp.text();
  return new Response(data, {
    status: ltResp.status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

import { existsSync, mkdirSync } from 'fs';
import { PORT, DATA_DIR, TEMP_DIR, ADMIN_EMAIL, ADMIN_PASSWORD } from './config.js';
import { db, stmt, migrateGrammarToDb } from './database.js';
import { seedAdmin } from './seed-admin.js';
import { cleanupTempDir } from './temp-cleanup.js';
import { handleRequest } from './router.js';
import { purgeRateLimitStore } from './middleware/rateLimit.js';
import { closeInterruptedRuns, startBackupScheduler, stopBackupScheduler } from './backup.js';
import { startScheduledCleanup, stopScheduledCleanup } from './scheduled-cleanup.js';

if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR);
if (!existsSync(TEMP_DIR)) mkdirSync(TEMP_DIR);

cleanupTempDir();
const cleanupInterval = setInterval(() => {
  cleanupTempDir();
  stmt.purgeExpiredTokens.run();
  purgeRateLimitStore();
}, 30 * 60 * 1000);

migrateGrammarToDb();

// Mirror para o B2 (rclone sync) segundo o horário guardado (separador Backup do Painel,
// backup_schedule em settings — default "0 3 * * *" sem valor guardado) — ver server/backup.js.
closeInterruptedRuns();
startBackupScheduler();
// Limpeza automática de histórico + purga da Reciclagem, horário configurável (separador
// Sistema do Painel, defaults "0 4 * * *"/"30 4 * * *") — ver server/scheduled-cleanup.js.
startScheduledCleanup();

const adminId = await seedAdmin(ADMIN_EMAIL, ADMIN_PASSWORD);
if (adminId) {
  db.run('UPDATE ebooks SET user_id = ? WHERE user_id IS NULL', [adminId]);
}

export const server = Bun.serve({
  port: PORT,
  // Default (128M) é curto para o upload em lote de imagens do import IDML — livros com
  // Links/ de alta resolução podem ultrapassar isso numa só request de /images/batch.
  maxRequestBodySize: 500 * 1024 * 1024,
  // Por omissão o Bun corta ao fim de 10 s sem tráfego: texto alternativo, validação e imagens demoram mais. 255 é o máximo.
  idleTimeout: 255,
  fetch: handleRequest,
});

console.log(`Server running at http://localhost:${server.port}`);

const SHUTDOWN_WAIT = 8000; // o Docker mata o processo aos 10 s
let stopping = false;
async function shutdown(signal) {
  if (stopping) return; // o terminal e o `bun run` mandam o sinal duas vezes
  stopping = true;
  console.log(`\n${signal} received. Shutting down gracefully...`);
  clearInterval(cleanupInterval);
  stopBackupScheduler();
  stopScheduledCleanup();
  console.log('→ Cleanup interval cleared');
  // Deixa de aceitar ligações e espera pelos pedidos em curso (uma gravação, uma importação).
  await Promise.race([server.stop(), Bun.sleep(SHUTDOWN_WAIT)]);
  console.log('→ Server stopped');
  db.close();
  console.log('→ Database connection closed');
  cleanupTempDir();
  console.log('→ Temp directory cleaned');
  console.log('Goodbye!');
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

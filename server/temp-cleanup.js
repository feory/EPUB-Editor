import { readdir, rm, stat } from 'fs/promises';
import { join } from 'path';
import { TEMP_DIR } from './config.js';

export async function cleanupTempDir(dir = TEMP_DIR) {
  const maxAge = 60 * 60 * 1000;
  const now = Date.now();
  let cleaned = 0;
  for (const file of await readdir(dir).catch(() => [])) {
    const filePath = join(dir, file);
    try { // por entrada: uma que não se consiga apagar não trava as seguintes
      if (now - (await stat(filePath)).mtimeMs <= maxAge) continue;
      await rm(filePath, { recursive: true, force: true }); // há pastas (ace-reports)
      cleaned++;
    } catch (err) {
      if (err.code !== 'ENOENT') console.warn(`[temp] não foi possível apagar ${file}:`, err.message);
    }
  }
  if (cleaned > 0) console.log(`Cleaned ${cleaned} orphaned temp files`);
}

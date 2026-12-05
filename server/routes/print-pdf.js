import { existsSync, mkdirSync, renameSync } from 'fs';
import { join } from 'path';
import { corsHeaders, handleGetFile } from '../response.js';
import { DATA_DIR } from '../config.js';

export async function getPrintPdf(isbn) {
  const path = join(DATA_DIR, isbn, 'print.pdf');
  return handleGetFile(path, corsHeaders);
}

export async function savePrintPdf(req, isbn) {
  const dir = join(DATA_DIR, isbn);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const blob = await req.blob(); // o limite (150 MB) é o da rota, verificado antes de ler (ebook-routes.js)
  const path = join(dir, 'print.pdf');
  await Bun.write(`${path}.tmp`, blob); // .tmp + rename: um restart a meio não deixa um PDF cortado no lugar do bom
  renameSync(`${path}.tmp`, path);
  return Response.json({ message: 'PDF saved' }, { headers: corsHeaders });
}

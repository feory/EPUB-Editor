// Versões do histórico marcadas pelo utilizador ("Antes da revisão"): history/labels.json
// { "<ficheiro>": "<nome>" }. Fica dentro de history/ (acompanha o rename do ISBN) e fora dos filtros
// `content_*` do histórico e da limpeza. Versão marcada = protegida da limpeza automática, salvo as etiquetas que a IA põe
// sozinha (isAiVersionLabel).
import { readFileSync, writeFileSync, renameSync, existsSync } from 'fs';
import { join } from 'path';
import { DATA_DIR } from './config.js';
import { isAiVersionLabel } from '../shared/ai-contract.js';

const MAX_LABEL = 80;
const fileOf = (isbn) => join(DATA_DIR, isbn, 'history', 'labels.json');

export function readLabels(isbn) {
  try { return JSON.parse(readFileSync(fileOf(isbn), 'utf8')); } catch { return {}; }
}

/** `label` vazio remove a marca. Devolve o nome guardado ('' se removido). */
export function setLabel(isbn, filename, label) {
  const labels = readLabels(isbn);
  const clean = String(label ?? '').trim().slice(0, MAX_LABEL);
  // A IA reutiliza a versão igual à última: nunca troca o nome que o utilizador lhe deu (deixava de estar protegida).
  if (isAiVersionLabel(clean) && labels[filename] && !isAiVersionLabel(labels[filename])) return labels[filename];
  if (clean) labels[filename] = clean; else delete labels[filename];
  write(isbn, labels);
  return clean;
}

/** Tira as etiquetas de ficheiros que já não existem (apagados pela limpeza). */
export function dropMissingLabels(isbn) {
  const labels = readLabels(isbn);
  const gone = Object.keys(labels).filter((f) => !existsSync(join(DATA_DIR, isbn, 'history', f)));
  if (!gone.length) return;
  for (const f of gone) delete labels[f];
  write(isbn, labels);
}

function write(isbn, labels) {
  const tmp = `${fileOf(isbn)}.tmp`; // atómico: nunca um labels.json a meio
  writeFileSync(tmp, JSON.stringify(labels));
  renameSync(tmp, fileOf(isbn));
}

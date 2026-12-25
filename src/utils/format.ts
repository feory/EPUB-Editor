export function formatFileSize(bytes?: number): string {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

// Tem de gerar o MESMO nome que sanitizeName (server/routes/images.js) — o import IDML prevê
// o imageId com esta função para casar imagem↔figura na colocação; políticas diferentes fazem
// a previsão nunca bater com o ficheiro realmente guardado (ver server para o porquê do NFC).
/** Nome com que uma figura vetorial/PSD da Links/ chega à galeria (PDF → JPEG; EPS e PSD → PNG). */
export const toRasterName = (n: string) => n.replace(/\.pdf$/i, '.jpg').replace(/\.eps$/i, '.png').replace(/\.psd$/i, '.png');

export function sanitizeImageFilename(name: string): { filename: string; imageId: string } {
  let filename = name
    .normalize('NFC') // pastas/ficheiros extraídos no macOS vêm em NFD ("ç" = "c"+cedilha combinável)
    .replace(/[^a-zA-Z0-9._-]/g, '_') // ASCII-only, como o servidor
    .replace(/_{2,}/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^[._]+|[._]+$/g, '');
  if (!filename) filename = 'image';
  if (!filename.match(/\.(png|jpg|jpeg|gif|webp)$/i)) filename += '.png';
  const imageId = filename.replace(/\.(png|jpg|jpeg|gif|webp)$/i, '');
  return { filename, imageId };
}

/**
 * Ids da galeria para as imagens de um pacote IDML, por nome de ficheiro na Links/. O id é o nome sem extensão: `fig1.eps` e
 * `fig1.jpg` davam o mesmo e uma apagava a outra. A primeira fica com `fig1`; as seguintes levam a extensão (`fig1_jpg`).
 * shortcut: dois ficheiros com o nome TODO igual (pastas Links/ diferentes) continuam a contar como um; o IDML só os liga pelo nome.
 */
export function imageIdsFor(names: string[]): (name: string) => string {
  const key = (name: string) => sanitizeImageFilename(name).filename;
  const ids = new Map<string, string>();
  const taken = new Set<string>(); // minúsculas: há discos que não distinguem Fig1 de fig1
  for (const name of names) {
    if (ids.has(key(name))) continue;
    const base = sanitizeImageFilename(toRasterName(name)).imageId;
    let id = base;
    for (let n = 1; taken.has(id.toLowerCase()); n++) id = sanitizeImageFilename(`${base}_${name.split('.').pop()!.toLowerCase()}${n > 1 ? n : ''}.png`).imageId;
    taken.add(id.toLowerCase());
    ids.set(key(name), id);
  }
  return (name) => ids.get(key(name)) ?? sanitizeImageFilename(toRasterName(name)).imageId;
}

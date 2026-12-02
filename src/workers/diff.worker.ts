import { bandedOps } from './lcs-banded';

export type WordPart = { type: 'equal' | 'insert' | 'delete'; text: string };

export interface DiffItem {
  type: 'equal' | 'insert' | 'delete' | 'modify' | 'format';
  editorText?: string;
  refText?: string;
  editorIndex?: number;
  charDiff?: WordPart[];
  editorFormat?: string; // type 'format': mesmo texto, formatação diferente (tag.classes {style})
  refFormat?: string;
}

function normalize(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function consolidateParts(parts: WordPart[]): WordPart[] {
  const result: WordPart[] = [];
  for (const part of parts) {
    const last = result[result.length - 1];
    if (last && last.type === part.type) {
      last.text += part.text;
    } else {
      result.push({ type: part.type, text: part.text });
    }
  }
  return result;
}

function charDiffAndSimilarity(editorText: string, refText: string): { charDiff: WordPart[]; sim: number } {
  const aOrig = [...editorText.trim()];
  const bOrig = [...refText.trim()];
  if (!aOrig.length || !bOrig.length) return { charDiff: [], sim: 0 };

  const aNorm = aOrig.map(c => c.toLowerCase());
  const bNorm = bOrig.map(c => c.toLowerCase());
  const raw: WordPart[] = [];
  let i = 0, j = 0, lcsLen = 0;
  for (const op of bandedOps(aNorm, bNorm)) {
    if (op === 0) { raw.push({ type: 'equal', text: aOrig[i++] }); j++; lcsLen++; }
    else if (op === 1) raw.push({ type: 'delete', text: bOrig[j++] });
    else raw.push({ type: 'insert', text: aOrig[i++] });
  }
  const sim = (2 * lcsLen) / (aNorm.length + bNorm.length);
  return { charDiff: consolidateParts(raw), sim };
}

export function diffParagraphs(editorParas: string[], refParas: string[], editorFormats?: string[], refFormats?: string[]): DiffItem[] {
  const a = editorParas.map(normalize);
  const b = refParas.map(normalize);
  const raw: DiffItem[] = [];
  let i = 0, j = 0;
  for (const op of bandedOps(a, b)) {
    if (op === 0) {
      const ef = editorFormats?.[i], rf = refFormats?.[j];
      raw.push(ef !== undefined && rf !== undefined && ef !== rf
        ? { type: 'format', editorText: editorParas[i], refText: refParas[j], editorIndex: i, editorFormat: ef, refFormat: rf }
        : { type: 'equal', editorText: editorParas[i], refText: refParas[j], editorIndex: i });
      i++; j++;
    } else if (op === 1) {
      raw.push({ type: 'delete', refText: refParas[j++] });
    } else {
      raw.push({ type: 'insert', editorText: editorParas[i], editorIndex: i });
      i++;
    }
  }

  // Merge adjacent delete+insert (or insert+delete) pairs that are similar into 'modify'
  const result: DiffItem[] = [];
  let k = 0;
  while (k < raw.length) {
    const cur = raw[k];
    const next = raw[k + 1];

    if (next) {
      const isDeleteInsert = cur.type === 'delete' && next.type === 'insert';
      const isInsertDelete = cur.type === 'insert' && next.type === 'delete';

      if (isDeleteInsert || isInsertDelete) {
        const refItem  = isDeleteInsert ? cur  : next;
        const editorItem = isDeleteInsert ? next : cur;
        const { charDiff, sim } = charDiffAndSimilarity(
          editorItem.editorText ?? '',
          refItem.refText ?? ''
        );

        if (sim >= 0.4) {
          // Guard: detect paragraph split — two editor paragraphs that together
          // form the reference paragraph should not be collapsed into a modify.
          if (isInsertDelete) {
            const prevResult = result[result.length - 1];
            if (prevResult?.type === 'insert' && prevResult.editorText) {
              const combined = prevResult.editorText + ' ' + (editorItem.editorText ?? '');
              const { sim: combinedSim } = charDiffAndSimilarity(combined, refItem.refText ?? '');
              if (combinedSim > sim * 1.05) {
                result.push(cur);
                k++;
                continue;
              }
            }
          }

          result.push({
            type: 'modify',
            editorText: editorItem.editorText,
            refText: refItem.refText,
            editorIndex: editorItem.editorIndex,
            charDiff,
          });
          k += 2;
          continue;
        }
      }
    }

    result.push(cur);
    k++;
  }

  return result;
}

self.onmessage = (e: MessageEvent) => {
  const { type, payload, id } = e.data;
  try {
    if (type === 'diff') {
      const result = diffParagraphs(payload.editorParagraphs, payload.refParagraphs, payload.editorFormats, payload.refFormats);
      self.postMessage({ id, result, error: null });
    } else {
      throw new Error(`Unknown type: ${type}`);
    }
  } catch (error) {
    self.postMessage({ id, result: null, error: error instanceof Error ? error.message : 'Erro desconhecido' });
  }
};

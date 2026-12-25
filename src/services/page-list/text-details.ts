// O que a paridade de texto (text-audit) não vê, porque compara linha a linha sem espaços nem pontuação: títulos escritos de outra forma. Só lê.
import { bookBlocks, contentsText, isContentsPage, segments } from './fidelity-audit';
import type { PdfPageText } from './pdf-pages';
import { fold } from './pdf-styles';
import type { TextIndex } from './text-index';

const MAX_FOUND = 200;
const MIN_TITLE = 12, MAX_TITLE = 120; // letras de um texto curto (título, entrada do Índice)
const TITLE_LINES = 3;     // linhas do PDF por onde um título se pode partir
const MAX_EDITS = 3;       // letras diferentes: mais já é outro texto
const EDIT_SHARE = 0.1;    // e no máximo esta fração delas

export interface TextDetails {
    /** Textos curtos do livro que o PDF tem com poucas letras diferentes (gralha num dos lados). */
    reworded: { page: number; text: string; pdf: string }[];
}

/** Quantas letras mudam entre `a` e `b`; mais do que `max` devolve max + 1. */
function edits(a: string, b: string, max: number): number {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
        const cur = [i];
        for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (Math.min(...cur) > max) return max + 1;
        prev = cur;
    }
    return prev[b.length];
}

const letters = (norm: string) => norm.replace(/\d/g, '');

function findReworded(pages: PdfPageText[], html: string, contents: TextIndex): TextDetails['reworded'] {
    const print: Record<'body' | 'contents', { page: number; norm: string; raw: string }[]> = { body: [], contents: [] };
    pages.forEach((p, i) => {
        const segs = segments(p.items).filter((s) => s.norm);
        const into = print[isContentsPage(segs.map((s) => s.norm), contents) ? 'contents' : 'body'];
        segs.forEach((_, n) => {
            for (let k = 1; k <= TITLE_LINES && n + k <= segs.length; k++) into.push({ page: i + 1, norm: segs.slice(n, n + k).map((s) => s.norm).join(''), raw: segs.slice(n, n + k).map((s) => s.raw.trim()).join(' ') });
        });
    });
    const out: TextDetails['reworded'] = [];
    for (const kind of ['contents', 'body'] as const) {
        const texts = bookBlocks(html, kind === 'contents').filter((el) => el.tagName !== 'IMG').map((el) => ({ text: (el.textContent ?? '').replace(/\s+/g, ' ').trim(), norm: fold(el.textContent ?? '') }));
        const inBook = new Set(texts.map((t) => t.norm));
        const inPrint = new Set(print[kind].map((l) => l.norm));
        for (const { text, norm } of texts) {
            if (norm.length < MIN_TITLE || norm.length > MAX_TITLE || inPrint.has(norm)) continue;
            const max = Math.min(MAX_EDITS, Math.floor(norm.length * EDIT_SHARE));
            const size = Math.ceil(norm.length / (max + 1)); // com `max` letras trocadas, um destes pedaços fica inteiro
            const chunks = Array.from({ length: max + 1 }, (_, k) => norm.slice(k * size, (k + 1) * size)).filter(Boolean);
            let best: { page: number; raw: string; n: number } | null = null;
            for (const l of print[kind]) {
                // o PDF com esse texto noutro sítio do livro, ou só com outro número ("Quadro 2", "Quadro 3"), é outro título
                // e um começo ou um fim dele é só uma linha partida (hífen) ou sem a capitular
                if (Math.abs(l.norm.length - norm.length) > max || norm.startsWith(l.norm) || norm.endsWith(l.norm) || l.norm.includes(norm.slice(1)) || inBook.has(l.norm) || !chunks.some((c) => l.norm.includes(c)) || letters(l.norm) === letters(norm)) continue;
                const n = edits(norm, l.norm, best ? best.n - 1 : max);
                if (n <= (best ? best.n - 1 : max)) best = { page: l.page, raw: l.raw, n };
            }
            if (best && out.length < MAX_FOUND) out.push({ page: best.page, text, pdf: best.raw.replace(/\s+/g, ' ') });
        }
    }
    return out;
}

export function auditDetails(pages: PdfPageText[], html: string): TextDetails {
    return { reworded: findReworded(pages, html, contentsText(html)) };
}

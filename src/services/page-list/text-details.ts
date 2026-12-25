// O que a paridade de texto (text-audit) não vê, porque compara linha a linha sem espaços nem pontuação: títulos escritos de outra forma,
// parágrafos do PDF colados num só e pontuação diferente. Só lê.
import { bookBlocks, contentsText, isContentsPage, segments } from './fidelity-audit';
import type { PdfPageText } from './pdf-pages';
import { rowsOfPage } from './pdf-rows';
import { fold, pdfStyles } from './pdf-styles';
import { TextIndex } from './text-index';

const MAX_FOUND = 200;
const MIN_TITLE = 12, MAX_TITLE = 120; // letras de um texto curto (título, entrada do Índice)
const TITLE_LINES = 3;     // linhas do PDF por onde um título se pode partir
const MAX_EDITS = 3;       // letras diferentes: mais já é outro texto
const EDIT_SHARE = 0.1;    // e no máximo esta fração delas
const MIN_LINE = 20;       // letras: uma linha mais curta casa em qualquer lado
const REPEATED = 3;        // a mesma linha em tantas páginas = cabeçalho corrente
const EXCERPT = 30;        // letras de cada lado do sítio

export interface TextDetails {
    /** Textos curtos do livro que o PDF tem com poucas letras diferentes (gralha num dos lados). */
    reworded: { page: number; text: string; pdf: string }[];
    /** Onde o PDF começa um parágrafo e o livro continua o anterior. `text` = o livro à volta do sítio, com «|» onde devia partir. */
    joined: { page: number; text: string }[];
    /** Onde a pontuação do livro e do PDF não é a mesma: o mesmo trecho dos dois lados. */
    punctuation: { page: number; text: string; pdf: string }[];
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

/** O texto do corpo do livro num só, normalizado, com a posição original de cada letra e onde começa cada bloco. */
function bodyText(html: string) {
    let raw = '', norm = '';
    const at: number[] = [];
    const starts = new Set<number>();
    const walk = (node: Node) => {
        if (node.nodeType === 3) {
            for (const ch of node.textContent ?? '') {
                const n = fold(ch);
                for (let i = 0; i < n.length; i++) at.push(raw.length);
                norm += n;
                raw += ch;
            }
        } else if ((node as Element).tagName === 'BR') { raw += ' '; starts.add(norm.length); } else for (const c of Array.from(node.childNodes)) walk(c);
    };
    for (const el of bookBlocks(html, false)) {
        if (el.tagName === 'IMG') continue;
        starts.add(norm.length);
        walk(el);
        raw += '\n';
    }
    return { raw, norm, at, starts, idx: new TextIndex(norm) };
}
type Body = ReturnType<typeof bodyText>;

interface Line { page: number; norm: string; raw: string; at: number[]; x0: number; x1: number; size: number; /** Onde está no livro (só se lá aparecer uma vez). */ pos: number }

/** As linhas inteiras do PDF, por página, com o sítio de cada uma no corpo do livro (as do índice impresso não têm). */
function printLines(pages: PdfPageText[], book: Body, contents: TextIndex): Line[][] {
    const seen = new Map<string, number>();
    const out = pages.map((p, i) => rowsOfPage(p.items).map((r): Line => {
        let raw = '', norm = '';
        const at: number[] = [];
        for (const it of r.items) for (const ch of it.str) {
            const n = fold(ch);
            for (let k = 0; k < n.length; k++) at.push(raw.length);
            norm += n;
            raw += ch;
        }
        const ink = r.items.filter((it) => it.str.trim());
        const widest = ink.reduce((a, b) => (b.str.length > a.str.length ? b : a), ink[0]);
        seen.set(norm, (seen.get(norm) ?? 0) + 1);
        return { page: i + 1, norm, raw, at, x0: ink[0]?.transform[4] ?? 0, x1: Math.max(0, ...ink.map((it) => it.transform[4] + (it.width ?? 0))), size: Math.abs(widest?.transform[0] ?? 0), pos: -1 };
    }).filter((l) => l.norm));
    for (const page of out) if (!isContentsPage(page.map((l) => l.norm), contents)) for (const l of page) if (l.norm.length >= MIN_LINE && seen.get(l.norm)! < REPEATED && book.idx.once(l.norm)) l.pos = book.idx.indexOf(l.norm);
    return out;
}

const FLUSH = 2;             // pontos: encostada à margem
const INDENT = [0.6, 4];     // recuo da 1.ª linha, em corpos de letra
const SHORT = 0.9;           // uma última linha de parágrafo acaba antes desta fração da largura
const JUSTIFIED = 0.6;       // fração de linhas que chegam à margem direita: só aí uma linha curta quer dizer fim de parágrafo
const ENDS = /[.!?…]["”»’)\]]*\s*$/;
const STARTS = /^\s*["“«‘([—–-]*\s*[\p{Lu}\d]/u;

function findJoined(lines: Line[][], pages: PdfPageText[], book: Body): TextDetails['joined'] {
    const styles = pdfStyles(pages);
    const out: TextDetails['joined'] = [];
    lines.forEach((page, i) => {
        const { left, right } = styles.pages[i];
        const text = page.filter((l) => Math.abs(l.size - styles.body) <= 0.5);
        const justified = text.filter((l) => l.x1 >= right - FLUSH).length >= text.length * JUSTIFIED;
        const isIndented = (l: Line) => { const x = (l.x0 - left) / styles.body; return x >= INDENT[0] && x <= INDENT[1]; };
        // Nesta página os parágrafos começam recuados? Então uma linha recuada é sempre um começo; senão pode ser recuo pendente (bibliografias:
        // a 1.ª linha encostada e as outras recuadas).
        const opening = text.filter((l) => l.pos >= 0 && book.starts.has(l.pos));
        const indents = opening.filter(isIndented).length > opening.length / 2;
        page.forEach((l, n) => {
            const prev = page[n - 1];
            if (!prev || prev.pos < 0 || l.pos !== prev.pos + prev.norm.length || book.starts.has(l.pos) || out.length >= MAX_FOUND) return;
            if (!text.includes(l) || !text.includes(prev)) return;
            const at = book.at[l.pos], before = book.at[l.pos - 1] + 1;
            const gap = /^[^\p{L}\p{N}]*?(?=\s)/u.exec(book.raw.slice(before, at))?.[0].length ?? 0; // a pontuação que fecha o parágrafo anterior
            const cut = before + gap;
            if (!ENDS.test(book.raw.slice(cut - 6, cut)) || !STARTS.test(book.raw.slice(cut, at + 1))) return;
            const short = justified && prev.x1 < left + (right - left) * SHORT;
            // com a linha de cima também recuada (citação, lista) só conta se ela acabar antes da margem
            const indented = isIndented(l) && (prev.x0 - left <= FLUSH ? indents || !book.starts.has(prev.pos) : indents && short);
            const afterShort = short && l.x0 - left <= FLUSH;
            if (!indented && !afterShort) return;
            out.push({ page: l.page, text: `${book.raw.slice(Math.max(0, cut - EXCERPT), cut).trim()} | ${book.raw.slice(cut, at + EXCERPT).trim()}` });
        });
    });
    return out;
}

/** Só a pontuação, com as variantes tipográficas (aspas, hífenes, reticências) iguais. */
const marks = (s: string) => s.normalize('NFKC').replace(/[“”„«»]/g, '"').replace(/[‘’‚]/g, "'").replace(/\p{Pd}/gu, '-').replace(/[^\p{P}]/gu, '');

function findPunctuation(lines: Line[][], book: Body): TextDetails['punctuation'] {
    const out: TextDetails['punctuation'] = [];
    for (const l of lines.flat()) {
        if (l.pos < 0 || out.length >= MAX_FOUND) continue;
        for (let k = 0; k < l.norm.length - 1; k++) {
            const pdf = l.raw.slice(l.at[k] + 1, l.at[k + 1]), livro = book.raw.slice(book.at[l.pos + k] + 1, book.at[l.pos + k + 1]);
            if (book.starts.has(l.pos + k + 1)) continue; // o livro muda aqui de linha: um travessão ou uma vírgula a menos é de propósito
            if (marks(pdf) === marks(livro) || (k < 3 && /^\d+$/.test(l.norm.slice(0, k + 1)))) continue; // "1)" e "1": o nº de uma nota
            const cut = (raw: string, a: number, b: number) => raw.slice(Math.max(0, a - EXCERPT), b + EXCERPT).replace(/\s+/g, ' ').trim();
            out.push({ page: l.page, text: cut(book.raw, book.at[l.pos + k], book.at[l.pos + k + 1]), pdf: cut(l.raw, l.at[k], l.at[k + 1]) });
            break; // uma por linha
        }
    }
    return out;
}

export function auditDetails(pages: PdfPageText[], html: string): TextDetails {
    const book = bodyText(html);
    const contents = contentsText(html);
    const lines = printLines(pages, book, contents);
    return { reworded: findReworded(pages, html, contents), joined: findJoined(lines, pages, book), punctuation: findPunctuation(lines, book) };
}

// Fidelidade ao PDF que o estilo por parágrafo (style-audit) e a posição das figuras com legenda (figure-audit) não veem:
// o negrito/itálico DENTRO do texto, em qualquer bloco (caixas, listas, tabelas, citações, legendas, notas), e as imagens do PDF
// sem imagem no livro (com ou sem legenda). Só lê.
import type { ClassEffects } from '../../utils/css-rule';
import type { PdfPageText } from './pdf-pages';
import { rowsOfPage } from './pdf-rows';
import { fold } from './pdf-styles';
import { SKIP_CHAPTER } from './style-audit';
import { TextIndex } from './text-index';

const MIN_SEGMENT = 12;    // chars normalizados: um pedaço de linha mais curto casa em qualquer lado
const MIN_RUN = 4;         // letras seguidas com ênfase diferente: menos é um nº de nota ou uma letra mal lida
const SEGMENT_GAP = 1.5;   // em corpos de letra: separa colunas/células
const IMAGE_REACH = 2000;  // chars do texto do livro entre o sítio da imagem no PDF e no livro
const REPEATED = 3;        // imagem do mesmo tamanho em tantas páginas = ornamento/logótipo
const MAX_FOUND = 200;
const CONTENTS_SHARE = 0.3; // fração de linhas acabadas em nº de página (ou com pontilhado): é o índice impresso
const CONTENTS_LINE = /(\.\s*){5,}|\s\d{1,3}\s*$/;
const CONTENTS_CHAPTER = /^(índice(?! remissivo)|sumário|conteúdo|contents)/i;
const CONTENTS_MATCH = 0.5; // fração dos pedaços de uma página do PDF que estão no Índice do livro: é uma página do índice impresso
const CONTENTS_MIN = 4;     // e pelo menos tantos: um separador só com o título do capítulo não é o índice
const BLOCKS = 'p,h1,h2,h3,h4,h5,h6,li,td,th,figcaption,dt,dd';
const OWN_STYLE = /^(H[1-6]|TH)$/; // o negrito/itálico destes vem do CSS do próprio elemento: não se compara

export type Emphasis = 'itálico' | 'negrito';
export interface EmphasisDiff { page: number; text: string; kind: Emphasis; /** Onde a ênfase falta. */ missingIn: 'livro' | 'pdf' }
export interface FidelityAudit {
    /** Pedaços de linha do PDF comparados. */
    checked: number;
    emphasis: EmphasisDiff[];
    /** Imagens do PDF sem imagem no livro perto do mesmo texto. `after` = o texto que as antecede no PDF. */
    missingImages: { page: number; after: string }[];
}

type Flags = { bold: boolean | null; italic: boolean | null }; // null = não se compara

/** O texto do livro num só (normalizado), o negrito/itálico de cada char e a posição de cada imagem: o corpo ou, com `contents`, só o Índice. */
function bookStream(html: string, fx?: ClassEffects, contents = false) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const has = (el: Element, known: string[], extra?: Set<string>) => known.some((c) => el.classList.contains(c)) || Array.from(el.classList).some((c) => extra?.has(c));
    const flags: Flags[] = [];
    const imgAt: number[] = [];
    let text = '', skip = contents;

    const walk = (node: Node, f: Flags) => {
        if (node.nodeType === 3) {
            const t = fold(node.textContent ?? '');
            text += t;
            for (let i = 0; i < t.length; i++) flags.push(f);
            return;
        }
        if (node.nodeType !== 1) return;
        const el = node as Element;
        const own = OWN_STYLE.test(el.tagName);
        const next: Flags = own ? { bold: null, italic: null } : {
            bold: f.bold === null ? null : f.bold || /^(STRONG|B)$/.test(el.tagName) || has(el, ['p-bold', 'p-bold-italic'], fx?.bold),
            italic: f.italic === null ? null : f.italic || /^(EM|I)$/.test(el.tagName) || has(el, ['p-italic', 'p-bold-italic'], fx?.italic),
        };
        for (const child of Array.from(el.childNodes)) walk(child, next);
    };
    for (const el of Array.from(doc.body.querySelectorAll(`${BLOCKS},img`))) {
        if (el.tagName === 'P' && /(^| )chapter-break/.test(el.className)) {
            const title = (el.getAttribute('data-title') ?? '').trim();
            skip = contents ? !CONTENTS_CHAPTER.test(title) : SKIP_CHAPTER.test(title);
            continue;
        }
        if (skip) continue;
        if (el.tagName === 'IMG') { imgAt.push(text.length); continue; }
        if (el.querySelector(BLOCKS)) continue;
        walk(el, { bold: false, italic: false });
        text += ' '; // o espaço (que o normalizado não tem) impede casar a atravessar dois blocos
        flags.push({ bold: null, italic: null });
    }
    return { text, flags, imgAt };
}

interface Segment { norm: string; y: number; flags: { bold: boolean; italic: boolean }[]; /** Char original de cada char normalizado. */ at: number[]; raw: string }

/** Os pedaços de linha de uma página (partidos nas goteiras), com o negrito/itálico de cada char. */
function segments(items: PdfPageText['items']): Segment[] {
    const out: Segment[] = [];
    for (const row of rowsOfPage(items)) {
        let cur: Segment | null = null, end = NaN;
        for (const it of row.items) {
            const size = Math.abs(it.transform[0]) || 1;
            if (!cur || (it.width !== undefined && it.transform[4] - end > SEGMENT_GAP * size)) out.push(cur = { norm: '', y: row.y, flags: [], at: [], raw: '' });
            for (const ch of it.str) {
                const n = fold(ch);
                cur.norm += n;
                for (let i = 0; i < n.length; i++) { cur.flags.push({ bold: !!it.font?.bold, italic: !!it.font?.italic }); cur.at.push(cur.raw.length); }
                cur.raw += ch;
            }
            end = it.transform[4] + (it.width ?? 0);
        }
    }
    return out;
}

const NEAR = 8; // chars da linha vizinha que têm de bater
const touches = (after: string, next?: string) => !!next && after.startsWith(next.slice(0, NEAR));
const touchesEnd = (before: string, prev?: string) => !!prev && before.endsWith(prev.slice(-NEAR));

export function auditFidelity(pages: PdfPageText[], html: string, fx?: ClassEffects): FidelityAudit {
    const body = bookStream(html, fx), contents = bookStream(html, fx, true);
    const bodyIdx = new TextIndex(body.text), contentsIdx = new TextIndex(contents.text);
    const audit: FidelityAudit = { checked: 0, emphasis: [], missingImages: [] };

    const sizes = new Map<string, number>();
    const sizeOf = (b: { x0: number; x1: number; y0: number; y1: number }) => `${b.x1 - b.x0}x${b.y1 - b.y0}`;
    for (const p of pages) for (const b of p.images ?? []) sizes.set(sizeOf(b), (sizes.get(sizeOf(b)) ?? 0) + 1);
    const free = [...body.imgAt]; // cada imagem do livro serve uma só do PDF
    const byPage = pages.map((p) => segments(p.items));
    // o mesmo pedaço em várias páginas = cabeçalho ou rodapé corrente
    const onPages = new Map<string, Set<number>>();
    byPage.forEach((p, i) => p.forEach((s) => (onPages.get(s.norm) ?? onPages.set(s.norm, new Set()).get(s.norm)!).add(i)));
    let last: { at: number; raw: string } | null = null; // o último pedaço do PDF que o livro tem

    pages.forEach((page, i) => {
        const images = (page.images ?? []).filter((b) => sizes.get(sizeOf(b))! < REPEATED).sort((a, b) => b.y1 - a.y1);
        const place = (above: number) => {
            while (images.length && images[0].y1 >= above) {
                images.shift();
                if (!last) continue; // antes do corpo (capa, rosto)
                const near = free.findIndex((o) => Math.abs(o - last!.at) <= IMAGE_REACH);
                if (near >= 0) free.splice(near, 1);
                else if (audit.missingImages.length < MAX_FOUND) audit.missingImages.push({ page: i + 1, after: last.raw.trim() });
            }
        };
        // O índice impresso compara-se com o Índice do livro; com o corpo, cada entrada casava com o título do capítulo.
        const long = byPage[i].filter((s) => s.norm.length >= MIN_SEGMENT);
        const listed = long.filter((s) => contentsIdx.includes(s.norm)).length;
        const isContents = listed >= CONTENTS_MIN && listed >= long.length * CONTENTS_MATCH;
        const [book, idx] = isContents ? [contents, contentsIdx] : [body, bodyIdx];
        const rows = rowsOfPage(page.items, { dropBlank: true });
        if (!isContents && rows.filter((r) => CONTENTS_LINE.test(r.items.map((it) => it.str).join(''))).length > rows.length * CONTENTS_SHARE) return;
        for (const [n, s] of byPage[i].entries()) {
            if (!isContents) place(s.y);
            if (s.norm.length < MIN_SEGMENT || onPages.get(s.norm)!.size >= REPEATED || !idx.once(s.norm)) continue;
            const pos = idx.indexOf(s.norm);
            if (!isContents) last = { at: pos + s.norm.length, raw: s.raw };
            audit.checked++;
            // Achou-se no sítio certo? Ou é um bloco inteiro do livro, ou a linha vizinha do PDF também é vizinha no livro. Senão é, por exemplo, um
            // título que o livro escreve de outra forma, achado no parágrafo que começa pelas mesmas palavras.
            const end = pos + s.norm.length;
            const isBlock = (pos === 0 || book.text[pos - 1] === ' ') && book.text[end] === ' ';
            const inPlace = isBlock || touches(book.text.slice(end, end + NEAR), byPage[i][n + 1]?.norm) || touchesEnd(book.text.slice(Math.max(0, pos - NEAR), pos), byPage[i][n - 1]?.norm);
            for (const [key, kind] of [['italic', 'itálico'], ['bold', 'negrito']] as const) {
                for (const missingIn of ['livro', 'pdf'] as const) {
                    let from = -1;
                    for (let k = 0; k <= s.norm.length; k++) {
                        const b = book.flags[pos + k]?.[key];
                        const differs = k < s.norm.length && b !== null && b !== undefined && b !== s.flags[k][key] && s.flags[k][key] === (missingIn === 'livro');
                        if (differs && from < 0) from = k;
                        if (differs || from < 0) continue;
                        // ênfase a mais no pedaço INTEIRO é um subtítulo com outra fonte no impresso (escolha editorial), não um erro
                        const whole = from === 0 && k === s.norm.length && (missingIn === 'pdf' || !inPlace);
                        if (k - from >= MIN_RUN && !whole && audit.emphasis.length < MAX_FOUND) audit.emphasis.push({ page: i + 1, text: s.raw.slice(s.at[from], s.at[k - 1] + 1), kind, missingIn });
                        from = -1;
                    }
                }
            }
        }
        if (!isContents) place(-Infinity);
    });
    return audit;
}

/**
 * Capítulos: o único module que sabe como o livro (HTML do editor) se divide em capítulos.
 * A fronteira é um MARCADOR (<p class="chapter-break[-hN]" data-title>) inserido ANTES do heading;
 * <hr class="chapter-break"> é o formato legacy. Quem precisa de capítulos pede-os aqui (split/classify/
 * boundary); o padrão de divisão não é exportado.
 */

import { decodeEntities } from './entities';
import { chapterBreakClass } from './chapter-filler';

// A chapter break is a standalone MARKER paragraph placed BEFORE each heading
// (<p class="chapter-break-h1|-h2" data-title="…">) — the marker, not the heading,
// is the split boundary. Plain <p class="chapter-break"> = titleless break.
// Legacy hr.chapter-break kept for old books. Raw h1/h2 no longer split on their own.
const CHAPTER_SPLIT_PATTERN = /(?=<p[^>]*class=["'][^"']*chapter-break[^"']*["']|<hr[^>]*class=["']chapter-break["'])/i;
// Counts chapter-start markers (detect a split appearing mid-edit).
const CHAPTER_MARKER_COUNT_PATTERN = /<p[^>]*class=["'][^"']*chapter-break[^"']*["']/gi;
const HR_BREAK_PATTERN = /^<hr[^>]*class=["']chapter-break["'][^>]*>/i;
// Cada aspa fecha com a SUA aspa: o apóstrofo de data-title="D'Artagnan" não termina o valor.
const HR_DATA_TITLE_PATTERN = /data-title=(?:"([^"]*)"|'([^']*)')/i;
const dataTitleOf = (tag: string): string | undefined => {
    const m = tag.match(HR_DATA_TITLE_PATTERN);
    return (m && (m[1] ?? m[2])) || undefined;
};

/** Nível de uma parte do livro: h1/h2/h3 ou `break` (só a quebra escondida do índice — `[hidden]` no data-title). */
export type ChapterLevel = 'h1' | 'h2' | 'h3' | 'break';

// `[hidden]` no data-title: a quebra não entra no índice do EPUB.
const HIDDEN_RE = /\[hidden\]/i;
export const isHiddenTitle = (title: string): boolean => HIDDEN_RE.test(title);
export const stripHidden = (title: string): string => title.replace(/\[hidden\]/gi, '').trim();

// Título provisório de um capítulo sem título (classifyChapterPart) — a UI mostra o campo de edição vazio.
export const UNTITLED_RE = /^Sem Título \d+$/;
export const untitled = (index: number): string => `Sem Título ${index + 1}`;

// Flatten heading inner HTML to plain title text (<br>→space, strip tags, collapse).
export function flattenHeadingText(inner: string): string {
    return inner
        .replace(/\(?\s*<sup\b[^>]*>\s*(?:<a\b[^>]*>)?\s*[\d*]+\s*(?:<\/a>)?\s*<\/sup>\s*\)?/gi, '') // chamada de nota — "(143)" — não entra no nome
        .replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}
const escapeAttr = (s: string) => s.replace(/"/g, '&quot;');

/**
 * O marcador de capítulo como HTML: `level` null = quebra plana. `escapedTitle` já vem escapado para atributo
 * (quem o escreve escolhe o escape: texto de heading vs. valor RAW de um data-title existente). Único construtor.
 */
export const chapterMarkerHtml = (level: 'h1' | 'h2' | 'h3' | null, escapedTitle: string): string =>
    `<p class="${chapterBreakClass(level)}" data-title="${escapedTitle}"></p>`;

/** Marcador de nível h1/h2 (o que o editor cria/sincroniza), pelo nome de classe. */
export const isLevelMarkerClass = (className: string): boolean => /\bchapter-break-h[12]\b/.test(className);

/**
 * Troca (ou acrescenta) o data-title na ETIQUETA DE ABERTURA de um marcador, esteja ele antes ou depois da classe
 * ou falte de todo (marcador escrito à mão no "editar HTML"). `escapedTitle` já escapado.
 */
export function retitleMarkerTag(openTag: string, escapedTitle: string): string {
    return HR_DATA_TITLE_PATTERN.test(openTag)
        ? openTag.replace(HR_DATA_TITLE_PATTERN, () => `data-title="${escapedTitle}"`)
        : openTag.replace(/\s*\/?>$/, m => ` data-title="${escapedTitle}"${m.trimStart()}`);
}

/** Um bloco do editor visto pelo planeador de marcadores (sem DOM: testável). */
export interface MarkerBlock {
    heading: 'h1' | 'h2' | null;
    text: string;
    /** Já há um marcador de nível mesmo antes deste bloco (ou antes do contentor de topo que o contém). */
    markerBefore: boolean;
    /** O bloco vem logo a seguir ao anterior da lista no documento. */
    followsPrevious: boolean;
}
export type MarkerAction =
    | { kind: 'create'; block: number; level: 'h1' | 'h2'; title: string }
    | { kind: 'setLevel'; block: number; level: 'h1' | 'h2' }
    | { kind: 'remove'; block: number };

/**
 * O que fazer aos marcadores depois de mudar o estilo de `blocks` (por ordem de documento):
 *  - título sem marcador → cria; com marcador → só acerta o nível (o nome só se edita na Estrutura);
 *  - deixou de ser título → remove o marcador;
 *  - títulos SEGUIDOS (ex. nº + título selecionados juntos) = um só capítulo: um marcador cobre-os, e o nome
 *    do marcador criado agora junta os textos.
 */
export function planChapterMarkers(blocks: MarkerBlock[]): MarkerAction[] {
    const actions: MarkerAction[] = [];
    let run: { create: Extract<MarkerAction, { kind: 'create' }> | null } | null = null;
    blocks.forEach((b, i) => {
        if (b.heading && run && b.followsPrevious) {
            if (run.create) run.create.title = `${run.create.title} ${b.text}`.trim();
            return;
        }
        run = null;
        if (b.heading) {
            if (b.markerBefore) {
                actions.push({ kind: 'setLevel', block: i, level: b.heading });
                run = { create: null };
            } else {
                const create: Extract<MarkerAction, { kind: 'create' }> = { kind: 'create', block: i, level: b.heading, title: b.text };
                actions.push(create);
                run = { create };
            }
        } else if (b.markerBefore) actions.push({ kind: 'remove', block: i });
    });
    return actions;
}

/**
 * Matches a chapter-break <p> marker as a WHOLE element (open tag through </p>) at the
 * start of `content` — non-greedy, since the marker doesn't always serialize empty
 * (TinyMCE can fill it with &nbsp;/<br> to keep the block focusable). Shared by
 * classifyChapterPart below and toc.ts's changeChapterLevel — the one place that knows
 * what a marker element looks like. `title` is the RAW (still HTML-escaped) attribute
 * value — callers that display it must decodeEntities(); callers that reinsert it into
 * new markup (changeChapterLevel) must NOT, or they'll break the attribute's escaping.
 */
export function matchChapterMarkerElement(content: string): { raw: string; level: 'h1' | 'h2' | 'h3' | null; title: string } | null {
    const m = content.match(/^<p[^>]*class=["'][^"']*chapter-break(?:-h([123]))?[^"']*["'][^>]*>[\s\S]*?<\/p>/i);
    if (!m) return null;
    const level = m[1] === '1' ? 'h1' : m[1] === '2' ? 'h2' : m[1] === '3' ? 'h3' : null;
    return { raw: m[0], level, title: dataTitleOf(m[0]) ?? '' };
}

/**
 * Classify one split part (a chapter) into { title, level }. Quebra plana (com ou sem título, ex. Ficha Técnica) e parte
 * sem marcador → h1; só `[hidden]` no título (escondida do índice no export) continua `break`.
 * Shared by the sidebar (useChapterSync) and the index linker (indice-links.ts).
 */
export function classifyChapterPart(content: string, index: number): { title: string; level: ChapterLevel; hrTag?: string } {
    const hrMatch = content.match(HR_BREAK_PATTERN);
    if (hrMatch) {
        const title = dataTitleOf(hrMatch[0]);
        return { title: title ? decodeEntities(title) : untitled(index), level: title && HIDDEN_RE.test(title) ? 'break' : 'h1', hrTag: hrMatch[0] };
    }
    const marker = matchChapterMarkerElement(content);
    if (marker) {
        const level: ChapterLevel = marker.level ?? (HIDDEN_RE.test(marker.title) ? 'break' : 'h1');
        let title = marker.title ? decodeEntities(marker.title) : '';
        if (!title) {
            const hMatch = content.slice(marker.raw.length).match(/^\s*<(h[123])[^>]*>([\s\S]*?)<\/\1>/i);
            if (hMatch) title = decodeEntities(flattenHeadingText(hMatch[2]));
        }
        if (!title) title = untitled(index);
        return { title, level };
    }
    return { title: untitled(index), level: 'h1' };
}

/** A parte abre com um marcador `chapter-break-h1` EXPLÍCITO (não uma quebra plana, que também conta como h1). */
export const isExplicitH1Part = (content: string): boolean => matchChapterMarkerElement(content)?.level === 'h1';

/**
 * Insert chapter-break markers before headings (import + legacy-book migration).
 * Idempotent-by-gate: if the content already carries titled markers it is assumed
 * to be in the new model and left untouched, so a manually-removed marker (an h2
 * demoted to an in-body subheading) is not re-added on reload.
 */
export function insertChapterMarkers(html: string): string {
    // Só h1/h2 continuam a auto-promover a capítulo no import — h3 fica disponível como nível
    // (via Editor do Índice), mas não se torna quebra sozinho só por aparecer no documento
    // (continua a poder ser um subtítulo normal dentro do corpo).
    // Um marcador `[hidden]` também conta: o heading que se lhe segue não ganha outro marcador.
    if (/class=["'][^"']*chapter-break-h[12][^"']*["']|data-title=["'][^"']*\[hidden\]/i.test(html)) return html;
    // Legacy titleless break headings → titleless break markers.
    let out = html.replace(/<(h[12])[^>]*class=["'][^"']*chapter-break[^"']*["'][^>]*>([\s\S]*?)<\/\1>/gi,
        (_m, _tag, inner) => chapterMarkerHtml(null, escapeAttr(flattenHeadingText(inner))));
    // Marker before every remaining heading (the heading itself stays intact).
    out = out.replace(/<(h[12])([^>]*)>([\s\S]*?)<\/\1>/gi, (m, tag, _attrs, inner) => {
        const level = (tag as string).toLowerCase() as 'h1' | 'h2';
        return `${chapterMarkerHtml(level, escapeAttr(flattenHeadingText(inner)))}${m}`;
    });
    return out;
}


// Interface: dividir o livro em capítulos. `splitChapters` descarta partes vazias (índice = índice em chapters[]);
// `splitChapterSegments` devolve os segmentos tal e qual — `segments.join('') === html` — para quem edita um
// segmento e reescreve o livro.
export const splitChapters = (html: string): string[] => html.split(CHAPTER_SPLIT_PATTERN).filter(p => p.trim().length > 0);
let lastSplit: { html: string; parts: readonly string[] } | null = null;
/** `splitChapters` do livro aberto: a cada pausa na escrita várias partes do editor dividem o mesmo texto. Não alterar o array. */
export function splitBook(html: string): readonly string[] {
    if (lastSplit?.html !== html) lastSplit = { html, parts: splitChapters(html) };
    return lastSplit.parts;
}
export const splitChapterSegments = (html: string): string[] => html.split(CHAPTER_SPLIT_PATTERN);
export const countChapterMarkers = (html: string): number => (html.match(CHAPTER_MARKER_COUNT_PATTERN) || []).length;

/**
 * Fronteira no início de uma parte: marcador <p> OU <hr class="chapter-break"> legacy. `title` é o valor RAW do
 * data-title (ainda escapado de HTML) — quem o mostra faz decodeEntities, quem o reinsere em markup NÃO.
 */
export function matchChapterBoundary(content: string): { raw: string; level: 'h1' | 'h2' | 'h3' | null; title: string; legacyHr: boolean } | null {
    const hr = content.match(HR_BREAK_PATTERN);
    if (hr) return { raw: hr[0], level: null, title: dataTitleOf(hr[0]) ?? '', legacyHr: true };
    const marker = matchChapterMarkerElement(content);
    return marker ? { ...marker, legacyHr: false } : null;
}

// Keep chapter markers in sync WITHOUT creating split boundaries (that is
// insertChapterMarkers' job, run only at import/migration). Runs when a book is opened or imported:
//  - a stray titleless break heading (h*.chapter-break, e.g. from the old toolbar) → break marker.
// Does NOT refresh -h1/-h2/-h3 markers' data-title from the heading text: editing a heading
// in the body must never change the Estrutura/TOC entry — that's only editable via the
// panel's own rename action (renameChapterPart).
export function refreshChapterMarkers(html: string): string {
    return html.replace(/<(h[12])[^>]*class=["'][^"']*chapter-break[^"']*["'][^>]*>([\s\S]*?)<\/\1>/gi,
        (_m, _tag, inner) => chapterMarkerHtml(null, escapeAttr(flattenHeadingText(inner))));
}

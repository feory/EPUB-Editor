// Ligações nas respostas do assistente: o modelo escreve [[cap:4]] ou [[cap:4,bloco:12]] (números do survey_book / find_text) e o
// painel desenha um botão que salta para lá. `bloco` = posição entre os blocos de topo do capítulo, como o `find_text` devolve.
// [[pdf:N]] = a página N do ficheiro PDF de impressão (1-based) e [[pag:N]] = a página com o número impresso N (folio): abrem o PDF nessa página.

// Os caminhos da app que o assistente indica ("resolve em Galeria → separador Texto alternativo") também viram botões, sem marca
// própria: reconhece-se o texto. Os caminhos têm um só dono, shared/app-places.js.

import { APP_PLACES, type AppPlace } from '../../../../shared/app-places.js';

export type { AppPlace };
export type AiLink = { chapter: number; block?: number } | { pdf: number } | { folio: number } | { place: AppPlace; label: string };
export type AiPiece = string | AiLink;

const TO = String.raw`\s*(?:→|->|>|,)\s*`;
const escape = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** O padrão de um caminho: os passos do meio podem faltar, "separador" é opcional e os nomes inconfundíveis dispensam o caminho. */
const patternOf = ({ path, bare }: { path: string[]; bare: boolean }) => {
    const last = escape(path[path.length - 1]).replace(/^separador /, '(?:separador\\s+)?');
    if (path.length === 1) return last;
    const lead = `${escape(path[0])}${TO}${path.slice(1, -1).map((step) => `(?:${escape(step)}${TO})?`).join('')}`;
    return bare ? `(?:${lead})?${last}` : `${lead}${last}`;
};
const PLACES = (Object.keys(APP_PLACES) as AppPlace[]).map((id): [AppPlace, string] => [id, patternOf(APP_PLACES[id])]);
// um grupo por sítio (pela ordem de PLACES); o negrito à volta do caminho sai com ele
const PLACE = new RegExp(String.raw`(\*\*)?(?:${PLACES.map(([, p]) => `(${p})`).join('|')})\1`, 'gi');

function splitPlaces(text: string): AiPiece[] {
    const out: AiPiece[] = [];
    let last = 0;
    for (const m of text.matchAll(PLACE)) {
        const i = PLACES.findIndex((_, n) => m[n + 2] !== undefined);
        if (m.index > last) out.push(text.slice(last, m.index));
        out.push({ place: PLACES[i][0], label: m[i + 2] });
        last = m.index + m[0].length;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
}

const LINK = /\[\[(?:cap:(\d+)(?:,\s*bloco:(\d+))?|(pdf|pag):(\d+))\]\]/g;

/** Parte o texto em pedaços: texto corrido e ligações, por ordem. */
export function splitLinks(text: string): AiPiece[] {
    const out: AiPiece[] = [];
    let last = 0;
    for (const m of text.matchAll(LINK)) {
        if (m.index > last) out.push(...splitPlaces(text.slice(last, m.index)));
        out.push(m[3] ? (m[3] === 'pdf' ? { pdf: Number(m[4]) } : { folio: Number(m[4]) }) : { chapter: Number(m[1]), ...(m[2] !== undefined && { block: Number(m[2]) }) });
        last = m.index + m[0].length;
    }
    if (last < text.length) out.push(...splitPlaces(text.slice(last)));
    return out;
}

const CHAPTER_LABEL_MAX = 28;
/** Título de capítulo no botão de uma ligação: inteiro se couber, senão cortado na última palavra inteira, com "…". */
export function chapterLabel(title: string): string {
    const t = title.replace(/^\[hidden\]/, '').trim();
    if (t.length <= CHAPTER_LABEL_MAX) return t;
    const cut = t.slice(0, CHAPTER_LABEL_MAX - 1);
    const space = cut.lastIndexOf(' ');
    return `${(space > 8 ? cut.slice(0, space) : cut).replace(/[\s,;:.·–-]+$/, '')}…`;
}

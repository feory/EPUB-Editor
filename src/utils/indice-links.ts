// Liga automaticamente as entradas do Índice do livro (página de conteúdo real, não o nav.xhtml
// do EPUB) aos capítulos correspondentes — e também às sub-secções dentro de cada capítulo
// (parágrafos "pseudo-heading" a negrito/itálico/maiúsculas inteiro, classe `p-bold`/`p-italic`/
// `p-bold-italic`/`p-uppercase`, ex. "Introdução", "Conclusão" — repetem-se em vários capítulos, por isso só se procura dentro do capítulo a que
// a entrada pertence no Índice, nunca no livro inteiro). Opera sobre `parts: string[]` (mesma
// forma que chapterSync.splitHtmlIntoParts()) — puro, sem DOM/pdfjs, testável com bun test.
//
// Os dois marcadores usados (`idx-link`, `chapter-anchor`) nunca são `<a>`: cleanHtml() apaga
// qualquer `<a>` em cada load/save/export (regex `links`), por isso um link real morreria na
// próxima gravação. Só viram `<a href>` no export (ver src/services/export/epub/index-links.ts).

import { classifyChapterPart, matchChapterMarkerElement, flattenHeadingText } from './chapters';
import { LEADING_FILLER_RE } from './chapter-filler';
import { decodeEntities } from './entities';
import {
    chapterTargetId, chapterOfTarget, subTargetId, pickedSubTargetId, pickedSubIdPattern, idxLinkHtml, chapterAnchorHtml,
    unwrapTrailingIdxLink, chapterAnchorIdAfter, manualAnchorRe, chapterAnchorRe, isAutoTarget, targetOf, IDX_LINK_SPAN_RE,
} from './indice-marker';

// Cópia deliberada do normalize() de page-list.ts (não está exportado de lá, e esse ficheiro é
// conceptualmente sobre PDF/páginas, não texto genérico). classifyChapterPart já faz
// decodeEntities ao título do capítulo — o texto do Índice/sub-heading vem HTML cru (ex.
// "Pref&aacute;cio") e precisa do mesmo decode antes de normalizar, senão "á" nunca bate com
// "&aacute;".
function normalizeText(s: string): string {
    return decodeEntities(s).toLowerCase().replace(/[^0-9a-zà-öø-ÿ]/g, '');
}

const MIN_TITLE = 3; // mesma guarda de extractChapterAnchors (page-list.ts)

// Linha do Índice impresso ("4. A Lua 35") tem o nº de página colado ao fim, sem separador —
// sobrevive ao normalizeText (mantém dígitos) e quebra o match de substring contra o título do
// capítulo; sem uso depois de ligado, por isso sai também do texto visível. Tira só o último
// grupo de dígitos precedido de espaço (fim de string, sem tags a seguir).
function stripTrailingPageNum(s: string): string {
    // O espaço antes do nº pode estar DENTRO de uma tag que fecha ("…indígenas </strong>317") —
    // a tag de fecho é mantida ($1$2), só o espaço+número saem.
    const WS = '(?:\\s|&nbsp;)';
    return s.replace(new RegExp(`(?:${WS}+((?:<\\/\\w+>)*)|((?:<\\/\\w+>)+)${WS}+)${WS}*\\d+${WS}*$`), '$1$2'); // &nbsp; chega como entidade, \\s não a apanha
}

// Casa nos dois sentidos: uma entrada do Índice pode ser mais longa que o título (prefixo
// "Capítulo N." + pontos de preenchimento + nº de página) OU mais curta (livros que partem um
// título composto em duas linhas do Índice, ex. "PARTE III" / "ECOLOGIAS DE SABERES JURÍDICOS"
// para um único heading "PARTE III  ECOLOGIAS DE SABERES JURÍDICOS").
function titlesMatch(lineNorm: string, titleNorm: string): boolean {
    return lineNorm.length >= MIN_TITLE && titleNorm.length >= MIN_TITLE &&
        (lineNorm.includes(titleNorm) || titleNorm.includes(lineNorm));
}

// Cópia deliberada de tocKeywords (src/services/import/pdf/heuristics.ts, módulo só de import de PDF) —
// match ANCORADO à string inteira, nunca confunde com "Índice Remissivo" (feature não
// relacionada, já servida por src/utils/index-cleaner.ts).
const TOC_TITLE = /^(índice|indice|sumário|sumario|conteúdo|conteudo|table of contents|contents)$/i;

// Usada pelo mini-menu do editor (setup.ts) para só mostrar "Ligar a capítulo…" dentro do
// capítulo Índice — evita duplicar TOC_TITLE ali.
export function isIndiceChapterTitle(title: string): boolean {
    return TOC_TITLE.test(title.trim());
}

// Comprimento do prefixo "marcador + heading" no início de uma part h1/h2/h3 — 0 se não houver
// heading real a seguir ao marcador (quebra sem título / marcador corrompido). Usada para filtrar
// os candidatos do automático em lote (linkIndiceEntries) — a ligação manual (linkOneIndiceEntry)
// não precisa do heading, só do marcador (matchChapterMarkerElement).
function headingPrefixLength(part: string): number {
    const marker = matchChapterMarkerElement(part);
    if (!marker) return 0;
    const after = part.slice(marker.raw.length);
    // Entre o marcador e o título há o enchimento de chapter-filler, e um título pode vir em dois (<h2>I</h2><h1>CÉU</h1>): o prefixo vai até ao
    // último título seguido.
    const lead = after.match(LEADING_FILLER_RE)![0];
    const HEADING = '<h[123][^>]*>[\\s\\S]*?<\\/h[123]>';
    const h = after.slice(lead.length).match(new RegExp(`^\\s*${HEADING}(?:\\s*${HEADING})*`, 'i'));
    return h ? marker.raw.length + lead.length + h[0].length : 0;
}

/** Estilos que a ligação em lote trata como subtítulo por omissão (o utilizador escolhe os seus no diálogo de "Ligações do Índice"). */
export const DEFAULT_SUBTITLE_STYLES: readonly string[] = ['p-bold', 'p-italic', 'p-bold-italic', 'p-uppercase'];

/** `<p class="… estilo …">…</p>` para qualquer um de `styles` (classe inteira: `p-sub` não apanha `p-sub-2`). Sem estilos, não casa com nada. */
function styleParagraphRe(styles: readonly string[]): RegExp {
    if (!styles.length) return /(?!)/g;
    const alt = styles.map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    return new RegExp(`<p\\b[^>]*\\bclass="(?:[^"]*\\s)?(?:${alt})(?:\\s[^"]*)?"[^>]*>([\\s\\S]*?)<\\/p>`, 'gi');
}

/** Classes de parágrafo usadas no livro (menos quebras, âncoras e notas), da mais usada para a menos — as candidatas a "estilo de subtítulo". */
export function listParagraphStyles(rawParts: string[]): { cls: string; count: number }[] {
    const counts = new Map<string, number>();
    for (const m of rawParts.join('').matchAll(/<p\b[^>]*\bclass="([^"]*)"/gi)) {
        for (const cls of m[1].split(/\s+/)) {
            if (cls && !/^(?:chapter-break.*|chapter-anchor|footnote.*)$/.test(cls)) counts.set(cls, (counts.get(cls) ?? 0) + 1);
        }
    }
    return [...counts].map(([cls, count]) => ({ cls, count })).sort((a, b) => b.count - a.count || a.cls.localeCompare(b.cls));
}

// O que é um subtítulo, para o lote e para o "Ligar a…": os h1/h2/h3 e os parágrafos com um dos `styles`, por ordem
// física, menos o título do próprio capítulo.
function subtitleBlocks(part: string, styles: readonly string[]): { start: number; end: number; inner: string }[] {
    const skip = headingPrefixLength(part);
    const headings = [...part.matchAll(/<(h[123])\b[^>]*>([\s\S]*?)<\/\1>/gi)].map(m => ({ m, inner: m[2] }));
    const styled = [...part.matchAll(styleParagraphRe(styles))].map(m => ({ m, inner: m[1] }));
    return [...headings, ...styled]
        .map(({ m, inner }) => ({ start: m.index, end: m.index + m[0].length, inner }))
        .filter(b => b.start >= skip)
        .sort((a, b) => a.start - b.start);
}

// O 1º subtítulo ainda não usado cujo texto bata com `lineNorm`. `used` evita casar o mesmo parágrafo físico com duas
// entradas diferentes do Índice.
function findSubHeading(partContent: string, lineNorm: string, used: Set<number>, styles: readonly string[]): { start: number; end: number; headingNorm: string } | null {
    for (const { start, end, inner } of subtitleBlocks(partContent, styles)) {
        if (used.has(start)) continue;
        const headingNorm = normalizeText(flattenHeadingText(inner));
        if (titlesMatch(lineNorm, headingNorm)) return { start, end, headingNorm };
    }
    return null;
}

// Os subtítulos que o "Ligar a…" mostra: `end` = onde a âncora entra, logo depois do bloco (a mesma posição do lote).
// Âncoras manuais (span.manual-anchor, inseridas no cursor — ver mceInsertAnchor em setup.ts) entram
// também, por posição física: já SÃO o destino (`id`), não precisam de âncora nova. Lidas à parte
// dos subtítulos porque podem estar DENTRO de um (h2, p-bold) — uma só regex engoliria o span.
function findSubtitles(part: string, styles: readonly string[]): { text: string; end: number; id?: string }[] {
    const found: { text: string; end: number; at: number; id?: string }[] = [];
    for (const { start, end, inner } of subtitleBlocks(part, styles)) {
        const text = decodeEntities(flattenHeadingText(inner)).trim(); // o HTML guarda "&ccedil;" etc.: o painel mostra texto
        if (normalizeText(text).length >= MIN_TITLE) found.push({ text, end, at: start });
    }
    let m: RegExpExecArray | null;
    const anchors = manualAnchorRe();
    while ((m = anchors.exec(part)) !== null) {
        const id = m[1].match(/\bid="([^"]+)"/)?.[1];
        if (id) found.push({ text: decodeEntities(m[1].match(/\bdata-label="([^"]*)"/)?.[1] ?? '').trim() || id, end: m.index + m[0].length, at: m.index, id });
    }
    return found.sort((x, y) => x.at - y.at);
}

// Subtítulos de todos os capítulos, para o dropdown "Ligar a…" do Índice (`index` = posição em
// findSubtitles desse capítulo, o que linkOneIndiceEntry recebe como `subIndex`).
export function listSubtitles(rawParts: string[], styles: readonly string[] = DEFAULT_SUBTITLE_STYLES): { chapterIndex: number; index: number; text: string; anchor?: true; id?: string }[] {
    return rawParts.flatMap((part, chapterIndex) =>
        findSubtitles(part, styles).map((s, index) => ({ chapterIndex, index, text: s.text, ...(s.id ? { anchor: true as const, id: s.id } : {}) })));
}

export interface LinkIndiceResult {
    parts: string[];
    linked: number;
    anchored: number;
}

/** `subtitleStyles`: classes de parágrafo que contam como subtítulo (as entradas do Índice sem capítulo próprio ligam-se a elas). */
export function linkIndiceEntries(rawParts: string[], subtitleStyles: readonly string[] = DEFAULT_SUBTITLE_STYLES): LinkIndiceResult {
    // Reexecução idempotente: as âncoras de capítulo tiram-se e voltam numeradas pela posição atual; as de subtítulo reaproveitam-se.
    // As páginas do Índice Remissivo, as ligações à mão e os destinos importados do EPUB não são do lote.
    const homeOf = new Map<string, number>(); // âncora de capítulo tirada → capítulo onde estava
    const parts = rawParts.map((p, i) => p.replace(chapterAnchorRe(), (m, id: string) => {
        if (id !== chapterTargetId(chapterOfTarget(id))) return m;
        homeOf.set(id, i);
        return '';
    }));
    const liveIds = new Set([...parts.join('').matchAll(/\b(id|data-page)="([^"]+)"/g)].map(m => (m[1] === 'id' ? m[2] : `page-${m[2]}`)));

    const classified = parts.map((p, i) => ({ i, ...classifyChapterPart(p, i) }));
    const prefixLen = new Map<number, number>();
    const candidates = classified.filter(c => {
        if (c.level === 'break' || normalizeText(c.title).length < MIN_TITLE) return false;
        const len = headingPrefixLength(parts[c.i]);
        if (len === 0) return false;
        prefixLen.set(c.i, len);
        return true;
    });

    const tocEntry = candidates.find(c => TOC_TITLE.test(c.title.trim()));
    if (!tocEntry) return { parts: rawParts, linked: 0, anchored: 0 };

    const targets = candidates.filter(c => c.i !== tocEntry.i);
    const tocPrefix = prefixLen.get(tocEntry.i)!;
    const before = parts[tocEntry.i].slice(0, tocPrefix);
    const body = parts[tocEntry.i].slice(tocPrefix);

    let linked = 0;
    let anchorSeq = 0;
    const anchoredChapters = new Set<number>();
    // por capítulo: âncoras de sub-secção a inserir (posição no conteúdo ORIGINAL desse capítulo)
    const subAnchorsByChapter = new Map<number, { pos: number; id: string }[]>();
    const usedSubHeadings = new Map<number, Set<number>>(); // capítulo → offsets de pseudo-heading já usados
    let currentChapter: (typeof targets)[number] | null = null;
    // Título composto partido em 2 linhas do Índice ("Capítulo 2" / "O fim do …? 51"): a linha
    // SEGUINTE a um match parcial ainda é o capítulo, não uma sub-secção (que, com o mesmo texto,
    // roubaria o pseudo-heading à entrada real da sub-secção, ex. "O fim do …?" repetido no corpo).
    let titleContinuation = false;
    // títulos repetidos entre atos/partes (ex. "Cena 1" em Ato I e Ato II) — busca do topo tem de
    // avançar SÓ para a frente pela ordem física do livro, senão toda a entrada repetida do
    // Índice ligava sempre ao 1º capítulo com esse título.
    let topSearchFrom = 0;

    const newBody = body.replace(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi, (whole, attrs, rawInner) => {
        let kept = false;        // já ligada a um destino que não é do lote: fica como está
        let previous = '';       // destino que já tinha: fica com ele se o lote não reconhecer a entrada
        let previousChapter = -1;
        const inner: string = rawInner.replace(IDX_LINK_SPAN_RE, (span: string, text: string) => {
            const target = targetOf(span);
            if (!isAutoTarget(target) && liveIds.has(target)) { kept = true; return span; }
            if (homeOf.has(target)) {
                previous = chapterTargetId(homeOf.get(target)!);
                previousChapter = homeOf.get(target)!;
            } else if (liveIds.has(target)) previous = target;
            return text;
        });
        const m = kept ? whole : `<p${attrs}>${inner}</p>`;
        const unmatched = () => {
            if (kept || !previous) return m;
            if (previousChapter >= 0) anchoredChapters.add(previousChapter);
            linked++;
            return `<p${attrs}>${idxLinkHtml(previous, inner)}</p>`;
        };
        const lineNorm = normalizeText(flattenHeadingText(inner));
        if (lineNorm.length < MIN_TITLE) return unmatched();

        // 1. entrada de topo (capítulo/parte) — muda o "capítulo corrente" para as sub-entradas seguintes
        let topTarget: (typeof targets)[number] | undefined;
        let topTargetIdx = -1;
        let topTargetNorm = '';
        for (let k = topSearchFrom; k < targets.length; k++) {
            const titleNorm = normalizeText(targets[k].title);
            if (titlesMatch(lineNorm, titleNorm)) {
                topTarget = targets[k];
                topTargetIdx = k;
                topTargetNorm = titleNorm;
                break;
            }
        }
        // Alvo de topo SALTADO (não é o próximo esperado) mas a linha também é uma sub-secção do
        // capítulo corrente (ex. "Conclusão" do Cap. 1 vs. capítulo final "Conclusão"): é a
        // sub-secção — senão o ponteiro saltava para o fim e o resto do Índice ficava por ligar.
        if (topTarget && currentChapter && topTargetIdx > topSearchFrom &&
            findSubHeading(parts[currentChapter.i], lineNorm, usedSubHeadings.get(currentChapter.i) ?? new Set<number>(), subtitleStyles)) {
            topTarget = undefined;
        }
        if (topTarget) {
            // Só avança o ponteiro quando a linha do Índice cobre o título inteiro. Uma linha mais
            // curta (título composto partido em duas linhas, ex. "PARTE III" / "ECOLOGIAS...")
            // ainda deixa o mesmo capítulo elegível para a linha seguinte.
            if (lineNorm.length >= topTargetNorm.length) topSearchFrom = topTargetIdx + 1;
            else titleContinuation = true;
            currentChapter = topTarget;
            linked++;
            if (kept) return m;
            anchoredChapters.add(topTarget.i);
            // Só tira o nº de página impresso ("Cena 1 23" → "Cena 1") quando a linha tem mesmo
            // mais do que o título. Se já for exatamente o título normalizado (reexecução sobre
            // uma entrada já ligada, sem nº de página — ex. "Cena 1"), NÃO mexe:
            // stripTrailingPageNum não distingue nº de página de nº que faça parte do próprio
            // título, e comia-o numa 2ª execução ("Cena 1" → "Cena").
            // Linha mais curta que o título (1ª metade de um título partido, "Capítulo 2") nunca
            // leva strip — o dígito final é do título, não um nº de página.
            const text = lineNorm.length <= topTargetNorm.length ? inner : stripTrailingPageNum(inner);
            return `<p${attrs}>${idxLinkHtml(chapterTargetId(topTarget.i), text)}</p>`;
        }

        const continuing = titleContinuation;
        titleContinuation = false;
        if (continuing && currentChapter && titlesMatch(normalizeText(stripTrailingPageNum(flattenHeadingText(inner))), normalizeText(currentChapter.title))) {
            linked++;
            if (kept) return m;
            return `<p${attrs}>${idxLinkHtml(chapterTargetId(currentChapter.i), stripTrailingPageNum(inner))}</p>`;
        }

        // 2. sub-entrada — só procura DENTRO do capítulo corrente (mesmo texto repete-se entre capítulos)
        if (currentChapter) {
            const used = usedSubHeadings.get(currentChapter.i) ?? new Set<number>();
            const match = findSubHeading(parts[currentChapter.i], lineNorm, used, subtitleStyles);
            if (match) {
                used.add(match.start);
                usedSubHeadings.set(currentChapter.i, used);
                linked++;
                if (kept) return m;
                let id = chapterAnchorIdAfter(parts[currentChapter.i], match.end);
                if (!id) {
                    do id = subTargetId(currentChapter.i, ++anchorSeq); while (liveIds.has(id));
                    const list = subAnchorsByChapter.get(currentChapter.i) ?? [];
                    list.push({ pos: match.end, id });
                    subAnchorsByChapter.set(currentChapter.i, list);
                }
                const text = lineNorm === match.headingNorm ? inner : stripTrailingPageNum(inner);
                return `<p${attrs}>${idxLinkHtml(id, text)}</p>`;
            }
        }
        return unmatched();
    });
    if (linked === 0) return { parts: rawParts, linked: 0, anchored: 0 };

    parts[tocEntry.i] = before + newBody;
    // Ligações de fora do Índice (outro capítulo que liga a um destino do lote): o capítulo tem de voltar a ter âncora.
    const outside = parts.flatMap((p, i) => (i === tocEntry.i ? [] : [...p.matchAll(IDX_LINK_SPAN_RE)].map(m => targetOf(m[0]))));
    for (const id of outside) if (homeOf.has(id)) anchoredChapters.add(homeOf.get(id)!);

    // insere as âncoras de cada capítulo (nível + sub-secções) numa só passagem, das posições
    // maiores para as menores — não desloca as posições ainda por inserir.
    const chaptersToPatch = new Set([...anchoredChapters, ...subAnchorsByChapter.keys()]);
    for (const chapterIdx of chaptersToPatch) {
        const insertions = (subAnchorsByChapter.get(chapterIdx) ?? []).slice();
        if (anchoredChapters.has(chapterIdx)) insertions.push({ pos: prefixLen.get(chapterIdx) ?? matchChapterMarkerElement(parts[chapterIdx])?.raw.length ?? 0, id: chapterTargetId(chapterIdx) });
        insertions.sort((a, b) => b.pos - a.pos);
        let content = parts[chapterIdx];
        for (const { pos, id } of insertions) {
            content = content.slice(0, pos) + chapterAnchorHtml(id) + content.slice(pos);
        }
        parts[chapterIdx] = content;
    }
    // As ligações de fora seguem o capítulo, cujo id pode ter mudado; as âncoras de subtítulo a que já nada liga saem.
    const used = new Set([...outside, ...[...parts[tocEntry.i].matchAll(IDX_LINK_SPAN_RE)].map(m => targetOf(m[0]))]);
    parts.forEach((p, i) => {
        parts[i] = p.replace(chapterAnchorRe(), (m, id: string) => (isAutoTarget(id) && id !== chapterTargetId(chapterOfTarget(id)) && !used.has(id) ? '' : m));
        if (i !== tocEntry.i && outside.length) parts[i] = parts[i].replace(/(<span\b(?=[^>]*\bidx-link\b)[^>]*\bdata-target=")([^"]+)"/g, (m, head: string, id: string) => (homeOf.has(id) ? `${head}${chapterTargetId(homeOf.get(id)!)}"` : m));
    });

    return { parts, linked, anchored: anchoredChapters.size };
}

export interface LinkOneEntryResult {
    parts: string[];
    ok: boolean;
    // Só presente quando ok:false — diz qual verificação falhou (mostrado na notificação, ver
    // handleLinkIndiceEntryManual em useEbookWork.ts), para diagnosticar sem adivinhar.
    reason?: 'index-out-of-range' | 'entry-paragraph-not-found' | 'target-marker-missing' | 'target-subtitle-missing' | 'entry-not-linked';
}

// Endereço de uma entrada do Índice = nº (0-based) do <p> em ORDEM DE DOCUMENTO, contando TODOS os <p>
// (também os dentro de caixas, células, itens de lista). Duas metades que têm de bater: `entryIndexOf`
// (o editor, sobre o DOM) e `findEntryParagraph` (as parts, sobre a string) — testadas juntas.
export function entryIndexOf(root: ParentNode, block: Element): number {
    return Array.from(root.querySelectorAll('p')).indexOf(block as HTMLParagraphElement);
}

function findEntryParagraph(content: string, pIndex: number): { start: number; end: number; attrs: string; inner: string } | null {
    const re = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi; // \b: não apanhar <pre>
    let m: RegExpExecArray | null;
    let count = -1;
    while ((m = re.exec(content)) !== null) {
        count++;
        if (count === pIndex) return { start: m.index, end: m.index + m[0].length, attrs: m[1], inner: m[2] };
    }
    return null;
}

// Liga UMA entrada do Índice ao capítulo `targetChapterIndex`, escolhida manualmente no editor
// (mini-menu "Ligar a capítulo…", ver setup.ts) — para os casos que o automático (acima) não
// apanha, ex. título da entrada e do capítulo não batem por texto. Ao contrário de
// linkIndiceEntries (lote, livro inteiro), toca só o parágrafo indicado — não mexe nas
// restantes ligações já feitas (automáticas ou manuais). `pIndex` é a posição (0-based) do <p>
// dentro do capítulo Índice, contando só <p> (mesma contagem que o botão do mini-menu faz no DOM
// sobre editor.getBody() — ver idxlinktarget em setup.ts).
//
// `subIndex` (opcional): em vez do início do capítulo, liga ao subtítulo nº `subIndex` dele (ver
// listSubtitles) — a âncora entra logo depois do bloco do subtítulo, ou reaproveita a que lá estiver.
export function linkOneIndiceEntry(rawParts: string[], indiceChapterIndex: number, pIndex: number, targetChapterIndex: number, subIndex?: number, styles: readonly string[] = DEFAULT_SUBTITLE_STYLES): LinkOneEntryResult {
    const entryContent = rawParts[indiceChapterIndex];
    const targetContent = rawParts[targetChapterIndex];
    if (entryContent === undefined || targetContent === undefined) return { parts: rawParts, ok: false, reason: 'index-out-of-range' };

    const found = findEntryParagraph(entryContent, pIndex);
    if (!found) return { parts: rawParts, ok: false, reason: 'entry-paragraph-not-found' };

    let id: string;
    let anchorPos = -1; // -1 = nada a inserir (âncora já existe)
    if (subIndex !== undefined) {
        const sub = findSubtitles(targetContent, styles)[subIndex];
        if (!sub) return { parts: rawParts, ok: false, reason: 'target-subtitle-missing' };
        const existing = sub.id ?? chapterAnchorIdAfter(targetContent, sub.end);
        if (existing) id = existing;
        else {
            const used = [...rawParts.join('').matchAll(pickedSubIdPattern(targetChapterIndex))].map(x => Number(x[1]));
            id = pickedSubTargetId(targetChapterIndex, Math.max(0, ...used) + 1);
            anchorPos = sub.end;
        }
    } else {
        // O nº no id é o da posição quando a âncora foi criada: entrando ou saindo capítulos deixa de bater. Usa-se a que o capítulo já tem; sem ela, um id livre.
        const marker = matchChapterMarkerElement(targetContent);
        const own = chapterTargetId(targetChapterIndex);
        const existing = (marker && chapterAnchorIdAfter(targetContent, marker.raw.length)) ?? chapterAnchorIdAfter(targetContent, headingPrefixLength(targetContent))
            ?? (targetContent.includes(`id="${own}"`) ? own : undefined);
        if (existing) id = existing;
        else if (!marker) return { parts: rawParts, ok: false, reason: 'target-marker-missing' }; // marcador corrompido/ausente
        else {
            const book = rawParts.join('');
            let n = targetChapterIndex;
            if (book.includes(`id="${own}"`)) for (n = rawParts.length; book.includes(`id="${chapterTargetId(n)}"`);) n++;
            id = chapterTargetId(n);
            // Logo a seguir ao MARCADOR (não headingPrefixLength: essa exige heading imediatamente a seguir, e pode haver uma imagem entre os dois).
            anchorPos = marker.raw.length;
        }
    }
    // religar: tira um idx-link já existente neste parágrafo antes de pôr o novo (só neste <p> —
    // nunca toca nas outras entradas do Índice).
    const newP = `<p${found.attrs}>${idxLinkHtml(id, unwrapTrailingIdxLink(found.inner))}</p>`;
    const parts = rawParts.slice();
    parts[indiceChapterIndex] = entryContent.slice(0, found.start) + newP + entryContent.slice(found.end);

    if (anchorPos >= 0) parts[targetChapterIndex] = targetContent.slice(0, anchorPos) + chapterAnchorHtml(id) + targetContent.slice(anchorPos);

    return { parts, ok: true };
}

// Tira a ligação de UMA entrada do Índice (volta a texto simples). A âncora no destino fica —
// pode ter outras ligações; apagá-la é à parte (botão "Remover âncora" no editor).
export function unlinkOneIndiceEntry(rawParts: string[], indiceChapterIndex: number, pIndex: number): LinkOneEntryResult {
    const entryContent = rawParts[indiceChapterIndex];
    if (entryContent === undefined) return { parts: rawParts, ok: false, reason: 'index-out-of-range' };
    const found = findEntryParagraph(entryContent, pIndex);
    if (!found) return { parts: rawParts, ok: false, reason: 'entry-paragraph-not-found' };
    const inner = unwrapTrailingIdxLink(found.inner);
    if (inner === found.inner) return { parts: rawParts, ok: false, reason: 'entry-not-linked' };
    const parts = rawParts.slice();
    parts[indiceChapterIndex] = entryContent.slice(0, found.start) + `<p${found.attrs}>${inner}</p>` + entryContent.slice(found.end);
    return { parts, ok: true };
}

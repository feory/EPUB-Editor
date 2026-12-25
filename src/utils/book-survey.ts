// Resumo do livro para a IA planear regras (book-rules.ts) sem ler o miolo: capítulos, que blocos existem (tag + classes,
// com contagem e exemplos de texto) e os estilos criados pelo utilizador. Poucos milhares de tokens num livro grande.
// Só conta os filhos diretos do corpo — o mesmo âmbito por omissão das regras.
import { classifyChapterPart, type ChapterLevel } from './chapters';
import { customStyleClasses } from './book-css';
import { readRuleBody } from './css-rule';
import { scanSpanStyles, type SpanStyleInfo } from './inline-styles';
import { auditBook, type BookAudit } from './book-audit';
import { HEADING_SELECTORS, selectorOf, classesForRules } from './book-styles';

export interface BookSurvey {
    chapters: { index: number; title: string; level: ChapterLevel }[];
    /** Por "tag.classe1.classe2" (classes por ordem alfabética), do mais frequente para o menos. */
    /** `inlineStyles`: os atributos style mais comuns nesse padrão (só se houver), para ver o aspeto que vem de style inline. */
    blocks: { key: string; count: number; inChapters: number; samples: string[]; inlineStyles?: { style: string; count: number }[] }[];
    /** Padrões que ficaram de fora do limite `maxBlocks` (os mais raros). */
    omittedBlocks: number;
    customStyles: string[];
    /** Os <span style="…"> mais comuns do livro (style, contagem, em que blocos): candidatos a virar estilo de caracteres. */
    inlineSpans: SpanStyleInfo[];
    /** Classes que as regras podem acrescentar (editor + estilos do utilizador). */
    allowedClasses: string[];
    /** Corpo da regra no CSS do livro, por classe ou título h1–h3 (só os que têm regra): o valor atual para quem edita estilos. */
    styleRules: Record<string, string>;
    /**
     * Tabelas (em qualquer sítio: também dentro de caixas e uniões), agrupadas pelo aspeto. `shape` "1x1" = uma só célula, que no
     * livro faz de caixa; `background`: cores de fundo das células (inline), da mais usada; `border`: a do style inline das células
     * ou, sem ela, a do CSS base das tabelas; `inside`: o bloco que a contém ("body" = de topo).
     */
    tables: { shape: '1x1' | 'grelha'; count: number; inChapters: number; background: string[]; border: string; inside: string[]; sizes: string[]; samples: string[] }[];
    /** Anomalias de formatação (títulos que saltam de nível, estilos inline isolados, estilos do utilizador sem uso): ver book-audit.ts. */
    audit: BookAudit;
}

const MAX_SAMPLES = 2;
const MAX_STYLES = 3;
const SAMPLE_LEN = 80;
const isMarker = (el: Element) => /\bchapter-(break|anchor)/.test(el.className);
/** A borda de todas as células no CSS base do EPUB (export/epub-service.ts: `table th, table td`). */
const BASE_TABLE_BORDER = '1px solid #333 (CSS base, em cada célula)';
const styleProp = (el: Element, re: RegExp) => (el.getAttribute('style') || '').split(';').map((d) => d.trim()).filter((d) => re.test(d.split(':')[0].trim()));
const elKey = (el: Element) => [el.tagName.toLowerCase(), ...Array.from(el.classList).sort()].join('.');

function surveyTables(docs: Document[]): BookSurvey['tables'] {
    const groups = new Map<string, BookSurvey['tables'][number] & { chapters: Set<number> }>();
    const byCount = (list: string[]) => [...list.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]).map(([x]) => x);
    docs.forEach((doc, ci) => {
        for (const t of Array.from(doc.body.querySelectorAll('table'))) {
            const rows = t.querySelectorAll('tr').length;
            const cells = Array.from(t.querySelectorAll('td,th'));
            const cols = rows ? Math.round(cells.length / rows) : 0;
            const shape = cells.length === 1 ? '1x1' : 'grelha';
            const background = byCount(cells.map((c) => styleProp(c, /^background(-color)?$/)[0]?.split(':')[1]?.trim()).filter((x): x is string => !!x));
            const border = byCount([t, ...cells].flatMap((c) => styleProp(c, /^border/)))[0] ?? BASE_TABLE_BORDER;
            const inside = t.parentElement && t.parentElement !== doc.body ? elKey(t.parentElement) : 'body';
            const key = [shape, [...background].sort().join(','), border].join('|');
            const g = groups.get(key) ?? { shape, count: 0, inChapters: 0, chapters: new Set<number>(), background, border, inside: [], sizes: [], samples: [] };
            g.count++;
            g.chapters.add(ci);
            if (!g.inside.includes(inside)) g.inside.push(inside);
            if (g.sizes.length < 5 && !g.sizes.includes(`${rows}x${cols}`)) g.sizes.push(`${rows}x${cols}`);
            const text = (t.textContent || '').replace(/\s+/g, ' ').trim().slice(0, SAMPLE_LEN);
            if (text && g.samples.length < MAX_SAMPLES) g.samples.push(text);
            groups.set(key, g);
        }
    });
    return [...groups.values()].sort((a, b) => b.count - a.count).map(({ chapters, ...g }) => ({ ...g, inChapters: chapters.size }));
}

// O último resumo: cada mensagem ao assistente pede-o, quase sempre sobre o mesmo livro.
let last: { parts: string[]; css: string; maxBlocks: number; survey: BookSurvey } | null = null;

export function surveyBook(parts: string[], customCss = '', maxBlocks = 60): BookSurvey {
    if (!(last?.css === customCss && last.maxBlocks === maxBlocks && last.parts.length === parts.length && last.parts.every((p, i) => p === parts[i])))
        last = { parts: [...parts], css: customCss, maxBlocks, survey: readBook(parts, customCss, maxBlocks) };
    return last.survey;
}

function readBook(parts: string[], customCss: string, maxBlocks: number): BookSurvey {
    const chapters = parts.map((p, index) => ({ index, ...classifyChapterPart(p, index) })).map(({ index, title, level }) => ({ index, title, level }));
    const seen = new Map<string, { count: number; chapters: Set<number>; samples: string[]; styles: Map<string, number> }>();

    const docs = parts.map((part) => new DOMParser().parseFromString(part, 'text/html'));
    docs.forEach((doc, ci) => {
        for (const el of Array.from(doc.body.children)) {
            if (isMarker(el)) continue;
            const key = elKey(el);
            const entry = seen.get(key) ?? { count: 0, chapters: new Set<number>(), samples: [], styles: new Map<string, number>() };
            entry.count++;
            entry.chapters.add(ci);
            const style = (el.getAttribute('style') || '').replace(/\s+/g, ' ').trim();
            if (style) entry.styles.set(style, (entry.styles.get(style) ?? 0) + 1);
            if (entry.samples.length < MAX_SAMPLES) {
                const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
                if (text && !entry.samples.includes(text.slice(0, SAMPLE_LEN))) entry.samples.push(text.slice(0, SAMPLE_LEN));
            }
            seen.set(key, entry);
        }
    });

    const allowedClasses = [...classesForRules(customCss)].sort();
    const all = [...seen].map(([key, v]) => ({ key, count: v.count, inChapters: v.chapters.size, samples: v.samples, ...(v.styles.size ? { inlineStyles: [...v.styles].sort((a, b) => b[1] - a[1]).slice(0, MAX_STYLES).map(([style, count]) => ({ style, count })) } : {}) })).sort((a, b) => b.count - a.count);
    return { chapters, blocks: all.slice(0, maxBlocks), omittedBlocks: Math.max(0, all.length - maxBlocks), customStyles: customStyleClasses(customCss), tables: surveyTables(docs), inlineSpans: scanSpanStyles(docs), allowedClasses, audit: auditBook(docs, customCss), styleRules: Object.fromEntries([...allowedClasses, ...HEADING_SELECTORS].map((c) => [c, readRuleBody(customCss, selectorOf(c))]).filter(([, body]) => body)) };
}

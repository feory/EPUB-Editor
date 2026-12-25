// Os três comandos do skill, sem disco nem consola: dados entram, dados saem.
//   analyzeBook(bytes, { baseStyles })              → { map, bodySize, alreadyOptimized, lineBreaks, endnotes }
//   convertBook(bytes, map, editorCss)              → { bytes, report }
//   verifyBook(originalBytes, optimizedBytes)       → VerifyReport
//   optimizeBook(bytes, map, editorCss, opts?)      → convert + verify + política: { bytes, report, verify, problems, warnings }  ("adaptar ao editor")
//   cleanAndVerify(bytes, opts?)                    → clean + verify + política, sem as classes do editor  ("optimizar")
// Adapters: a importação InDesign da app (HomePage) e a CLI do skill (.claude/skills/epub-indesign/optimize.ts).
// Os testes (tests/commands.test.ts) usam EPUBs mínimos construídos em memória.
import JSZip from 'jszip';
import { isToc, openBook, packEpub, serialize, type Resolve } from './book';
import { indesignTitle } from './titles';
import { chapterTitleOf } from '../../utils/chapter-title';
import { editorVocabulary } from './editor';
import { createCustomStyle } from '../../utils/book-css';
import { accessibilityGaps, missingAlt } from '../../utils/accessibility';
import { applyAlts, type Alts } from './alt-texts';
import { moveEndnotes, type Endnotes } from './endnotes';
import { replaceText, type Replacement } from './replace';
import { intentOf, isBold, isItalic, preservedOf, translateParagraph, translateSpan, type Props } from './translate';

const XHTML_NS = 'http://www.w3.org/1999/xhtml';
const EPUB_NS = 'http://www.idpf.org/2007/ops';
const BLOCK_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
type MapEntry = { target: string; origem?: string; count?: number; sample?: string; css?: string };
export type BookMap = { classes: Record<string, MapEntry> };
/** Target do mapa: o parágrafo fica com um estilo próprio do livro, com o nome e as propriedades do original. */
export const OWN_STYLE = '__own__';

// nome da classe do estilo próprio: sem acentos nem símbolos; os prefixos c-/b- são dos estilos de carácter/caixa do editor
const ownStyleName = (cls: string) => {
    const name = cls.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '-');
    return /^([cb]-|[\d-])/.test(name) ? `p-${name}` : name;
};
// as fontes do InDesign saem do EPUB, por isso o font-family não vai
const ownStyleBody = (p: Props) => Object.entries(p).filter(([k]) => k !== 'font-family').map(([k, v]) => `${k}: ${v};`).join(' ');

// só valores em `em` (ex. 1.5em); % e px de overrides do InDesign não contam como corpo de título
const em = (v?: string) => {
    const m = v?.match(/^(-?[\d.]+)(em)?$/);
    return m ? parseFloat(m[1]) : 0;
};

// Semântica sugerida (as classes do editor saem do CSS no convert; aqui só títulos/legendas/spans).
// ponytail: limiares simples; o mapa revisto e estilos-base.json é que mandam.
function suggest(tag: string, cls: string, p: Props, base: number): string {
    if (tag === 'span') {
        const out: string[] = [];
        if (isBold(p)) out.push('b');
        if (isItalic(p)) out.push('i');
        if (/underline/.test(p['text-decoration'] ?? '')) out.push('u');
        if (/super/.test(p['vertical-align'] ?? '')) out.push('sup');
        else if (/sub/.test(p['vertical-align'] ?? '')) out.push('sub');
        if (/small-caps/.test(p['font-variant'] ?? '')) out.push('small-caps');
        return out.join(' ');
    }
    if (/legenda/i.test(cls)) return 'p-legendas';
    const size = (em(p['font-size']) || base) / base;
    if (size >= 1.6) return 'h1';
    // subtítulo dentro do capítulo → h3 (h2 viraria capítulo no editor); só pelo tamanho, nunca pelo nome:
    // texto ao tamanho do corpo fica automático (negrito/itálico → p-bold/p-italic na tradução)
    if (size >= 1.1) return 'h3';
    return '';
}

const RELEVANT = ['font-size', 'font-weight', 'font-style', 'font-variant', 'text-align', 'text-indent',
    'margin-left', 'margin-top', 'margin-bottom', 'text-transform', 'vertical-align', 'color'];
const cssSummary = (p: Props) => RELEVANT.filter(k => p[k] && !/^(normal|none|0|#000000)$/.test(p[k]))
    .map(k => `${k}:${p[k]}`).join('; ');

// ---------- analyze ----------
// baseStyles = estilos-base.json (regras da casa), antes da heurística do CSS. O que o livro precisar a mais
// decide-se no modal da importação (não é guardado: cada livro é importado uma vez).
// EPUB já no formato da app (ex. já optimizado): o CSS do próprio EPUB é o do editor e todas as classes do
// texto existem nele. Não há nada a traduzir — e traduzir de novo estragava os títulos (h1/h3 já não têm o
// estilo do InDesign de onde a regra os deduz), por isso o convert devolve o EPUB tal e qual.
function isAlreadyOptimized(book: OpenBook) {
    const vocabulary = editorVocabulary(book.css);
    if (!vocabulary.has('p-indent')) return false; // CSS não é o do editor
    return book.documents.every(({ doc }) => Array.from(doc.querySelectorAll('body [class]'))
        .every(el => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean).every(c => vocabulary.has(c))));
}

const escapeXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unescapeXml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const DC = (name: string) => new RegExp(`(<dc:${name}\\b[^>]*>)([\\s\\S]*?)(</dc:${name}>)`);
// o identificador que é o ISBN: o 1.º que não é urn:uuid e tem dígitos (a mesma leitura da importação)
const ISBN_ID = /(<dc:identifier\b[^>]*>)(?!\s*urn:uuid:)([^<]*\d{8}[^<]*|[^<]*\d[\d-]{8,}[^<]*)(<\/dc:identifier>)/i;
const metadataOf = (opf: string) => {
    const dc = (name: string) => unescapeXml(opf.match(DC(name))?.[2].trim() ?? '');
    return { title: dc('title'), author: dc('creator'), publisher: dc('publisher'), isbn: opf.match(ISBN_ID)?.[2].trim() ?? '', language: dc('language') };
};
// ISBN escrito na ficha técnica (sugestão quando o OPF não o traz); `re` apanha o e-ISBN ou o ISBN sem "e-" (edição impressa)
function isbnInText(documents: { doc: Document }[], re = /e-?ISBN\W*(97[89][\d -]{10,16})/i) {
    for (const { doc } of documents) {
        const found = doc.querySelector('body')!.textContent!.match(re)?.[1].replace(/\D/g, '');
        if (found?.length === 13) return found;
    }
    return '';
}
// texto da ficha técnica (1.º documento com ©/ISBN/Depósito legal/Título original), em linhas, para o assistente ler
// e propor título, autor, editora e ISBN em falta; '' se não houver. shortcut: corta aos 1500 caracteres, alargar se faltar algo.
function fichaTecnicaText(documents: { doc: Document }[]) {
    for (const { doc } of documents) {
        const body = doc.querySelector('body')!;
        if (!/©|ISBN|Dep[óo]sito legal|T[íi]tulo original/i.test(body.textContent ?? '')) continue;
        const lines = Array.from(body.querySelectorAll('p, h1, h2, h3, li, div')).filter((e) => !e.querySelector('p, h1, h2, h3, li, div'))
            .map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);
        return lines.join('\n').slice(0, 1500);
    }
    return '';
}
const PRINT_ISBN = /(?<!e-?)ISBN\W*(97[89][\d -]{10,16})/i;
type BookMetadataChange = { title?: string; author?: string; publisher?: string; isbn?: string; language?: string };
// metadados pedidos pelo utilizador (o InDesign põe o nome do ficheiro como título e não traz autor, editora nem ISBN);
// pageBreakSource sai sempre sem o espaço que o InDesign mete em "urn:isbn: 978…"
function setMetadata(source: string, { title, author, publisher, isbn, language }: BookMetadataChange) {
    const opf = source.replace(/(property="pageBreakSource"[^>]*>\s*urn:isbn:)\s+/i, '$1');
    const put = (out: string, name: string, value: string) => DC(name).test(out)
        ? out.replace(DC(name), (_, open: string, __, close: string) => open + escapeXml(value) + close)
        : out.replace('</metadata>', `  <dc:${name}>${escapeXml(value)}</dc:${name}>\n  </metadata>`);
    let out = title ? put(opf, 'title', title) : opf;
    if (author) out = put(out, 'creator', author);
    if (publisher) out = put(out, 'publisher', publisher);
    if (language) out = put(out, 'language', language);
    if (isbn) {
        out = ISBN_ID.test(out) ? out.replace(ISBN_ID, (_, open: string, __, close: string) => open + isbn + close)
            : out.replace('</metadata>', `  <dc:identifier id="isbn-id">${isbn}</dc:identifier>\n  </metadata>`);
    }
    return out;
}

export type OpenBook = Awaited<ReturnType<typeof openBook>>;

/** `book` = o mesmo livro já aberto (só leitura aqui), para quem também precisa dele noutra análise. */
export async function analyzeBook(bytes: Uint8Array, opts: { baseStyles: Record<string, string>; book?: OpenBook }) {
    const book = opts.book ?? await openBook(bytes);
    const { documents, resolve, bodySize: base } = book;
    const baseLookup = new Map(Object.entries(opts.baseStyles).map(([k, v]) => [k.toLowerCase(), v]));

    const found = new Map<string, { count: number; sample: string }>();
    for (const { doc } of documents) {
        for (const el of Array.from(doc.querySelectorAll('p[class], span[class]'))) {
            for (const t of el.getAttribute('class')!.split(/\s+/).filter(Boolean)) {
                const key = `${el.localName}.${t}`;
                const e = found.get(key) ?? { count: 0, sample: '' };
                e.count++;
                if (!e.sample) e.sample = (el.textContent ?? '').trim().slice(0, 70);
                found.set(key, e);
            }
        }
    }

    const classes: Record<string, MapEntry> = {};
    for (const [key, { count, sample }] of [...found].sort((a, b) => b[1].count - a[1].count)) {
        const [tag, cls] = [key.slice(0, key.indexOf('.')), key.slice(key.indexOf('.') + 1)];
        const p = resolve(tag, [cls]);
        const fromBase = baseLookup.get(key.toLowerCase());
        classes[key] = {
            target: fromBase ?? suggest(tag, cls, p, base),
            origem: fromBase !== undefined ? 'base' : 'css',
            count, sample, css: cssSummary(p),
        };
    }
    // <br/> do paginador, por tipo (contagem + 1.º exemplo) — para PERGUNTAR antes de juntar
    const isHeading = (p: Element) => (p.getAttribute('class') ?? '').split(/\s+/)
        .some(c => /(^|\s)h[1-6](\s|$)/.test(classes[`p.${c}`]?.target ?? ''));
    const breaks = new Map<LineBreakKind, LineBreakSummary>();
    for (const { doc } of documents) {
        for (const { a, b, kind } of lineBreaksIn(doc.querySelector('body')!, isHeading)) {
            const e = breaks.get(kind);
            if (e) { e.count++; continue; }
            const [left, right] = [a.slice(-30), b.slice(0, 25)];
            const { glue, rest } = joinParts(right, kind);
            const { type, action } = LINE_BREAK_LABELS[kind];
            breaks.set(kind, { kind, type, action, count: 1, left, right, glue, rest,
                label: `${type.toLowerCase()} → ${action}`, before: `…${left}⏎${right}…`, after: `…${left}${glue}${rest}…` });
        }
    }
    const lineBreaks = [...breaks.values()].sort((p, q) => q.count - p.count);
    const { endnotes } = await moveEndnotes(bytes); // ensaio: o resultado só se aplica no optimizeBook, a pedido
    return { map: { classes } as BookMap, bodySize: base, alreadyOptimized: isAlreadyOptimized(book), lineBreaks, endnotes, metadata: { ...metadataOf(book.opf), isbnInText: isbnInText(documents), isbnPrintInText: isbnInText(documents, PRINT_ISBN), fichaTecnica: fichaTecnicaText(documents) } };
}

// ---------- convert ----------
// Quebras de linha forçadas do paginador (<br/> a meio de parágrafos e notas; títulos como "I<br/>TÍTULO" nunca).
// Regra para todos os livros, mas SÓ aplicada se o utilizador aceitar: o analyze conta os casos por tipo (com um
// exemplo de cada) para a pergunta — modal da app ou skill — e o convert junta-os com joinLineBreaks: true.
export type LineBreakKind = 'meio-da-frase' | 'fim-da-frase' | 'hifen-repetido' | 'barra-repetida' | 'hifen-no-fim' | 'pontas';
export const LINE_BREAK_LABELS: Record<LineBreakKind, { type: string; action: string }> = {
    'meio-da-frase': { type: 'A meio da frase', action: 'passa a espaço' },
    'fim-da-frase': { type: 'Depois do fim da frase', action: 'passa a espaço' },
    'hifen-repetido': { type: 'Hífen repetido na linha seguinte', action: 'fica um hífen' },
    'barra-repetida': { type: 'Barra repetida na linha seguinte', action: 'fica uma barra' },
    'hifen-no-fim': { type: 'Hífen no fim da linha', action: 'junta, mantém o hífen' },
    'pontas': { type: 'No início ou fim do parágrafo', action: 'sai' },
};
// Exemplo em partes para a UI realçar a junção: antes = left ⏎ right; depois = left + glue + rest.
// label/before/after = o mesmo em texto (CLI).
export type LineBreakSummary = {
    kind: LineBreakKind; type: string; action: string; count: number;
    left: string; right: string; glue: string; rest: string;
    label: string; before: string; after: string;
};

function breakKind(a: string, b: string): LineBreakKind {
    if (!a || !b) return 'pontas';
    if (a.endsWith('-') && b.startsWith('-')) return 'hifen-repetido';
    if (a.endsWith('/') && b.startsWith('/')) return 'barra-repetida';
    if (a.endsWith('-')) return 'hifen-no-fim';
    return /[.!?…»”)]$/.test(a) ? 'fim-da-frase' : 'meio-da-frase';
}
// o que fica entre as duas linhas (glue) e o resto da 2.ª linha depois de juntar
const joinParts = (b: string, kind: LineBreakKind) =>
    kind === 'hifen-repetido' || kind === 'barra-repetida' ? { glue: '', rest: b.slice(1) }
        : kind === 'hifen-no-fim' || kind === 'pontas' ? { glue: '', rest: b } : { glue: ' ', rest: b };

// texto vizinho do <br> dentro do parágrafo (desce pelos spans/sup)
function edgeText(node: Node | null, last: boolean): Text | null {
    if (!node) return null;
    if (node.nodeType === 3) return node as Text;
    const kids = Array.from(node.childNodes);
    for (const k of last ? kids.reverse() : kids) { const t = edgeText(k, last); if (t) return t; }
    return null;
}
function besideBr(br: Element, before: boolean): Text | null {
    for (let n: Node | null = br; n && n.nodeName.toLowerCase() !== 'p'; n = n.parentNode) {
        for (let s = before ? n.previousSibling : n.nextSibling; s; s = before ? s.previousSibling : s.nextSibling) {
            const t = edgeText(s, before);
            if (t) return t;
        }
    }
    return null;
}
// <br> dentro de <p> (texto e notas); `skip` = parágrafos que vão ser títulos (no original ainda são <p>)
function breakAt(br: Element) {
    const prev = besideBr(br, true), next = besideBr(br, false);
    const a = prev?.data.trimEnd() ?? '', b = next?.data.trimStart() ?? '';
    return { br, prev, next, a, b, kind: breakKind(a, b) };
}
const lineBreaksIn = (body: Element, skip: (p: Element) => boolean = () => false) =>
    Array.from(body.querySelectorAll('p br')).filter(br => !skip(br.closest('p')!)).map(breakAt);
// "a<br/>b" → "a b"; "não-<br/>-instr." → "não-instr."; "a/<br/>/b" → "a/b"; "pseudo-<br/>prof." → "pseudo-prof."
function joinLineBreaks(body: Element) {
    // um a um, lido na hora: o texto entre dois <br> muda quando o 1.º é juntado
    for (const el of Array.from(body.querySelectorAll('p br'))) {
        const { br, prev, next, a, b, kind } = breakAt(el);
        if (kind === 'meio-da-frase' || kind === 'fim-da-frase') {
            if (/\s$/.test(prev!.data) || /^\s/.test(next!.data)) br.remove(); // já há espaço
            else br.replaceWith(br.ownerDocument.createTextNode(' '));
        } else {
            if (prev) prev.data = a;
            if (next) next.data = kind === 'hifen-repetido' || kind === 'barra-repetida' ? b.slice(1) : b;
            br.remove();
        }
    }
}
function moveChildren(from: Element, to: Node) {
    while (from.firstChild) to.appendChild(from.firstChild);
}
function unwrap(el: Element) {
    while (el.firstChild) el.parentNode!.insertBefore(el.firstChild, el);
    el.remove();
}
function rename(el: Element, tag: string): Element {
    const n = el.ownerDocument.createElementNS(XHTML_NS, tag);
    for (const a of Array.from(el.attributes)) n.setAttribute(a.name, a.value);
    moveChildren(el, n);
    el.replaceWith(n);
    return n;
}

/** `from` vai sair: o id a que alguma ligação aponta passa para `to` (com id próprio, para uma âncora vazia no início dele). */
function moveId(from: Element, to: Element | null, referenced: Set<string>) {
    const id = from.getAttribute('id') ?? '';
    if (!to || !referenced.has(id)) return;
    if (!to.hasAttribute('id')) { to.setAttribute('id', id); return; }
    const a = to.ownerDocument.createElementNS(XHTML_NS, 'a');
    a.setAttribute('id', id);
    if (BLOCK_TAGS.has(to.localName)) to.prepend(a); else to.before(a);
}

const NOTE = 'aside, div.footnote'; // nota já convertida

// Notas InDesign (a._idFootnoteLink + section._idFootnotes > li) → modelo da app:
// sup>a[noteref] no corpo; div.footnotes-section > div.footnote no fim (o importador lê ambos).
// <div> e não <aside>: leitores como o Apple Books escondem <aside epub:type="footnote">.
function convertFootnotes(doc: Document, body: Element): number {
    const swap = (old: Element, attrs: Record<string, string>) => {
        const a = doc.createElementNS(XHTML_NS, 'a');
        if (old.getAttribute('id')) a.setAttribute('id', old.getAttribute('id')!);
        a.setAttribute('href', old.getAttribute('href') ?? '');
        for (const [k, v] of Object.entries(attrs)) {
            if (k === 'epub:type') a.setAttributeNS(EPUB_NS, k, v); else a.setAttribute(k, v);
        }
        moveChildren(old, a);
        old.replaceWith(a);
    };
    body.querySelectorAll('a._idFootnoteLink').forEach(a => swap(a, { 'epub:type': 'noteref', role: 'doc-noteref' }));
    let notes = 0;
    for (const section of Array.from(body.querySelectorAll('section._idFootnotes'))) {
        const wrap = doc.createElementNS(XHTML_NS, 'div');
        wrap.setAttribute('class', 'footnotes-section');
        for (const li of Array.from(section.querySelectorAll('li._idFootnote'))) {
            li.querySelectorAll('a._idFootnoteAnchor').forEach(a => swap(a, { role: 'doc-backlink' }));
            const def = doc.createElementNS(XHTML_NS, 'div');
            def.setAttribute('id', li.getAttribute('id') ?? '');
            def.setAttributeNS(EPUB_NS, 'epub:type', 'footnote');
            def.setAttribute('role', 'doc-footnote');
            def.setAttribute('class', 'footnote');
            for (const node of Array.from(li.childNodes)) if (node.nodeType === 1) def.appendChild(node);
            wrap.appendChild(def);
            notes++;
        }
        section.replaceWith(wrap);
    }
    return notes;
}

// Modelo de notas da app: o nº (noteref/backlink) tem de estar dentro de <sup>
function wrapNoteLinks(doc: Document, body: Element) {
    for (const a of Array.from(body.querySelectorAll('a[role="doc-noteref"], a[role="doc-backlink"]'))) {
        if (a.closest('sup')) continue;
        const sup = doc.createElementNS(XHTML_NS, 'sup');
        a.replaceWith(sup);
        sup.appendChild(a);
    }
}

/** Só as notas no modelo da app, para o validador as contar num EPUB do InDesign por converter (senão via 0 notas).
 *  Sem notas do InDesign devolve os bytes como vieram. O resultado é para validar, não para entregar. */
export async function toAppNotes(bytes: Uint8Array) {
    const { zip, opfDir, documents } = await openBook(bytes);
    let changed = false;
    for (const { href, doc, raw } of documents) {
        if (!/_idFootnote/.test(raw)) continue;
        const body = doc.querySelector('body')!;
        convertFootnotes(doc, body);
        wrapNoteLinks(doc, body);
        // o <span> do InDesign à volta do nº sai: o importador só reconhece o nº com o <sup> no início da nota
        for (const sup of Array.from(body.querySelectorAll('sup'))) {
            while (sup.parentElement?.localName === 'span' && sup.parentElement.textContent === sup.textContent) sup.parentElement.replaceWith(sup);
        }
        zip.file(opfDir + href, `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n${serialize(doc.documentElement).replace(/&nbsp;/g, '&#160;')}\n`);
        changed = true;
    }
    return changed ? packEpub(zip) : bytes;
}

function convertBody(doc: Document, map: BookMap, resolve: Resolve, base: number, front: boolean, vocabulary: Set<string>,
    referenced: Set<string>, missing: Set<string>, used: Map<string, Map<string, number>>, ownStyles: Map<string, string>, toc: boolean) {
    const body = doc.querySelector('body')!;
    const notes = convertFootnotes(doc, body);
    const targetOf = (key: string) => {
        const e = map.classes[key];
        if (!e) { missing.add(key); return ''; }
        return e.target;
    };
    const note = (orig: string, out: string) => { // relatório estilo original → estilo do editor
        const m = used.get(orig) ?? new Map<string, number>();
        m.set(out, (m.get(out) ?? 0) + 1);
        used.set(orig, m);
    };

    // 1) resolver o CSS do InDesign de cada elemento ANTES de mexer na árvore
    const own = new Map<Element, { tokens: string[]; full: Props; own: Props }>();
    for (const el of Array.from(body.querySelectorAll('*'))) {
        const tokens = (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
        const full = resolve(el.localName, tokens, el.getAttribute('style') ?? '', el.getAttribute('id') ?? '');
        const baseP = resolve(el.localName, []);
        own.set(el, { tokens, full, own: Object.fromEntries(Object.entries(full).filter(([k, v]) => baseP[k] !== v)) });
    }

    // 2) do mais interior para o exterior
    for (const el of Array.from(body.querySelectorAll('*')).reverse()) {
        const tag = el.localName;
        const info = own.get(el)!;
        el.removeAttribute('style');
        if (el.matches('aside, div.footnote, div.footnotes-section')) continue; // nossos (aside: EPUB já convertido antes)

        if (BLOCK_TAGS.has(tag)) {
            // estilo próprio (notas e tabelas seguem o estilo do editor; nome igual a classe do editor → automático)
            const ownToken = !el.closest(`${NOTE}, td, th`) && info.tokens.find(t => targetOf(`${tag}.${t}`) === OWN_STYLE);
            if (ownToken && !vocabulary.has(ownStyleName(ownToken))) {
                const name = ownStyleName(ownToken);
                ownStyles.set(name, ownStyleBody(resolve(tag, [ownToken])));
                el.setAttribute('class', name);
                note(`${tag}.${info.tokens.join('.')}`, `p.${name}`);
                if (tag !== 'p') rename(el, 'p');
                continue;
            }
            const r = translateParagraph(intentOf(info.full, base), {
                targets: info.tokens.map(t => targetOf(`${tag}.${t}`)),
                where: el.closest(NOTE) ? 'note' : el.closest('td, th') ? 'table' : 'body',
                frontMatter: front, toc, text: el.textContent ?? '', vocabulary,
            });
            if ('remove' in r) { el.remove(); continue; }
            if (r.classes.length) el.setAttribute('class', r.classes.join(' ')); else el.removeAttribute('class');
            if (r.align) el.setAttribute('style', `text-align: ${r.align};`);
            note(`${tag}.${info.tokens.join('.')}`, `${r.tag}${r.classes.length ? '.' + r.classes.join('.') : ''}${r.align ? ` [${r.align}]` : ''}`);
            if (r.tag !== tag) rename(el, r.tag);
            continue;
        }

        if (tag === 'span') {
            const r = translateSpan(info.own, info.tokens.map(t => targetOf(`span.${t}`)));
            if ('remove' in r) { el.remove(); continue; }
            const { wraps, classes: spanCls } = r;
            el.removeAttribute('class');
            if (spanCls.length) el.setAttribute('class', spanCls.join(' '));
            if (wraps.length) {
                const outer = doc.createElementNS(XHTML_NS, wraps[0]);
                let cur = outer;
                for (const w of wraps.slice(1)) { const n = doc.createElementNS(XHTML_NS, w); cur.appendChild(n); cur = n; }
                el.replaceWith(outer);
                cur.appendChild(el);
            }
            if (!el.attributes.length) unwrap(el); // span sem classe nem id/lang/epub:type
            continue;
        }

        // <a class> do InDesign: o realce que o CSS lhe dá passa para dentro da ligação
        if (tag === 'a' && info.tokens.length && el.childNodes.length) {
            const { wraps, classes } = translateSpan(info.own, ['b i small-caps']) as { wraps: string[]; classes: string[] };
            for (const w of [...classes.map(() => 'span'), ...wraps.reverse()]) {
                const inner = doc.createElementNS(XHTML_NS, w);
                if (w === 'span') inner.setAttribute('class', classes.join(' '));
                moveChildren(el, inner);
                el.appendChild(inner);
            }
        }
        // restantes (div, img, table, td, ul, li, a…): sem classes — o CSS do editor trata do aspecto
        el.removeAttribute('class');
        if (tag === 'div' && el.getAttribute('role') !== 'doc-pagebreak') {
            // id referenciado (nav/links) passa para o 1º elemento de dentro; o contentor sai sempre
            const id = el.getAttribute('id') ?? '', first = el.firstElementChild;
            if (referenced.has(id) && first && !first.hasAttribute('id')) first.setAttribute('id', id);
            if (!referenced.has(id) || first?.getAttribute('id') === id) unwrap(el);
        }
        // âncoras de texto vazias sem id (as com id ficam: são pontos de ligação)
        if (tag === 'a' && !el.hasAttribute('href') && !el.childNodes.length && !el.hasAttribute('id')) el.remove(); // âncora com id fica, referenciada ou não
    }

    wrapNoteLinks(doc, body);
    // Quebras de página: <div> → <span> (o editor só lê spans); soltas entre parágrafos entram no bloco seguinte
    for (const d of Array.from(body.querySelectorAll('[role="doc-pagebreak"]'))) {
        const span = d.localName === 'span' ? d : rename(d, 'span');
        // a quebra tem de ficar vazia: o InDesign às vezes mete lá dentro o nº da nota → vai junto, a seguir
        const inner = Array.from(span.childNodes);
        const loose = ['body', 'aside', 'div', 'section'].includes(span.parentElement!.localName);
        const next = span.nextElementSibling, prev = span.previousElementSibling;
        if (loose && next && BLOCK_TAGS.has(next.localName)) next.prepend(span, ...inner);
        else if (loose && prev && BLOCK_TAGS.has(prev.localName)) prev.append(span, ...inner); // fim de nota/secção
        else span.after(...inner);
    }
    // Parágrafos/títulos vazios (espaçamento à mão no InDesign) → p-top no parágrafo seguinte, como no editor
    for (const p of Array.from(body.querySelectorAll('p, h1, h2, h3, h4, h5, h6'))) {
        if ((p.textContent ?? '').trim() || p.querySelector('img, br')) continue;
        const next = p.nextElementSibling;
        moveId(p, next ?? p.previousElementSibling, referenced);
        if (next?.localName === 'p' && !/\bp-(top|space)\b/.test(next.getAttribute('class') ?? '')) {
            next.setAttribute('class', `${next.getAttribute('class') ?? ''} p-top`.trim());
        }
        // quebras de página que lá estejam vão para o início do bloco seguinte (o título continua a abrir o ficheiro)
        if (next && BLOCK_TAGS.has(next.localName)) next.prepend(...Array.from(p.childNodes));
        else p.after(...Array.from(p.childNodes));
        p.remove();
    }
    // <h1> seguidos (abertura + título) → um só <h1>A<br/>B</h1> (convenção do editor), senão 2 capítulos
    for (const h of Array.from(body.querySelectorAll('h1')).reverse()) {
        const prev = h.previousElementSibling;
        if (prev?.localName !== 'h1') continue;
        prev.appendChild(doc.createElementNS(XHTML_NS, 'br'));
        moveChildren(h, prev);
        moveId(h, prev, referenced);
        h.remove();
    }
    return notes;
}

// Imagens com altura em % do ecrã (vh): escolhida pelo utilizador num teste no Adobe Digital Editions e no Apple Books
// (com largura em % ou max-width ficavam grandes num ou pequenas no outro). object-fit evita a deformação quando o
// max-width corta a largura. O style passa pela importação e pelo export da app. Imagens no meio de texto não mudam.
function sizeImages(body: Element, vh: number) {
    for (const img of Array.from(body.querySelectorAll('img'))) {
        if (img.closest('p, h1, h2, h3, h4, h5, h6')?.textContent?.trim()) continue;
        img.setAttribute('style', `height: ${vh}vh; width: auto; max-width: 100%; object-fit: contain;`);
    }
}

// Nomes de imagem com caracteres estranhos (parênteses, espaços, acentos) → só letras, números, "." "_" "-"; o ficheiro,
// o OPF e todas as referências mudam juntos. Únicos também depois do id que a importação deles deriva ("." = "_").
async function simplifyImageNames(zip: JSZip, opfDir: string, items: { raw: string; href: string; type: string }[], opf: string) {
    const split = (href: string) => href.match(/^(.*\/)?([^/]*?)(\.[^./]*)?$/)!.slice(1).map(s => s ?? '');
    const key = (base: string) => base.replace(/[^A-Za-z0-9_-]/g, '_').toLowerCase();
    const images = items.filter(i => i.type.startsWith('image/'));
    const taken = new Set(images.map(i => key(split(i.href)[1])));
    const renamed = new Map<string, string>(); // caminho no zip → novo nome do ficheiro
    const list: [string, string][] = [];
    for (const item of images) {
        const [dir, base, ext] = split(item.href);
        const file = zip.file(opfDir + item.href);
        if (!file || !/[^A-Za-z0-9._-]/.test(base)) continue;
        const clean = base.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_')
            .replace(/_{2,}/g, '_').replace(/^[_.]+|[_.]+$/g, '') || 'imagem';
        let name = clean;
        for (let n = 2; taken.has(key(name)); n++) name = `${clean}-${n}`;
        taken.add(key(name));
        zip.file(opfDir + dir + name + ext, await file.async('uint8array'));
        zip.remove(opfDir + item.href);
        renamed.set(opfDir + item.href, name + ext);
        opf = opf.replace(item.raw, item.raw.replace(/\bhref="[^"]*"/, `href="${dir}${name}${ext}"`));
        list.push([base + ext, name + ext]);
    }
    if (!renamed.size) return { opf, list };
    for (const doc of Object.values(zip.files).filter(f => /\.(x?html|svg|ncx)$/i.test(f.name))) {
        const text = await doc.async('text');
        const out = text.replace(/\b(src|href)="([^"#?:]+)"/g, (all, attr: string, ref: string) => {
            const path = new URL(ref, `file:///${encodeURI(doc.name)}`).pathname.slice(1);
            const name = renamed.get(decodeURIComponent(path));
            return name ? `${attr}="${ref.slice(0, ref.lastIndexOf('/') + 1)}${name}"` : all;
        });
        if (out !== text) zip.file(doc.name, out);
    }
    return { opf, list };
}

// encryption.xml (fontes ofuscadas do InDesign) não pode apontar para ficheiros apagados
async function dropEncryptionEntries(zip: JSZip, removed: Set<string>) {
    const path = 'META-INF/encryption.xml';
    const xml = await zip.file(path)?.async('text');
    if (!xml) return;
    const out = xml.replace(/<((?:[\w-]+:)?EncryptedData)\b[\s\S]*?<\/\1>\s*/g, entry => {
        const uri = entry.match(/CipherReference\b[^>]*\bURI="([^"]*)"/)?.[1] ?? '';
        return removed.has(decodeURIComponent(uri)) ? '' : entry;
    });
    if (/EncryptedData\b/.test(out)) zip.file(path, out); else zip.remove(path);
}

// Acessibilidade: o OPF só pode declarar conformidade se o livro passar a verificação (utils/accessibility).
function checkAccessibility(bodies: Element[], opf: string, nav: string) {
    const images = bodies.flatMap(b => Array.from(b.querySelectorAll('img')));
    const noAlt = images.filter(i => !/^(presentation|none)$/.test(i.getAttribute('role') ?? '') && i.getAttribute('aria-hidden') !== 'true'
        && missingAlt(i.getAttribute('alt'), i.getAttribute('src')?.split('/').pop()!.replace(/\.[^.]*$/, ''))).length;
    const toc = /epub:type="toc"[\s\S]*?<a\b/.test(nav);
    const pageList = /epub:type="page-list"[\s\S]*?<a\b/.test(nav);
    const gaps = accessibilityGaps({ images: images.length, noAlt, toc, language: /<dc:language\b[^>]*>\s*[^<\s]/.test(opf) });
    return { gaps, noAlt, toc, pageList, images: images.length };
}

const SUMMARY_META = /[ \t]*<meta\b[^>]*property="schema:accessibilitySummary"[^>]*>([^<]*)<\/meta>\n?/;
const meta = (property: string, value: string) => `  <meta property="${property}">${value}</meta>\n  `;

// Passa: o InDesign declara a conformidade só em texto, e o ACE pede-a também em dcterms:conformsTo (valor como no
// export da app) — só formaliza o que o livro já declara. Não passa: a conformidade sai (conformsTo, certificação,
// frases com WCAG). Nos dois casos, os dados descritivos (schema:access*) passam a dizer o que o livro tem.
function accessibilityMetadata(opf: string, check: ReturnType<typeof checkAccessibility>) {
    const summary = opf.match(SUMMARY_META)?.[1] ?? '';
    let out = opf, removed = false;
    if (check.gaps.length) {
        out = out.replace(/[ \t]*<(meta|link)\b[^>]*(property|rel)="(dcterms:conformsTo|a11y:certifi\w+)"[^>]*?(\/>|>[^<]*<\/\1>)\n?/g, '');
        const rest = summary.split(/(?<=[.!?])\s+/).filter(s => !/WCAG/i.test(s)).join(' ').trim();
        if (/WCAG/i.test(summary)) out = out.replace(SUMMARY_META, m => rest ? m.replace(summary, () => rest) : '');
        removed = out !== opf;
    } else {
        const wcag = summary.match(/\bconforms\b.*?WCAG (2\.\d) Level (A{1,3})\b/i);
        if (wcag && !/conformsTo/.test(out)) {
            out = out.replace('</metadata>', meta('dcterms:conformsTo', `EPUB Accessibility 1.1 - WCAG ${wcag[1]} Level ${wcag[2]}`) + '</metadata>');
        }
    }
    if (!/schema:access/.test(opf)) return { removed, opf: out }; // sem dados descritivos não se inventam
    const drop = (property: string, value: string) => {
        out = out.replace(new RegExp(`[ \\t]*<meta\\b[^>]*property="${property}"[^>]*>\\s*${value}\\s*</meta>\\n?`, 'g'), '');
    };
    const add = (property: string, value: string) => {
        if (!new RegExp(`property="${property}"[^>]*>\\s*${value}\\s*<`).test(out)) out = out.replace('</metadata>', meta(property, value) + '</metadata>');
    };
    const feature = (value: string, has: boolean) => (has ? add : drop)('schema:accessibilityFeature', value);
    if (check.images) add('schema:accessMode', 'visual');
    if (check.noAlt) drop('schema:accessModeSufficient', 'textual');
    feature('alternativeText', check.images > 0 && !check.noAlt);
    if (check.toc) feature('tableOfContents', true);
    if (check.pageList) { feature('printPageNumbers', true); feature('pageNavigation', true); }
    if (/schema:accessibilityFeature">(?!\s*none\s*<)/.test(out)) drop('schema:accessibilityFeature', 'none');
    return { removed, opf: out };
}

/** Só os metadados de acessibilidade, e só se o livro passar a verificação (o dcterms:conformsTo formaliza o que o livro
 *  já declara em texto). Se não passar, fica como está: aqui nunca se retira nada. */
export async function declareConformance(bytes: Uint8Array) {
    const { zip, opfPath, opfDir, opf, items, documents, covers } = await openBook(bytes);
    const nav = items.find((i) => i.props.split(/\s+/).includes('nav'));
    const navText = nav ? await zip.file(opfDir + nav.href)!.async('text') : '';
    const check = checkAccessibility([...covers, ...documents].map((d) => d.doc.querySelector('body')!), opf, navText);
    if (check.gaps.length) return bytes;
    zip.file(opfPath, accessibilityMetadata(opf, check).opf);
    return packEpub(zip);
}

function renderXhtml(doc: Document, cssHref: string): string {
    const html = doc.documentElement;
    const lang = html.getAttribute('lang') ?? html.getAttribute('xml:lang') ?? 'pt-PT';
    const title = doc.querySelector('title')?.textContent ?? '';
    const body = doc.querySelector('body')!;
    const parts = Array.from(body.childNodes)
        .filter(n => n.nodeType !== 3 || n.textContent!.trim())
        .map(n => '  ' + serialize(n).replace(/ xmlns(:epub)?="[^"]*"/g, '').replace(/&nbsp;/g, '&#160;')); // happy-dom escreve &nbsp; (inválido em XHTML)
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="${XHTML_NS}" xmlns:epub="${EPUB_NS}" lang="${lang}" xml:lang="${lang}">
<head>
  <title>${esc(title)}</title>
  <meta charset="utf-8" />
  <link rel="stylesheet" type="text/css" href="${cssHref}" />
</head>
<body>
${parts.join('\n')}
</body>
</html>
`;
}

type ConvertReport = {
    documents: number; notes: number; bodySize: number;
    alreadyOptimized: boolean;                                         // EPUB já no formato da app → devolvido tal e qual
    missing: string[];                                                 // classes do livro que faltam no mapa
    renamedImages: [string, string][];                                 // [nome original, nome simplificado]
    accessibility: string[];                                           // porque a conformidade saiu do OPF (vazio = não saiu)
    styles: { original: string; count: number; editor: [string, number][] }[]; // estilo original → estilo do editor (ordenado)
};

type ConvertOptions = { replacements?: Replacement[]; joinLineBreaks?: boolean; imageHeight?: number; alts?: Alts } & BookMetadataChange;

// editorCss = CSS do editor (a CLI lê o DEFAULT_CSS da app; os testes passam um mínimo).
export async function convertBook(bytes: Uint8Array, map: BookMap, editorCss: string, opts: ConvertOptions = {}): Promise<{ bytes: Uint8Array; report: ConvertReport }> {
    const book = await openBook(bytes);
    if (isAlreadyOptimized(book)) {
        return { bytes, report: { documents: book.documents.length, notes: 0, bodySize: book.bodySize, alreadyOptimized: true, missing: [], renamedImages: [], accessibility: [], styles: [] } };
    }
    const { zip, opfPath, opfDir, items, resolve, bodySize: base, referencedIds: referenced, frontMatter } = book;
    const docs = new Map(book.documents.map(d => [d.href, d.doc]));
    const vocabulary = editorVocabulary(editorCss);

    const STYLE_HREF = 'css/style.css';
    const cssRel = (docHref: string) => '../'.repeat(docHref.split('/').length - 1) + STYLE_HREF; // relativo ao documento
    const missing = new Set<string>();
    const used = new Map<string, Map<string, number>>();
    const ownStyles = new Map<string, string>(); // classe → declarações
    let notes = 0;

    // capa: texto alternativo aprovado
    if (opts.alts) {
        for (const { href, doc } of book.covers) {
            applyAlts(doc.querySelector('body')!, href, opts.alts);
            zip.file(opfDir + href, `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n${serialize(doc.documentElement).replace(/&nbsp;/g, '&#160;')}\n`);
        }
    }
    // nav/capa (xhtml fora do conteúdo): só troca o(s) stylesheet(s) pelo novo
    for (const item of items.filter(i => i.type === 'application/xhtml+xml' && !docs.has(i.href))) {
        const path = opfDir + item.href;
        // <li></li> vazio (landmarks do InDesign) é erro no EPUBCheck: o nav exige <a> ou <span>
        const text = (await zip.file(path)!.async('text')).replace(/\s*<li>\s*<\/li>/g, '');
        const replaced = text.replace(/<link\b[^>]*rel="stylesheet"[^>]*\/?>\s*/g, '');
        zip.file(path, /<link\b[^>]*rel="stylesheet"/.test(text)
            ? replaced.replace('</head>', `\t<link href="${cssRel(item.href)}" rel="stylesheet" type="text/css"/>\n</head>`)
            : text);
    }
    // conteúdo pela ordem de leitura (spine) — o 1.º de cada <title> repetido é o que conta (ver abaixo)
    const seenTitles = new Set<string>();
    for (const { href, doc, raw } of book.documents) {
        const path = opfDir + href;
        const front = frontMatter.has(href);
        const hasImg = !!doc.querySelector('body img');
        const hadHeading = Array.from(doc.querySelectorAll('body p[class]')).some(p => (p.getAttribute('class') ?? '')
            .split(/\s+/).some(c => /(^|\s)h[1-6](\s|$)/.test(map.classes[`p.${c}`]?.target ?? '')));
        notes += convertBody(doc, map, resolve, base, front, vocabulary, referenced, missing, used, ownStyles, isToc(raw));
        if (opts.joinLineBreaks) joinLineBreaks(doc.querySelector('body')!);
        if (opts.imageHeight) sizeImages(doc.querySelector('body')!, opts.imageHeight);
        if (opts.alts) applyAlts(doc.querySelector('body')!, href, opts.alts);
        // <title> = nome do capítulo no editor; política do InDesign em titles.ts
        const titleEl = doc.querySelector('title');
        if (titleEl) {
            let title = indesignTitle({ title: titleEl.textContent ?? '', href,
                bodyText: doc.querySelector('body')!.textContent ?? '', frontMatter: front, hasImage: hasImg, hasHeading: hadHeading,
                paragraphs: Array.from(doc.querySelectorAll('body p')).map(p => p.textContent ?? '') });
            // título repetido (ex. "Sun Tzu disse:" em cada capítulo) só cria um capítulo: os seguintes ficam sem
            // título (nome do ficheiro) e juntam-se ao anterior (decisão do utilizador)
            const name = chapterTitleOf(title, href);
            if (name && seenTitles.has(name)) title = href.split('/').pop()!.replace(/\.x?html?$/i, '');
            else if (name) seenTitles.add(name);
            if (title !== titleEl.textContent) titleEl.textContent = title;
        }
        zip.file(path, renderXhtml(doc, cssRel(href)));
    }

    // CSS = o do editor + os estilos próprios, na secção que o editor reconhece
    let style = editorCss + '\n';
    for (const [name, body] of ownStyles) {
        const created = createCustomStyle(style, name, body);
        if ('css' in created) style = created.css;
    }

    // OPF: nomes de imagem simplificados, tira o CSS (e fontes) antigos, junta o style.css; nav fora do spine
    const images = await simplifyImageNames(zip, opfDir, items, book.opf);
    let opf = images.opf;
    const dropped = items.filter(i => i.type === 'text/css' || /font|opentype|truetype|woff/i.test(i.type));
    for (const i of dropped) {
        opf = opf.replace(i.raw, '').replace(/\n\s*\n/g, '\n');
        zip.remove(opfDir + i.href);
    }
    await dropEncryptionEntries(zip, new Set(dropped.map(i => opfDir + i.href)));
    opf = opf.replace('</manifest>', `\t<item id="style" href="${STYLE_HREF}" media-type="text/css"/>\n\t</manifest>`);
    // EPUB3 não exige o nav no spine; os leitores mostram o índice próprio e o editor não o importa como capítulo
    const nav = items.find(i => i.props.split(/\s+/).includes('nav'));
    if (nav) opf = opf.replace(new RegExp(`\\s*<itemref\\b[^>]*idref="${nav.id}"[^>]*/>`), '');
    const navText = nav ? await zip.file(opfDir + nav.href)!.async('text') : '';
    const check = checkAccessibility([...book.covers, ...book.documents].map(d => d.doc.querySelector('body')!), opf, navText);
    const a11y = accessibilityMetadata(opf, check);
    zip.file(opfPath, setMetadata(a11y.opf, opts));
    const ncx = items.find(i => i.type === 'application/x-dtbncx+xml');
    if (opts.title && ncx) {
        const text = await zip.file(opfDir + ncx.href)!.async('text');
        zip.file(opfDir + ncx.href, text.replace(/(<docTitle>\s*<text>)[\s\S]*?(<\/text>)/, (_, open: string, close: string) => open + escapeXml(opts.title!) + close));
    }
    zip.file(opfDir + STYLE_HREF, style);

    const sum = (m: Map<string, number>) => [...m.values()].reduce((s, n) => s + n, 0);
    return {
        bytes: await packEpub(zip),
        report: {
            documents: book.documents.length, notes, bodySize: base, alreadyOptimized: false, missing: [...missing], renamedImages: images.list,
            accessibility: a11y.removed ? check.gaps : [],
            styles: [...used].sort((a, b) => sum(b[1]) - sum(a[1])).map(([original, outs]) => ({
                original, count: sum(outs), editor: [...outs].sort((a, b) => b[1] - a[1]),
            })),
        },
    };
}

// ---------- verify: original × optimizado (estrutura e intenção, com os valores do editor) ----------
// Mesma leitura de intenção que o convert (translate.ts), nos dois lados; só os campos preservados contam.
type Preserved = ReturnType<typeof preservedOf>;

// texto para comparar original × optimizado: sem espaços; "--"/"//" = "-"/"/" (o <br/> do paginador junta hífen/barra
// repetidos no início da linha e passa a espaço — nada disso é texto perdido)
const comparable = (s: string) => s.replace(/\s+/g, '').replace(/-{2,}/g, '-').replace(/\/{2,}/g, '/');

async function blocks(bytes: Uint8Array, opt: boolean) {
    const book = await openBook(bytes), { documents, resolve, css } = book;
    const out: { key: string; text: string; match: string; v: Preserved; empty: boolean; skip: boolean }[] = [];
    let allText = '', imgs = 0, pages = 0, notes = 0;
    for (const { doc } of documents) {
        const body = doc.querySelector('body')!;
        allText += comparable(body.textContent ?? '');
        imgs += body.querySelectorAll('img').length;
        pages += body.querySelectorAll('[role="doc-pagebreak"]').length;
        // notas pelo significado (InDesign li._idFootnote ou já no formato da app, role=doc-footnote): o
        // original pode ser um EPUB já optimizado — contar só li._idFootnote dava "notas 0 → N"
        notes += body.querySelectorAll('li._idFootnote, [role="doc-footnote"]').length;
        for (const el of Array.from(body.querySelectorAll('body p, body h1, body h2, body h3, body h4, body h5, body h6'))) {
            const classes = (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
            const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
            // corpo do texto não é comparado → bodySize 1 chega
            const v = preservedOf(intentOf(resolve(el.localName, classes, el.getAttribute('style') ?? ''), 1));
            // notas, tabelas e títulos seguem o estilo do editor — só o texto conta
            const skip = !!el.closest(opt ? `${NOTE}, td, th` : 'li, td, th') || /^h[1-6]$/.test(el.localName);
            out.push({ key: `${el.localName}.${classes.join('.')}`, text, match: comparable(text), empty: !text && !el.querySelector('img'), v, skip });
        }
    }
    // ligações internas partidas, com as do nav e do ncx
    const index = await Promise.all(book.items.filter(i => i.props.split(/\s+/).includes('nav') || i.type === 'application/x-dtbncx+xml')
        .map(async ({ href }) => ({ href, raw: await book.zip.file(book.opfDir + href)?.async('text') ?? '' })));
    const broken = (await brokenLinks(book, [...book.covers, ...documents, ...index])).map(l => ({ key: `${l.file} ${l.value}`, value: l.value }));
    return { out, allText, imgs, pages, notes, documents, css, broken };
}

type IntentDiff = { original: string; prop: string; want: string; got: string; optimized: string; count: number; example: string };
type VerifyReport = {
    paired: number; unpaired: number;
    diffs: IntentDiff[];                                               // ordenadas por nº de ocorrências
    text: { ok: boolean; length: number; at: number; original: string; optimized: string };
    images: [number, number]; pages: [number, number]; notes: [number, number];
    foreignClasses: string[];                                          // classes no resultado que não são do editor
    brokenLinks: string[];                                             // ligações que tinham destino no original e já não têm
};

export async function verifyBook(originalBytes: Uint8Array, optimizedBytes: Uint8Array): Promise<VerifyReport> {
    const O = await blocks(originalBytes, false), P = await blocks(optimizedBytes, true);
    const opt = P.out.filter(b => !b.empty);
    const diffs = new Map<string, IntentDiff>();
    let paired = 0, unpaired = 0, j = 0, pendingAbove = false;
    for (const o of O.out) {
        if (o.empty) { pendingAbove = true; continue; } // vazio = espaço acima do seguinte
        // <h1> fundido com o anterior (abertura + título): o texto está no último emparelhado
        if (j > 0 && /^h1\./.test(opt[j - 1].key) && opt[j - 1].match.includes(o.match) && !opt[j - 1].match.startsWith(o.match)) { paired++; continue; }
        let k = j;
        while (k < opt.length && k < j + 30 && !opt[k].match.startsWith(o.match)) k++;
        if (k >= opt.length || k >= j + 30) { unpaired++; continue; }
        const b = opt[k];
        j = k + 1;
        paired++;
        const above = pendingAbove;
        pendingAbove = false;
        if (o.skip || b.skip) continue;
        const want = { ...o.v, above: o.v.above || above };
        for (const prop of Object.keys(want) as (keyof Preserved)[]) {
            if (want[prop] === b.v[prop]) continue;
            if (prop === 'below' && /p-legendas/.test(b.key)) continue; // espaço abaixo faz parte do estilo Legenda do editor
            if ((prop === 'align' || prop === 'indent') && /p-indice-sub/.test(b.key)) continue; // idem na subentrada do Índice
            if (prop !== 'align' && /p-asterisk/.test(b.key)) continue; // o separador do editor tem itálico e espaços próprios
            const key = [o.key, prop, want[prop], b.v[prop], b.key].join('\u0000');
            const d = diffs.get(key) ?? { original: o.key, prop, want: String(want[prop]), got: String(b.v[prop]), optimized: b.key, count: 0, example: o.text.slice(0, 50) };
            d.count++;
            diffs.set(key, d);
        }
    }
    let at = -1;
    for (let i = 0; i < O.allText.length; i++) if (O.allText[i] !== P.allText[i]) { at = i; break; } // unidades UTF-16, como o slice abaixo
    if (at === -1 && O.allText.length !== P.allText.length) at = Math.min(O.allText.length, P.allText.length); // um é prefixo do outro
    // classes no resultado que não estão definidas no próprio CSS (do editor) do EPUB optimizado
    const vocabulary = editorVocabulary(P.css);
    const foreign = new Set<string>();
    for (const { raw } of P.documents) {
        for (const m of raw.matchAll(/class="([^"]*)"/g)) for (const c of m[1].split(/\s+/)) {
            if (c && !vocabulary.has(c)) foreign.add(c);
        }
    }
    return {
        paired, unpaired, diffs: [...diffs.values()].sort((a, b) => b.count - a.count),
        text: {
            ok: at === -1, length: O.allText.length, at,
            original: O.allText.slice(Math.max(0, at - 30), at + 30), optimized: P.allText.slice(Math.max(0, at - 30), at + 30),
        },
        images: [O.imgs, P.imgs], pages: [O.pages, P.pages], notes: [O.notes, P.notes], foreignClasses: [...foreign],
        brokenLinks: P.broken.filter(l => !O.broken.some(o => o.key === l.key)).map(l => l.value),
    };
}

// ---------- optimize (convert + verify + política) ----------
// Política da verificação, igual para a app e a CLI: perder conteúdo (texto, imagens, quebras de página, notas)
// é PROBLEMA (bloqueia, salvo Importação forçada); diferenças de intenção e classes fora do editor são AVISOS.
// EPUB já optimizado: o convert devolve-o tal e qual → nada a verificar.
export type Problem = { kind: 'text' | 'images' | 'pages' | 'notes'; message: string };
export type Warning = { kind: 'intent' | 'classes' | 'endnotes' | 'replace' | 'accessibility' | 'pairing' | 'links'; message: string };

/** Muitos parágrafos sem par na comparação: o texto pode estar todo lá, mas parágrafos fundidos ou partidos escapam à verificação. */
const pairingWarning = (v: VerifyReport): Warning[] => v.unpaired > Math.max(10, (v.paired + v.unpaired) * 0.05)
    ? [{ kind: 'pairing', message: `${v.unpaired} de ${v.paired + v.unpaired} parágrafos sem par na comparação` }] : [];

const linkWarning = ({ brokenLinks: lost }: VerifyReport): Warning[] => lost.length
    ? [{ kind: 'links', message: `${lost.length} ligação(ões) ficaram sem destino: ${[...new Set(lost)].slice(0, 5).join(', ')}` }] : [];

/** O que a verificação diz que se PERDEU (texto, imagens, quebras de página, notas): bloqueia, salvo importação forçada. */
function contentProblems(v: VerifyReport): Problem[] {
    const lost = (kind: Problem['kind'], label: string, [a, b]: [number, number]): Problem[] =>
        a === b ? [] : [{ kind, message: `${label} ${a} → ${b}` }];
    return [
        ...(v.text.ok ? [] : [{ kind: 'text' as const, message: `texto diferente na posição ${v.text.at} («${v.text.original}» → «${v.text.optimized}»)` }]),
        ...lost('images', 'imagens', v.images), ...lost('pages', 'quebras de página', v.pages), ...lost('notes', 'notas', v.notes),
    ];
}

const replaceWarnings = (pairs: Replacement[] = [], counts: number[]): Warning[] =>
    pairs.map(([from, to], i) => ({ kind: 'replace', message: `texto substituído (${counts[i]}×): «${from}» → «${to}»` }));

function endnoteMessage(e: Endnotes | null) {
    return !e ? '' : !e.ok ? `notas do fim do livro não movidas: ${e.reason}`
        : [e.dropped ? `notas sem chamada apagadas (${e.dropped.join(', ')})` : '', e.recovered ? `chamadas sem expoente ligadas (${e.recovered.join(', ')})` : '',
            e.unlinked.length ? `notas sem chamada no texto (${e.unlinked.join(', ')})` : ''].filter(Boolean).join(' · ');
}

// Passos que correm ANTES do convert/clean: substituir texto e (a pedido) mover as notas; a verificação compara com este livro.
async function prepareBook(bytes: Uint8Array, opts: { replacements?: Replacement[]; moveEndnotes?: boolean; dropUnlinkedNotes?: boolean }) {
    const replaced = await replaceText(bytes, opts.replacements ?? []);
    const moved: { bytes: Uint8Array; endnotes: Endnotes | null } = opts.moveEndnotes ? await moveEndnotes(replaced.bytes, { dropUnlinked: opts.dropUnlinkedNotes }) : { bytes: replaced.bytes, endnotes: null };
    const endnoteWarning = endnoteMessage(moved.endnotes);
    const warnings: Warning[] = [
        ...(endnoteWarning ? [{ kind: 'endnotes' as const, message: endnoteWarning }] : []),
        ...replaceWarnings(opts.replacements, replaced.counts),
    ];
    return { bytes: moved.bytes, warnings };
}

export async function optimizeBook(bytes: Uint8Array, map: BookMap, editorCss: string, opts: ConvertOptions & { moveEndnotes?: boolean; dropUnlinkedNotes?: boolean } = {}) {
    const prepared = await prepareBook(bytes, opts);
    const { bytes: out, report } = await convertBook(prepared.bytes, map, editorCss, opts);
    if (report.alreadyOptimized) return { bytes: out, report, verify: null, problems: [] as Problem[], warnings: [] as Warning[] };
    const v = await verifyBook(prepared.bytes, out);
    const problems = contentProblems(v);
    const diffs = v.diffs.reduce((n, d) => n + d.count, 0);
    const warnings: Warning[] = [
        ...prepared.warnings,
        ...(report.accessibility.length ? [{ kind: 'accessibility' as const, message: `declaração de conformidade WCAG retirada (${report.accessibility.join(', ')})` }] : []),
        ...(diffs ? [{ kind: 'intent' as const, message: `${diffs} diferença(s)` }] : []),
        ...pairingWarning(v),
        ...linkWarning(v),
        ...(v.foreignClasses.length ? [{ kind: 'classes' as const, message: `classes fora do editor: ${v.foreignClasses.join(', ')}` }] : []),
    ];
    return { bytes: out, report, verify: v, problems, warnings };
}

// ---------- clean ("optimizar": só limpar, sem passar às classes do editor) ----------
// Fica o livro do InDesign com as suas classes e o seu aspeto; sai só o lixo: fontes embutidas (@font-face, font-family e os
// ficheiros), style="" e <link type=""> vazios, hífenes discricionários (já ao abrir), <div> contentores (o id referenciado passa ao 1.º filho),
// âncoras vazias sem id, <li></li> vazios e o nav do spine. Imagens com nomes simplificados; metadados e acessibilidade como no
// convert. Notas, quebras de página e títulos ficam como o InDesign os fez (isso é a adaptação ao editor: convertBook) —
// salvo moveEndnotes, a pedido: move as notas do fim do livro sem adaptar.
export type CleanOptions = { replacements?: Replacement[]; joinLineBreaks?: boolean; moveEndnotes?: boolean; dropUnlinkedNotes?: boolean; alts?: Alts } & BookMetadataChange;
export type CleanReport = {
    documents: number; renamedImages: [string, string][]; accessibility: string[]; fonts: number;
    /** O que a limpeza mexeu (contagens): é também o plano que se mostra antes de pedir aprovação. */
    fontRules: number; emptyStyles: number; emptyLinkTypes: number; divs: number; emptyAnchors: number; emptyNavItems: number; navInSpine: boolean;
};

const FONT_TYPE = /font|opentype|truetype|woff/i;
/** CSS sem fontes: tira os @font-face e as declarações font-family (o leitor usa a sua letra). */
export const cleanCss = (css: string) => css.replace(/@font-face\s*\{[^}]*\}\s*/g, '').replace(/\s*font-family\s*:[^;}]*;?/g, '');

export async function cleanBook(bytes: Uint8Array, opts: CleanOptions = {}): Promise<{ bytes: Uint8Array; report: CleanReport }> {
    const book = await openBook(bytes);
    const { zip, opfPath, opfDir, items, referencedIds: referenced } = book;
    const xhtml = (doc: Document) => `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n${serialize(doc.documentElement).replace(/&nbsp;/g, '&#160;')}\n`;

    const n = { emptyStyles: 0, emptyLinkTypes: 0, divs: 0, emptyAnchors: 0, emptyNavItems: 0, fontRules: 0 };
    for (const { href, doc } of [...book.covers, ...book.documents]) {
        const body = doc.querySelector('body')!;
        // <link … type=""> (o InDesign deixa-o vazio nalgumas páginas) é erro no EPUBCheck
        for (const link of Array.from(doc.querySelectorAll('link[rel="stylesheet"]'))) if (!link.getAttribute('type')) { link.setAttribute('type', 'text/css'); n.emptyLinkTypes++; }
        for (const el of Array.from(body.querySelectorAll('[style]'))) if (!el.getAttribute('style')!.trim()) { el.removeAttribute('style'); n.emptyStyles++; }
        for (const el of Array.from(body.querySelectorAll('div')).reverse()) {
            if (el.getAttribute('role') === 'doc-pagebreak' || el.closest('section._idFootnotes')) continue;
            const id = el.getAttribute('id') ?? '', first = el.firstElementChild;
            if (referenced.has(id) && first && !first.hasAttribute('id')) first.setAttribute('id', id);
            if (!referenced.has(id) || first?.getAttribute('id') === id) { unwrap(el); n.divs++; }
        }
        for (const a of Array.from(body.querySelectorAll('a'))) if (!a.hasAttribute('href') && !a.hasAttribute('id') && !a.childNodes.length) { a.remove(); n.emptyAnchors++; }
        if (opts.joinLineBreaks) joinLineBreaks(body);
        if (opts.alts) applyAlts(body, href, opts.alts);
        zip.file(opfDir + href, xhtml(doc));
    }
    // nav (fora do conteúdo): <li></li> vazio é erro no EPUBCheck
    const nav = items.find(i => i.props.split(/\s+/).includes('nav'));
    if (nav) zip.file(opfDir + nav.href, (await zip.file(opfDir + nav.href)!.async('text')).replace(/\s*<li>\s*<\/li>/g, () => { n.emptyNavItems++; return ''; }));
    for (const i of items.filter(i => i.type === 'text/css')) {
        const css = await zip.file(opfDir + i.href)!.async('text');
        n.fontRules += (css.match(/@font-face\s*\{|font-family\s*:/g) ?? []).length;
        zip.file(opfDir + i.href, cleanCss(css));
    }

    const images = await simplifyImageNames(zip, opfDir, items, book.opf);
    let opf = images.opf;
    const fonts = items.filter(i => FONT_TYPE.test(i.type));
    for (const i of fonts) {
        opf = opf.replace(i.raw, '').replace(/\n\s*\n/g, '\n');
        zip.remove(opfDir + i.href);
    }
    await dropEncryptionEntries(zip, new Set(fonts.map(i => opfDir + i.href)));
    const navInSpine = !!nav && new RegExp(`<itemref\\b[^>]*idref="${nav.id}"`).test(opf);
    if (nav) opf = opf.replace(new RegExp(`\\s*<itemref\\b[^>]*idref="${nav.id}"[^>]*/>`), '');
    const navText = nav ? await zip.file(opfDir + nav.href)!.async('text') : '';
    const check = checkAccessibility([...book.covers, ...book.documents].map(d => d.doc.querySelector('body')!), opf, navText);
    const a11y = accessibilityMetadata(opf, check);
    zip.file(opfPath, setMetadata(a11y.opf, opts));
    const ncx = items.find(i => i.type === 'application/x-dtbncx+xml');
    if (opts.title && ncx) {
        const text = await zip.file(opfDir + ncx.href)!.async('text');
        zip.file(opfDir + ncx.href, text.replace(/(<docTitle>\s*<text>)[\s\S]*?(<\/text>)/, (_, open: string, close: string) => open + escapeXml(opts.title!) + close));
    }
    return {
        bytes: await packEpub(zip),
        report: { documents: book.documents.length, renamedImages: images.list, accessibility: a11y.removed ? check.gaps : [], fonts: fonts.length, ...n, navInSpine },
    };
}

/** O que a optimização vai fazer, uma linha por mudança (só as que acontecem), para o utilizador aprovar antes. */
export function cleanPlan(r: CleanReport, opts: CleanOptions = {}): string[] {
    const lines = [
        r.fonts && `retirar ${r.fonts} fonte(s) embutida(s)`,
        r.fontRules && `retirar ${r.fontRules} regra(s) de fonte do CSS (@font-face, font-family)`,
        r.divs && `desembrulhar ${r.divs} <div> contentor(es) do InDesign`,
        r.emptyStyles && `retirar ${r.emptyStyles} style="" vazio(s)`,
        r.emptyLinkTypes && `acertar ${r.emptyLinkTypes} ligação(ões) ao CSS com type="" (erro no EPUBCheck)`,
        r.emptyAnchors && `retirar ${r.emptyAnchors} âncora(s) <a> vazia(s)`,
        r.emptyNavItems && `retirar ${r.emptyNavItems} entrada(s) vazia(s) do índice de navegação`,
        r.navInSpine && 'tirar o índice de navegação da ordem de leitura (spine)',
        r.renamedImages.length && `simplificar o nome de ${r.renamedImages.length} imagem(ns): ${r.renamedImages.map(([a, b]) => `${a} → ${b}`).join(', ')}`,
        ...(opts.replacements ?? []).map(([from, to]) => `substituir o texto «${from}» → «${to}»`),
        opts.joinLineBreaks && 'juntar as quebras de linha <br/> do paginador',
        opts.moveEndnotes && `mover as notas do fim do livro para o fim de cada capítulo${opts.dropUnlinkedNotes ? ' (apagando as sem chamada no texto)' : ''}`,
        opts.alts && Object.keys(opts.alts).length && `escrever ${Object.keys(opts.alts).length} texto(s) alternativo(s) aprovado(s)`,
        ...(['title', 'author', 'publisher', 'isbn', 'language'] as const).map((k) => opts[k] && `${{ title: 'título', author: 'autor', publisher: 'editora', isbn: 'ISBN', language: 'língua' }[k]} → ${opts[k]}`),
        'metadados de acessibilidade' + (r.accessibility.length ? ` (sem declaração WCAG: ${r.accessibility.join(', ')})` : ''),
    ];
    return lines.filter((l): l is string => typeof l === 'string');
}

/** O plano da optimização sem gravar nada (corre a limpeza em memória). */
export const previewClean = async (bytes: Uint8Array, opts: CleanOptions = {}) => cleanPlan((await cleanBook(bytes, opts)).report, opts);

/** Optimizar = clean + verify + política: o mesmo critério do optimizeBook (perder conteúdo bloqueia), sem as classes do editor. */
export async function cleanAndVerify(bytes: Uint8Array, opts: CleanOptions = {}) {
    const prepared = await prepareBook(bytes, opts);
    const { bytes: out, report } = await cleanBook(prepared.bytes, opts);
    const v = await verifyBook(prepared.bytes, out);
    const diffs = v.diffs.reduce((n, d) => n + d.count, 0);
    const warnings: Warning[] = [
        ...prepared.warnings,
        ...(report.accessibility.length ? [{ kind: 'accessibility' as const, message: `declaração de conformidade WCAG retirada (${report.accessibility.join(', ')})` }] : []),
        ...(diffs ? [{ kind: 'intent' as const, message: `${diffs} diferença(s)` }] : []),
        ...pairingWarning(v),
        ...linkWarning(v),
    ];
    return { bytes: out, report, verify: v, problems: contentProblems(v), warnings };
}

/** Só mover as notas do fim do livro: nada mais muda (sem limpar nem adaptar). Sem verify: reordenar muda a ordem do texto.
 *  `endnotes` é null sem notas a mover; `endnotes.ok` false se o movimento foi recusado (os bytes saem iguais). */
export async function moveEndnotesOnly(bytes: Uint8Array, opts: { dropUnlinked?: boolean } = {}) {
    const { bytes: out, endnotes } = await moveEndnotes(bytes, opts);
    const warning = endnoteMessage(endnotes);
    return { bytes: out, endnotes, warnings: warning ? [{ kind: 'endnotes' as const, message: warning }] : [] as Warning[] };
}

// ---------- fix ----------
/** Ligações internas de `files` para ficheiro ou id que não existe. */
async function brokenLinks({ zip, opfDir }: OpenBook, files: { href: string; raw: string }[]) {
    const ids = new Map<string, Set<string> | null>(); // null = o ficheiro não existe
    const idsOf = async (path: string) => {
        if (!ids.has(path)) {
            const text = await zip.file(path)?.async('text');
            ids.set(path, text === undefined ? null : new Set([...text.matchAll(/\sid=(["'])(.*?)\1/g)].map((m) => m[2])));
        }
        return ids.get(path)!;
    };
    const broken: { file: string; tag: string; value: string }[] = [];
    for (const { href: file, raw } of files) {
        for (const [tag, , value] of raw.matchAll(/<(?:a\b[^>]*?\shref|content\b[^>]*?\ssrc)=(["'])(.*?)\1[^>]*>/g)) { // content = entrada do ncx
            if (/^[a-z][\w+.-]*:/i.test(value)) continue; // externa (http:, mailto:…)
            let path = '', fragment = '';
            try {
                const url = new URL(unescapeXml(value), `file:///${encodeURI(opfDir + file)}`);
                [path, fragment] = [url.pathname.slice(1), url.hash.slice(1)].map(decodeURIComponent);
            } catch { /* endereço malformado ("#100%"): partida */ }
            const found = await idsOf(path);
            if (!found || (fragment && !found.has(fragment))) broken.push({ file, tag, value });
        }
    }
    return broken;
}

/** Ligações partidas (EPUBCheck RSC-012, ACE link-name): sai só o href, o conteúdo fica.
 *  O nav e o ncx ficam de fora: lá a ligação é obrigatória. */
export async function removeBrokenLinks(bytes: Uint8Array) {
    const book = await openBook(bytes), { zip, opfDir } = book;
    const files = [...book.covers, ...book.documents];
    const broken = await brokenLinks(book, files);
    for (const { href, raw } of files) {
        const mine = broken.filter(l => l.file === href);
        if (mine.length) zip.file(opfDir + href, mine.reduce((out, { tag }) => out.replace(tag, () => tag.replace(/\shref=(["']).*?\1/, '')), raw));
    }
    const removed = broken.map(({ file, value }) => ({ file, href: value }));
    return { bytes: removed.length ? await packEpub(zip) : bytes, removed };
}

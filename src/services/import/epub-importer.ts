import JSZip from 'jszip';
import type { ExtractedDocument } from './document-importer';
import { toNCName } from '../export/epub/image-utils';
import { sanitizeImageFilename } from '../../utils/format';
import { chapterTitleOf } from '../../utils/chapter-title';
import { EDITOR_CLASSES } from '../../utils/editor-classes';
import { CHAPTER_ANCHOR_CLASS, IDX_LINK_CLASS, epubTargetId } from '../../utils/indice-marker';
import { customStyleClasses } from '../../utils/book-css';
import { parseClassStyles, styleOf, type ClassStyle } from './epub-class-styles';

export interface EpubMetadata {
    ebook_isbn: string;
    title: string;
    author: string;
    publisher?: string;
    language?: string;
    description?: string;
    subjects?: string;
    pub_date?: string;
    physical_isbn?: string;
}

// Importa um EPUB revertendo o pipeline de export da app (src/services/export/epub/).
// Foco: EPUBs gerados pela própria app (sectionN.xhtml com as classes do editor).
// Abre EPUBs de terceiros em best-effort (concatena o spine, mapeia o que reconhece).

const MIME_BY_EXT: Record<string, string> = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
    gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
};

// O tipo vem do conteúdo: há EPUBs com JPEG chamados ".png" (EPUBCheck: OPF-029/PKG-022). Assinatura desconhecida → a extensão.
function imageType(data: ArrayBuffer, ext: string): string | undefined {
    const head = String.fromCharCode(...new Uint8Array(data.slice(0, 4)));
    if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg';
    if (head === '\x89PNG') return 'image/png';
    if (head === 'GIF8') return 'image/gif';
    return MIME_BY_EXT[ext.toLowerCase()];
}

const escapeHtml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const decodeEntities = (s: string) =>
    s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
        .replace(/&amp;/g, '&');

// Metadados Dublin Core do OPF → campos do Ebook. Regex tolerante a prefixo de namespace.
export function parseOpfMetadata(opfXml: string, fallbackIsbn: string): EpubMetadata {
    const grab = (tag: string) => {
        const m = opfXml.match(new RegExp(`<dc:${tag}\\b[^>]*>([\\s\\S]*?)</dc:${tag}>`, 'i'));
        return m ? decodeEntities(m[1].trim()) : '';
    };
    const grabAll = (tag: string) =>
        Array.from(opfXml.matchAll(new RegExp(`<dc:${tag}\\b[^>]*>([\\s\\S]*?)</dc:${tag}>`, 'gi')))
            .map(m => decodeEntities(m[1].trim())).filter(Boolean);
    // Os EPUB da própria app trazem urn:uuid primeiro e o ISBN depois — o UUID tem sequências de dígitos
    // que o regex aceitaria. Salta-se e usa-se o primeiro identificador que não seja UUID.
    const isbn = (grabAll('identifier').filter(id => !/^urn:uuid:/i.test(id))
        .map(id => id.match(/[\d-]{8,}/)?.[0]).find(Boolean) || fallbackIsbn).trim();
    const date = grab('date').slice(0, 10);
    // ISBN do livro físico (InDesign): <meta property="pageBreakSource">urn:isbn: 978…</meta>
    const physical = opfXml.match(/<meta\b[^>]*\bproperty="pageBreakSource"[^>]*>([^<]*)</i)?.[1].match(/\d[\d-]{7,}[\dXx]/)?.[0];
    return {
        ebook_isbn: isbn,
        title: grab('title').replace(/_ebook$/i, '').trim(), // InDesign: "Título_ebook"
        author: grab('creator'),
        publisher: grab('publisher') || undefined,
        language: grab('language') || undefined,
        description: grab('description') || undefined,
        subjects: grabAll('subject').join('; ') || undefined,
        pub_date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined,
        physical_isbn: physical,
    };
}

// Resolve um href relativo (com ../) contra o diretório do documento, dentro do zip.
// "%28" → "(": os hrefs vêm codificados, os nomes no zip não. Um "%" literal fica como está.
const decodeHref = (href: string) => { try { return decodeURIComponent(href); } catch { return href; } };

function resolvePath(baseDir: string, href: string): string {
    const parts = (baseDir + decodeHref(href)).split('/');
    const out: string[] = [];
    for (const p of parts) {
        if (p === '..') out.pop();
        else if (p !== '.' && p !== '') out.push(p);
    }
    return out.join('/');
}

// <section epub:type> wrappers → desembrulhar (manter filhos).
function unwrapSections(body: HTMLElement) {
    for (const sec of Array.from(body.querySelectorAll('section'))) {
        while (sec.firstChild) sec.parentNode!.insertBefore(sec.firstChild, sec);
        sec.remove();
    }
}

// Reverter notas para o modelo do editor (o que `linkFootnotes` consome no re-export):
//   ref no corpo:  <sup id><a epub:type=noteref>N</a></sup>  →  <sup>N</sup>
//   definição:     <div|aside class="footnote"><p><sup><a doc-backlink>N</a></sup> txt</p></aside>
//                  →  <p class="footnote"><sup>N</sup> txt</p>
function reverseFootnotes(body: HTMLElement) {
    // Refs no corpo
    body.querySelectorAll('sup').forEach(sup => {
        const refs = Array.from(sup.querySelectorAll('a')).filter(a => a.getAttribute('epub:type') === 'noteref' || a.getAttribute('role') === 'doc-noteref');
        if (!refs.length) return;
        sup.removeAttribute('id');
        const trailing = (sup.textContent || '').match(/\s+$/)?.[0]; // espaço dentro do <sup> (InDesign) → fora
        sup.textContent = refs[0].textContent || '';
        // Várias chamadas seguidas no mesmo <sup> ("100 101"): um <sup> por nota, senão só a 1.ª ficava ligada.
        let last: Element = sup;
        for (const a of refs.slice(1)) {
            const next = body.ownerDocument.createElement('sup');
            next.textContent = a.textContent || '';
            last.after(' ', next);
            last = next;
        }
        if (trailing) last.after(trailing);
    });
    // Separador das notas
    body.querySelectorAll('hr.footnote-sep').forEach(hr => hr.remove());
    // Wrapper opcional <div class="footnotes-section"> → desembrulhar
    body.querySelectorAll('div.footnotes-section').forEach(div => {
        while (div.firstChild) div.parentNode!.insertBefore(div.firstChild, div);
        div.remove();
    });
    // Definições: <div|aside class="footnote"> → <p class="footnote">
    body.querySelectorAll('aside.footnote, div.footnote').forEach(aside => {
        aside.querySelectorAll('a[role="doc-backlink"]').forEach(a => {
            const sup = a.closest('sup');
            if (sup) { // <sup>N</sup> simples (linkFootnotes); espaço que vinha dentro do <sup> passa para fora
                const trailing = (sup.textContent || '').match(/\s+$/)?.[0];
                sup.textContent = a.textContent || '';
                if (trailing) sup.after(trailing);
                return;
            }
            while (a.firstChild) a.parentNode!.insertBefore(a.firstChild, a);
            a.remove();
        });
        // Nota com vários parágrafos (EPUB do InDesign) → um só <p> com <br>; antes só o 1º entrava.
        const innerPs = Array.from(aside.querySelectorAll(':scope > p'));
        const p = body.ownerDocument.createElement('p');
        p.className = 'footnote';
        p.innerHTML = innerPs.length ? innerPs.map(x => x.innerHTML).join('<br>') : aside.innerHTML;
        aside.replaceWith(p);
    });
    // Definições já como <p class="footnote"> (outros caminhos): só limpar backlink
    body.querySelectorAll('p.footnote a[role="doc-backlink"]').forEach(a => {
        while (a.firstChild) a.parentNode!.insertBefore(a.firstChild, a);
        a.remove();
    });
}

// <span epub:type="pagebreak" id="page-N" aria-label="N"> → <span class="pagebreak" data-page="N">
function reversePagebreaks(body: HTMLElement) {
    body.querySelectorAll('span').forEach(span => {
        if (span.getAttribute('epub:type') !== 'pagebreak' && span.getAttribute('role') !== 'doc-pagebreak') return;
        const page = span.getAttribute('aria-label') || (span.getAttribute('id') || '').replace(/^page-/, '');
        const repl = body.ownerDocument.createElement('span');
        repl.className = 'pagebreak';
        if (page) repl.setAttribute('data-page', page);
        span.replaceWith(repl);
    });
}

// <span class="underline">texto</span> → <u>texto</u>: o editor não tem classe/CSS para
// "underline" (nem estilo dedicado nem botão de toolbar) — como <u> nativo, o browser e os
// leitores EPUB tratam do sublinhado sozinhos, sem precisar de CSS nenhum.
function reverseUnderline(body: HTMLElement) {
    body.querySelectorAll('span.underline').forEach(span => {
        const u = body.ownerDocument.createElement('u');
        u.innerHTML = span.innerHTML;
        span.replaceWith(u);
    });
}

// <img src="Images/{id}.ext"> → <img data-image-id="{id}" src="placeholder">; recolhe o blob.
// `skipIds` = imagens a NÃO colocar na galeria (capa — é separada). As maiores que o limite do
// servidor são reduzidas no envio (extracted-images.ts). Devolve true se retirou a capa.
async function reverseImages(
    body: HTMLElement, zip: JSZip, docDir: string, images: Map<string, Blob>, skipIds: Set<string>, ids: Map<string, string>,
): Promise<boolean> {
    let removedCover = false;
    for (const img of Array.from(body.querySelectorAll('img'))) {
        const src = decodeHref(img.getAttribute('src') || '');
        const m = src.match(/([^/]+)\.([A-Za-z0-9]+)$/);
        if (!m) continue;
        const [, rawId, ext] = m;
        if (skipIds.has(rawId)) { img.remove(); removedCover = true; continue; } // capa → fora da galeria
        // Um id por FICHEIRO: imagens com o mesmo nome noutra pasta ou extensão levam sufixo (senão a 2.ª mostrava a 1.ª).
        const path = resolvePath(docDir, img.getAttribute('src')!);
        let id = ids.get(path);
        if (!id) {
            // NCName (vira atributo "id" no OPF, ex.: "001.png") e na forma com que o servidor grava ("foto__1_" → "foto_1_")
            const base = sanitizeImageFilename(`${toNCName(rawId)}.png`).imageId;
            const taken = new Set([...ids.values()].map(v => v.toLowerCase()));
            id = base;
            for (let n = 2; taken.has(id.toLowerCase()); n++) id = `${base}-${n}`;
            ids.set(path, id);
        }
        if (!images.has(id)) {
            const entry = zip.file(path);
            if (entry) {
                const buf = await entry.async('arraybuffer');
                images.set(id, new Blob([buf], { type: imageType(buf, ext) || 'image/png' }));
            }
        }
        img.setAttribute('data-image-id', id);
        img.setAttribute('src', 'placeholder');
    }
    return removedCover;
}

// === Adaptação de EPUBs de plataformas ANTIGAS (classes/estrutura diferentes) =================
// Discriminador: o export desta app usa OEBPS/sectionN.XHTML; os antigos usam SectionNN.html.

// Classes que a nova plataforma entende (passam intactas): utils/editor-classes.ts.
const NEW_CLASSES = EDITOR_CLASSES;
// Classe antiga → classe(s) nova(s). Vazio/ausente = dropar (ruído estrutural).
const LEGACY_CLASS_MAP: Record<string, string> = {
    'indent-nonspace': 'p-indent', 'nonindent-nonspace': 'p-non-indent', 'noindent': 'p-non-indent',
    'space-top': 'p-top', 'centered': 'p-center', 'title': 'p-center p-bold',
    'boxtop': 'box', 'box': 'box', 'boxbottom': 'box', 'graybox': 'box box--destaque',
};

// Destino automático de uma classe legacy: nova→a própria, mapeada→destino, o estilo mais parecido com o CSS dela,
// resto→'__drop__'. Base do `suggested` do scan e do fallback do `adaptLegacyClasses`.
function autoTarget(token: string, styles: Map<string, ClassStyle>): string {
    if (NEW_CLASSES.has(token) && !LEGACY_CLASS_MAP[token]) return token;
    if (LEGACY_CLASS_MAP[token]) return LEGACY_CLASS_MAP[token];
    return styleOf(styles, token).target || '__drop__';
}

// Caixas antigas: a moldura vem em cada <p> (boxtop, box…, boxbottom) → um só <div class="box"> à volta dos <p> seguidos.
// Corre ANTES do adaptLegacyClasses (precisa das classes de origem); fora do <p> (títulos) a classe só sai.
function groupLegacyBoxes(body: HTMLElement, styles: Map<string, ClassStyle>, mapping?: Record<string, string>) {
    let box: HTMLElement | null = null;
    for (const el of Array.from(body.querySelectorAll('p[class], h1[class], h2[class], h3[class]'))) {
        const targets = new Map(Array.from(el.classList)
            .map((t): [string, string] => [t, mapping?.[t] ?? autoTarget(t, styles)])
            .filter(([, target]) => /^box( |$)/.test(target)));
        if (!targets.size) continue;
        el.classList.remove(...targets.keys());
        if (el.tagName !== 'P') continue;
        if (!(el.textContent || '').trim() && !el.querySelector('img')) {
            el.remove();
        } else {
            if (!box || el.previousElementSibling !== box) {
                box = body.ownerDocument.createElement('div');
                box.className = 'box';
                el.before(box);
            }
            for (const target of targets.values()) box.classList.add(...target.split(' '));
            box.appendChild(el);
        }
        if (targets.has('boxbottom')) box = null;
    }
}

// Reescreve as classes de todos os elementos. `mapping` (classe legacy → alvo escolhido pelo
// utilizador: nome(s) de classe, '__keep__' ou '__drop__') vence; sem entrada → auto (autoTarget).
// Footnote força classe exatamente "footnote" (o linkFootnotes do re-export exige-o).
function adaptLegacyClasses(body: HTMLElement, styles: Map<string, ClassStyle>, mapping?: Record<string, string>) {
    for (const el of Array.from(body.querySelectorAll('[class]'))) {
        const tokens = (el.getAttribute('class') || '').split(/\s+/).filter(Boolean);
        if (tokens.includes('footnote')) { el.className = 'footnote'; continue; }
        if (el.matches('div.box')) continue; // criada pelo groupLegacyBoxes
        const out = new Set<string>();
        for (const t of tokens) {
            const target = mapping && t in mapping ? mapping[t] : autoTarget(t, styles);
            if (target === '__drop__') continue;
            if (target === '__keep__') { out.add(t); continue; }
            target.split(' ').filter(Boolean).forEach(x => out.add(x));
        }
        if (out.size) el.className = [...out].join(' ');
        else el.removeAttribute('class');
    }
}

// Um título de capítulo dentro de uma União partia o <div> ao meio (o livro divide-se nos h1/h2): sai, com o que vier antes,
// para a frente da União. Corre depois do mapeamento dos títulos; a União que fica vazia desaparece.
function liftChapterHeadings(body: HTMLElement) {
    for (const union of Array.from(body.querySelectorAll('div.noBreak'))) {
        const children = Array.from(union.children);
        const last = children.map(el => el.matches('h1, h2') || !!el.querySelector('h1, h2')).lastIndexOf(true);
        union.before(...children.slice(0, last + 1));
        if (!union.children.length && !(union.textContent || '').trim()) union.remove();
    }
}

// Remapeia cabeçalhos por tag conforme a escolha do utilizador (mapping['h1'|'h2'|'h3']):
// outro h1-h3 → troca de nível; classe de parágrafo → vira <p class>; __drop__ → remove; senão mantém.
function applyHeadingMapping(body: HTMLElement, mapping?: Record<string, string>) {
    if (!mapping) return;
    for (const h of Array.from(body.querySelectorAll('h1,h2,h3'))) {
        const target = mapping[h.tagName.toLowerCase()];
        if (!target || target === '__keep__') continue;
        if (target === '__drop__') { h.remove(); continue; }
        const el = body.ownerDocument.createElement(/^h[1-3]$/.test(target) ? target : 'p');
        if (!/^h[1-3]$/.test(target)) el.className = target;
        else for (const { name, value } of Array.from(h.attributes)) el.setAttribute(name, value); // só muda o nível: o alinhamento fica
        el.innerHTML = h.innerHTML;
        h.replaceWith(el);
    }
}

// Remove <p> vazios (separadores) e funde corridas de <h1> consecutivos (número + título)
// num só <h1 class="chapter-break">nº<br>título</h1> (padrão de capítulo da nova plataforma).
// Nos <h2>/<h3> só se junta o par número + título ("1.", "Capítulo II", "Parte I"): dois seguidos podem ser dois títulos.
const CHAPTER_NUMBER = /^(?:(?:cap[íi]tulo|parte|t[íi]tulo)\s+)?(?:\d+|[IVXLC]+)\s*[.\-–—ºª]*$/i;
function mergeChapterHeadings(body: HTMLElement) {
    for (const p of Array.from(body.querySelectorAll('p'))) {
        if (!(p.textContent || '').trim() && !p.querySelector('img')) p.remove();
    }
    // O "-" sozinho que a plataforma antiga punha a separar o texto das notas.
    for (const p of Array.from(body.querySelectorAll('p')))
        if ((p.textContent || '').trim() === '-' && p.nextElementSibling?.matches('p.footnote')) p.remove();
    const h1s = Array.from(body.querySelectorAll('h1'));
    let i = 0;
    while (i < h1s.length) {
        const run = [h1s[i]];
        while (i + run.length < h1s.length && h1s[i + run.length].previousElementSibling === run[run.length - 1]) {
            run.push(h1s[i + run.length]);
        }
        if (run.length >= 2) {
            const merged = body.ownerDocument.createElement('h1');
            merged.className = 'chapter-break';
            merged.innerHTML = run.map(h => h.innerHTML.trim()).join('<br>');
            run[0].replaceWith(merged);
            run.slice(1).forEach(h => h.remove());
        }
        i += run.length;
    }
    const isNumber = (h: Element) => CHAPTER_NUMBER.test((h.textContent || '').trim());
    for (const h of Array.from(body.querySelectorAll('h2, h3'))) {
        const next = h.nextElementSibling;
        if (next?.tagName !== h.tagName || !isNumber(h) || isNumber(next) || !(next.textContent || '').trim()) continue;
        h.innerHTML = `${h.innerHTML.trim()}<br>${next.innerHTML.trim()}`;
        next.remove();
    }
}

// Lido como HTML, <a id="x"/> (XHTML) fica aberto e estende-se pelos parágrafos seguintes: a nota a seguir ficava com a âncora do capítulo.
const closeEmptyTags = (xhtml: string) =>
    xhtml.replace(/<(a|p|h[1-6]|span|div|em|strong|i|b|sup|sub|td|title)\b((?:[^<>"']|"[^"]*"|'[^']*')*)\/>/gi, '<$1$2></$1>');

// Links do Índice nos EPUBs antigos: apontam para "ficheiro.html" ou "ficheiro.html#id", e o mesmo id repete-se entre ficheiros.
// Passam a "#lnk-<nº do ficheiro>-<id>" (id vazio = início do ficheiro), únicos no livro, para o adaptInternalLinks. As notas não se tocam.
const LEGACY_LINK = 'lnk-';
function qualifyLegacyLinks(body: HTMLElement, path: string, docDir: string, docIndex: Map<string, number>) {
    const isNote = (id: string) => /^(foot)?note/i.test(id);
    const own = docIndex.get(path);
    for (const el of Array.from(body.querySelectorAll('[id]'))) if (!isNote(el.id)) el.id = `${LEGACY_LINK}${own}-${el.id}`;
    for (const a of Array.from(body.querySelectorAll('a[href]'))) {
        const href = a.getAttribute('href')!;
        const [file, id = ''] = href.split('#');
        const target = file ? docIndex.get(resolvePath(docDir, file)) : own;
        if (/^\w+:/.test(href) || isNote(id) || target === undefined) continue;
        a.setAttribute('href', `#${LEGACY_LINK}${target}-${id}`);
    }
    const first = Array.from(body.querySelectorAll('h1, h2, h3, p')).find(el => (el.textContent || '').trim() || el.querySelector('img'));
    if (!first) return;
    const start = body.ownerDocument.createElement('span');
    start.id = `${LEGACY_LINK}${own}-`;
    first.prepend(start);
}

// Notas antigas (marcador * + ids note/footnote por par) → convenção nova (sequencial):
//   ref  <a id="noteX" href="#footnoteX"><sup>*</sup></a> → <sup><a href="#footnote-N" class="footnote-ref">N</a></sup>
//   def  <p class="footnote"><a id="footnoteX" …><sup>*</sup></a> txt → <p class="footnote" id="footnote-N"><sup>N</sup> txt</p>
function adaptLegacyFootnotes(html: string): string {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    let n = 0;
    for (const def of Array.from(doc.querySelectorAll('p.footnote'))) {
        n++;
        const anchor = def.querySelector(`a[id]:not([id^="${LEGACY_LINK}"])`); // um destino do Índice (legenda com classe footnote) não é a nota
        const fnId = anchor?.getAttribute('id'); // footnoteX
        if (fnId) {
            const ref = doc.querySelector(`a[href$="#${fnId}"]`);
            if (ref) ref.outerHTML = `<sup><a href="#footnote-${n}" class="footnote-ref">${n}</a></sup>`;
        }
        if (anchor) anchor.remove();
        const text = def.innerHTML.trim();
        def.className = 'footnote';
        def.setAttribute('id', `footnote-${n}`);
        def.innerHTML = `<sup>${n}</sup> ${text}`;
    }
    return doc.body.innerHTML;
}

// Abre o EPUB e resolve OPF + manifest + spine (passos 1–2, partilhado por scan e extract).
async function openEpub(file: File) {
    const zip = await JSZip.loadAsync(file);

    // 1. container.xml → caminho do OPF
    const containerXml = await zip.file('META-INF/container.xml')?.async('text');
    if (!containerXml) throw new Error('EPUB inválido: falta META-INF/container.xml');
    const container = new DOMParser().parseFromString(containerXml, 'application/xml');
    const opfPath = container.getElementsByTagName('rootfile')[0]?.getAttribute('full-path');
    if (!opfPath) throw new Error('EPUB inválido: OPF não encontrado');
    const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';

    // 2. OPF → manifest (id→href) + spine (ordem)
    const opfXml = await zip.file(opfPath)!.async('text');
    const opf = new DOMParser().parseFromString(opfXml, 'application/xml');
    const manifest = new Map<string, string>();
    for (const item of Array.from(opf.getElementsByTagName('item'))) {
        const id = item.getAttribute('id'), href = item.getAttribute('href');
        if (id && href) manifest.set(id, href);
    }
    const spineHrefs: string[] = [];
    for (const ir of Array.from(opf.getElementsByTagName('itemref'))) {
        const href = manifest.get(ir.getAttribute('idref') || '');
        if (href) spineHrefs.push(href);
    }
    return { zip, opfDir, opfXml, opf, manifest, spineHrefs };
}

// EPUB de plataforma ANTIGA? (spine não usa *.xhtml). Só estes precisam de mapeamento de classes.
const isLegacyEpub = (spineHrefs: string[]) =>
    spineHrefs.length > 0 && !spineHrefs[0].toLowerCase().endsWith('.xhtml');

// Todos os stylesheets do zip, juntos.
async function collectCss(zip: JSZip): Promise<string> {
    let css = '';
    for (const [name, entry] of Object.entries(zip.files)) {
        if (name.toLowerCase().endsWith('.css')) css += await entry.async('text') + '\n';
    }
    return css;
}
const collectClassStyles = async (zip: JSZip) => parseClassStyles(await collectCss(zip));

export interface EpubClassInfo {
    name: string;      // classe legacy encontrada no corpo
    count: number;     // nº de elementos que a usam
    sample: string;    // 1º texto não-vazio (para o utilizador reconhecer)
    suggested: string; // alvo auto (autoTarget) — seed do dropdown
    group?: string;    // classes com o mesmo valor têm CSS igual ('' = sem CSS): uma só escolha. Sem valor = sempre à parte
}

// Analisa um EPUB para o modal de mapeamento: lista as classes legacy usadas no corpo.
// EPUB não-antigo → { legacy:false } (importa direto, sem modal).
export async function scanEpubClasses(file: File): Promise<{ legacy: boolean; classes: EpubClassInfo[] }> {
    const { zip, opfDir, spineHrefs } = await openEpub(file);
    if (!isLegacyEpub(spineHrefs)) return { legacy: false, classes: [] };

    const styles = await collectClassStyles(zip);
    // Títulos, caixas e classes com função conhecida ficam à parte: mesmo aspeto não é a mesma função.
    const groupOf = (name: string) => NEW_CLASSES.has(name) || LEGACY_CLASS_MAP[name] ? undefined : styleOf(styles, name).signature;
    const info = new Map<string, EpubClassInfo>();
    for (const href of spineHrefs) {
        const xhtml = await zip.file(resolvePath(opfDir, href))?.async('text');
        if (!xhtml) continue;
        const doc = new DOMParser().parseFromString(xhtml, 'text/html');
        const bump = (name: string, suggested: string, text: string, group?: string) => {
            let e = info.get(name);
            if (!e) { e = { name, count: 0, sample: '', suggested, group }; info.set(name, e); }
            e.count++;
            if (!e.sample && text) e.sample = text.slice(0, 80);
        };
        for (const el of Array.from(doc.body.querySelectorAll('[class]'))) {
            const tokens = (el.getAttribute('class') || '').split(/\s+/).filter(Boolean);
            if (tokens.includes('footnote')) continue; // sempre forçado a footnote — fora do mapeamento
            const text = (el.textContent || '').trim();
            for (const t of tokens) bump(t, autoTarget(t, styles), text, groupOf(t));
        }
        // Cabeçalhos (tag, não classe) — remapáveis por tag; sugestão = manter o próprio nível.
        for (const h of Array.from(doc.body.querySelectorAll('h1,h2,h3'))) {
            const tag = h.tagName.toLowerCase();
            bump(tag, tag, (h.textContent || '').trim());
        }
    }
    return { legacy: true, classes: [...info.values()].sort((a, b) => b.count - a.count) };
}

// Links internos (ex. Índice → capítulos/subsecções do InDesign) → modelo da app: o cleanEditorHtml apaga
// todo o <a>, por isso a entrada vira span.idx-link (data-target) e o destino ganha p.chapter-anchor com o id;
// só no export voltam a ser <a> (ver export/epub/index-links.ts). Depois de um título (o marcador de
// capítulo é inserido ANTES dele, a âncora ficaria no capítulo anterior); nos restantes, antes do bloco.
export function adaptInternalLinks(html: string, links = 'a[href]'): string {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const ids = new Map<string, string>(); // id original → data-target
    for (const a of Array.from(doc.querySelectorAll(links))) {
        const id = a.getAttribute('href')!.split('#')[1];
        if (!id || /^\w+:/.test(a.getAttribute('href')!)) continue;
        const target = doc.getElementById(id);
        const block = target?.closest('p, h1, h2, h3, h4, h5, h6, li');
        if (!block) continue;
        let anchorId = ids.get(id);
        if (!anchorId) {
            anchorId = epubTargetId(ids.size + 1);
            ids.set(id, anchorId);
            const marker = doc.createElement('p');
            marker.className = CHAPTER_ANCHOR_CLASS;
            marker.id = anchorId;
            if (/^H[1-6]$/.test(block.tagName)) block.after(marker); else block.before(marker);
        }
        const span = doc.createElement('span');
        span.className = IDX_LINK_CLASS;
        span.setAttribute('data-target', anchorId);
        while (a.firstChild) span.appendChild(a.firstChild);
        a.replaceWith(span);
    }
    return ids.size ? doc.body.innerHTML : html;
}

export async function extractEpub(file: File, mapping?: Record<string, string>): Promise<ExtractedDocument> {
    const { zip, opfDir, opfXml, opf, manifest, spineHrefs } = await openEpub(file);


    // Capa (separada do livro) → não entra na galeria; devolvida à parte para ficar como capa do ebook.
    // <meta name="cover"> ou item cover-image; sem nada declarado → 1.ª imagem da página de capa do spine.
    const skipIds = new Set<string>();
    const metaCover = Array.from(opf.getElementsByTagName('meta'))
        .find(mt => mt.getAttribute('name') === 'cover')?.getAttribute('content');
    let coverHref = metaCover ? manifest.get(metaCover) : undefined;
    if (!coverHref) coverHref = Array.from(opf.getElementsByTagName('item'))
        .find(it => (it.getAttribute('properties') || '').split(/\s+/).includes('cover-image'))
        ?.getAttribute('href') || undefined;
    let coverPath = coverHref ? resolvePath(opfDir, coverHref) : undefined;
    if (!coverPath) {
        const coverPage = spineHrefs.find(h => /(^|\/)(cover|capa)[^/]*\.x?html?$/i.test(h));
        const src = coverPage && (await zip.file(resolvePath(opfDir, coverPage))?.async('text'))?.match(/<img\b[^>]*\bsrc="([^"]+)"/i)?.[1];
        if (coverPage && src) coverPath = resolvePath(opfDir + coverPage.slice(0, coverPage.lastIndexOf('/') + 1), src);
    }
    let cover: Blob | undefined;
    if (coverPath) {
        const cm = coverPath.match(/([^/]+)\.([A-Za-z0-9]+)$/);
        if (cm) skipIds.add(cm[1]);
        const data = await zip.file(coverPath)?.async('arraybuffer');
        if (data && cm) cover = new Blob([data], { type: imageType(data, cm[2]) || 'image/jpeg' });
    }

    // EPUB de plataforma ANTIGA? (não usa OEBPS/*.xhtml). Se sim, adaptar classes/estrutura/notas.
    const isLegacy = isLegacyEpub(spineHrefs);
    const styles = isLegacy ? await collectClassStyles(zip) : new Map<string, ClassStyle>();

    // 3. Processar cada documento do spine por ordem
    const images = new Map<string, Blob>();
    const imageIds = new Map<string, string>(); // caminho no zip → id na galeria
    const bodies: string[] = [];
    const docIndex = new Map(spineHrefs.map((href, i): [string, number] => [resolvePath(opfDir, href), i]));
    for (const href of spineHrefs) {
        const xhtml = await zip.file(resolvePath(opfDir, href))?.async('text');
        if (!xhtml) continue;
        const docDir = href.includes('/') ? opfDir + href.slice(0, href.lastIndexOf('/') + 1) : opfDir;
        const doc = new DOMParser().parseFromString(isLegacy ? closeEmptyTags(xhtml) : xhtml, 'text/html');
        const body = doc.body;

        unwrapSections(body);
        if (isLegacy) {
            groupLegacyBoxes(body, styles, mapping);
            adaptLegacyClasses(body, styles, mapping);
            mergeChapterHeadings(body); // antes do mapeamento: dois <h2> promovidos a <h1> são dois títulos, não se fundem
            applyHeadingMapping(body, mapping);
            liftChapterHeadings(body);
            qualifyLegacyLinks(body, resolvePath(opfDir, href), docDir, docIndex);
        } else {
            reverseFootnotes(body);
        }
        reversePagebreaks(body);
        reverseUnderline(body);
        const hadCover = await reverseImages(body, zip, docDir, images, skipIds, imageIds);

        let content = body.innerHTML.trim();
        if (!content) continue;
        // página da capa (só a imagem, que vai à parte como capa do ebook) → sem capítulo "Capa"
        if (hadCover && !body.textContent?.trim() && !body.querySelector('img, .pagebreak')) continue;
        // Reconstruir título de quebra (export próprio remove o heading do corpo). Título = <title> do
        // ficheiro — nunca o nav (no InDesign traz o page-list → capítulos "1", "161"…); sem texto (ou só o nome
        // do ficheiro) → sem título, junta ao capítulo anterior.
        if (!isLegacy && !/^<h[12][\s>]/i.test(content)) {
            const title = chapterTitleOf(doc.querySelector('title')?.textContent || '', href);
            if (title) content = `<h2 class="chapter-break">${escapeHtml(title)}</h2>\n` + content;
        }
        bodies.push(content);
    }

    let html = bodies.join('\n');
    if (isLegacy) html = adaptInternalLinks(adaptLegacyFootnotes(html), `a[href^="#${LEGACY_LINK}"]`) // renumera notas (* + ids → sequencial)
        .replace(new RegExp(`<span id="${LEGACY_LINK}\\d+-"></span>| id="${LEGACY_LINK}[^"]*"`, 'g'), ''); // os ids provisórios já não servem
    else html = adaptInternalLinks(html);

    const fallbackIsbn = file.name.replace(/\.epub$/i, '');
    const metadata = parseOpfMetadata(opfXml, fallbackIsbn);
    const css = await collectCss(zip);
    return { html, images, metadata, cover, ...(customStyleClasses(css).length ? { customCss: css } : {}) };
}

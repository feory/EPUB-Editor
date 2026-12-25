import JSZip from 'jszip';
import type { ExtractedDocument } from './document-importer';
import { toNCName } from '../export/epub/image-utils';
import { sanitizeImageFilename } from '../../utils/format';
import { chapterTitleOf } from '../../utils/chapter-title';
import { customStyleClasses } from '../../utils/book-css';
import { adaptInternalLinks, decodeHref, resolvePath } from './epub-links';
import { listLegacyClasses, openLegacyBook, readLegacyToc, type EpubClassInfo } from './epub-legacy';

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

// Analisa um EPUB para o modal de mapeamento: lista as classes legacy usadas no corpo.
// EPUB não-antigo → { legacy:false } (importa direto, sem modal).
export async function scanEpubClasses(file: File): Promise<{ legacy: boolean; classes: EpubClassInfo[] }> {
    const { zip, opfDir, spineHrefs } = await openEpub(file);
    if (!isLegacyEpub(spineHrefs)) return { legacy: false, classes: [] };

    const pages = await Promise.all(spineHrefs.map(href => zip.file(resolvePath(opfDir, href))?.async('text')));
    return { legacy: true, classes: listLegacyClasses(await collectCss(zip), pages.filter(p => p !== undefined)) };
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
    const css = await collectCss(zip);
    const legacy = isLegacyEpub(spineHrefs) ? openLegacyBook(css, spineHrefs.map(href => resolvePath(opfDir, href)), mapping) : null;

    const ncxHref = legacy && [...manifest.values()].find(href => /\.ncx$/i.test(href));
    const ncxPath = ncxHref ? resolvePath(opfDir, ncxHref) : '';
    const toc = readLegacyToc(await zip.file(ncxPath)?.async('text') ?? '', ncxPath.slice(0, ncxPath.lastIndexOf('/') + 1));

    // 3. Processar cada documento do spine por ordem
    const images = new Map<string, Blob>();
    const imageIds = new Map<string, string>(); // caminho no zip → id na galeria
    const bodies: string[] = [];
    for (const href of spineHrefs) {
        const xhtml = await zip.file(resolvePath(opfDir, href))?.async('text');
        if (!xhtml) continue;
        const docDir = href.includes('/') ? opfDir + href.slice(0, href.lastIndexOf('/') + 1) : opfDir;
        const doc = legacy ? legacy.parsePage(xhtml) : new DOMParser().parseFromString(xhtml, 'text/html');
        const body = doc.body;

        unwrapSections(body);
        if (legacy) legacy.adaptPage(body, resolvePath(opfDir, href));
        else reverseFootnotes(body);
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
        if (!legacy && !/^<h[12][\s>]/i.test(content)) {
            const title = chapterTitleOf(doc.querySelector('title')?.textContent || '', href);
            if (title) content = `<h2 class="chapter-break">${escapeHtml(title)}</h2>\n` + content;
        }
        bodies.push((toc.get(resolvePath(opfDir, href)) ?? '') + content);
    }

    const joined = bodies.join('\n');
    const html = legacy ? legacy.finish(joined) : adaptInternalLinks(joined);

    const fallbackIsbn = file.name.replace(/\.epub$/i, '');
    const metadata = parseOpfMetadata(opfXml, fallbackIsbn);
    return { html, images, metadata, cover, ...(customStyleClasses(css).length ? { customCss: css } : {}) };
}

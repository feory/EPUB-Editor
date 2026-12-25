// Caminhos e links internos de um EPUB importado (da app, do InDesign ou da plataforma antiga).
import { CHAPTER_ANCHOR_CLASS, IDX_LINK_CLASS, epubTargetId } from '../../utils/indice-marker';

// Resolve um href relativo (com ../) contra o diretório do documento, dentro do zip.
// "%28" → "(": os hrefs vêm codificados, os nomes no zip não. Um "%" literal fica como está.
export const decodeHref = (href: string) => { try { return decodeURIComponent(href); } catch { return href; } };

export function resolvePath(baseDir: string, href: string): string {
    const parts = (baseDir + decodeHref(href)).split('/');
    const out: string[] = [];
    for (const p of parts) {
        if (p === '..') out.pop();
        else if (p !== '.' && p !== '') out.push(p);
    }
    return out.join('/');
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

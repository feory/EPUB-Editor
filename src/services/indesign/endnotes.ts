// Notas no FIM DO LIVRO (secção "Fontes e Notas": parágrafos começados por um nº elevado, numeração a
// reiniciar em cada capítulo) → fim de cada capítulo, na forma das notas do InDesign (a._idFootnoteLink +
// section._idFootnotes), que o convert já converte. Corre ANTES do convert e só a pedido do utilizador.
//   moveEndnotes(bytes) → { bytes, endnotes }   endnotes: null (não há) | { ok: false, reason } | { ok: true, … }
// Em dúvida recusa e devolve os bytes originais: nunca mover só parte.
// shortcut: um só ficheiro de notas e um ficheiro por capítulo; alargar quando aparecer um livro diferente.
import { openBook, packEpub, parseXml, serialize, type Resolve } from './book';
import { isExponent } from '../notes/read-notes';

const XHTML_NS = 'http://www.w3.org/1999/xhtml';
const EPUB_NS = 'http://www.idpf.org/2007/ops';

export type Endnotes = { ok: false; reason: string }
    | { ok: true; notes: number; unlinked: string[]; recovered?: string[]; dropped?: string[] }; // recovered: chamadas sem expoente ligadas; dropped: notas sem chamada apagadas (dropUnlinked)
type Note = { lead: Element; paragraphs: Element[] };

const fileName = (href: string) => decodeURIComponent(href.split('#')[0].split('/').pop()!);
const isRaised = (el: Element, resolve: Resolve) => el.localName === 'sup' || (el.localName === 'span'
    && /super/.test(resolve('span', (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean))['vertical-align'] ?? ''));
const numberOf = (el: Element) => /^\s*\d+\s*$/.test(el.textContent ?? '') ? Number(el.textContent) : 0;

// o nº elevado que abre um parágrafo de nota (null = o parágrafo não é o início de uma nota)
function leadOf(p: Element, resolve: Resolve): Element | null {
    const first = Array.from(p.querySelectorAll('span, sup')).find(el => isRaised(el, resolve) && numberOf(el));
    return first && (p.textContent ?? '').trimStart().startsWith(first.textContent!.trim()) ? first : null;
}

function textBefore(el: Element): string {
    let out = '';
    for (let n: Node = el; n.parentNode && !/^(p|li|body)$/i.test(n.nodeName); n = n.parentNode) {
        for (let s = n.previousSibling; s; s = s.previousSibling) out = (s.textContent ?? '') + out;
    }
    return out;
}

// chamadas de um capítulo: nº → 1.º elevado com esse nº que não seja expoente (10², km²)
function callsOf(doc: Document, resolve: Resolve) {
    const calls = new Map<number, Element>();
    for (const el of Array.from(doc.querySelectorAll('body span, body sup'))) {
        const n = numberOf(el);
        if (!n || calls.has(n) || !isRaised(el, resolve) || el.closest('a[href], section._idFootnotes')) continue;
        if (el.querySelector('a[href]') || isExponent(textBefore(el).slice(-120), String(n))) continue;
        calls.set(n, el);
    }
    return calls;
}

// Chamada que o InDesign deixou sem expoente (ex. "…na Terra76" em versaletes): só se houver UMA candidata com esse nº,
// colada a uma palavra ou pontuação, sem letras/números a seguir, e depois da chamada de uma nota anterior (não se exige
// que venha antes da seguinte: legendas de figuras ficam mais à frente no ficheiro). Em dúvida: null.
function flatCall(doc: Document, calls: Map<number, Element>, n: number, resolve: Resolve): Element | null {
    const all = Array.from(doc.querySelectorAll('body *'));
    const before = [...calls].sort((a, b) => a[0] - b[0]).filter(([k]) => k < n).at(-1)?.[1];
    if (!before) return null;
    const found = all.slice(all.indexOf(before) + 1).filter(el => {
        if (!/^(span|sup)$/.test(el.localName) || el.textContent !== String(n) || isRaised(el, resolve)
            || el.closest('a[href], section._idFootnotes') || el.querySelector('a[href]')) return false;
        const left = textBefore(el);
        let right = '';
        for (let node: Node = el; node.parentNode && !/^(p|li|body)$/i.test(node.nodeName); node = node.parentNode) {
            for (let s = node.nextSibling; s; s = s.nextSibling) right += s.textContent ?? '';
        }
        return /[\p{L}\p{P}]$/u.test(left) && !/^[\p{L}\p{N}]/u.test(right) && !isExponent(left.slice(-120), String(n));
    });
    return found.length === 1 ? found[0] : null;
}

// grupos de notas (um por capítulo). Parágrafo sem nº: da mesma classe das notas = continuação da anterior;
// de outra classe = título de grupo, aceite só se a seguir começar uma nota 1 (senão perdia-se texto).
function groupsOf(doc: Document, resolve: Resolve): Note[][] | string {
    const body = doc.querySelector('body')!;
    const paragraphs = Array.from(body.querySelectorAll('p'));
    const compact = (s: string) => s.replace(/\s+/g, '');
    if (body.querySelector('img, table, ul, ol, svg, h1, h2, h3, h4, h5, h6')
        || compact(body.textContent ?? '') !== compact(paragraphs.map(p => p.textContent).join(''))) {
        return 'o ficheiro das notas tem conteúdo que não são notas';
    }
    const groups: Note[][] = [];
    let noteClass: string | null = null, headings = 0;
    for (const p of paragraphs) {
        if (!(p.textContent ?? '').trim()) continue;
        const lead = leadOf(p, resolve), cls = p.getAttribute('class') ?? '';
        if (lead) {
            const n = numberOf(lead);
            if (n === 1) { groups.push([]); headings = 0; }
            const group = groups.at(-1);
            if (!group || headings || n !== group.length + 1) return `numeração inesperada na nota ${n}`;
            noteClass ??= cls;
            group.push({ lead, paragraphs: [p] });
        } else if (groups.length && !headings && cls === noteClass) {
            groups.at(-1)!.at(-1)!.paragraphs.push(p);
        } else headings++;
    }
    return headings ? 'há texto depois da última nota que não é uma nota' : groups;
}

const unwrap = (el: Element) => el.replaceWith(...Array.from(el.childNodes));

export const writeDoc = (doc: Document) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
${serialize(doc.documentElement).replace(/&nbsp;/g, '&#160;')}
`;

export async function moveEndnotes(bytes: Uint8Array, opts: { dropUnlinked?: boolean } = {}): Promise<{ bytes: Uint8Array; endnotes: Endnotes | null }> {
    const { zip, opfPath, opfDir, opf, items, documents, resolve } = await openBook(bytes);
    const candidates = documents.filter(({ doc }) => {
        if (doc.querySelector('a._idFootnoteLink, [role="doc-noteref"]')) return false;
        const ps = Array.from(doc.querySelectorAll('body p')).filter(p => (p.textContent ?? '').trim());
        const numbered = ps.filter(p => leadOf(p, resolve)).length;
        return numbered >= 2 && numbered * 3 >= ps.length;
    });
    if (!candidates.length) return { bytes, endnotes: null };
    const refuse = (reason: string) => ({ bytes, endnotes: { ok: false as const, reason } });
    if (candidates.length > 1) return refuse(`vários ficheiros de notas: ${candidates.map(c => c.href).join(', ')}`);

    const source = candidates[0];
    const groups = groupsOf(source.doc, resolve);
    if (typeof groups === 'string') return refuse(groups);
    const chapters = documents.filter(d => d !== source)
        .map(d => ({ ...d, calls: callsOf(d.doc, resolve) })).filter(c => c.calls.has(1));
    if (chapters.length !== groups.length) return refuse(`${groups.length} grupos de notas para ${chapters.length} capítulos com chamadas`);
    const weak = chapters.find((c, i) => groups[i].filter((_, n) => c.calls.has(n + 1)).length * 2 < groups[i].length);
    if (weak) return refuse(`as chamadas de ${weak.href} não batem com as notas`);

    // ligações para o ficheiro das notas: URL mal exportado pelo InDesign → ligação web; entrada de índice → sai
    const target = fileName(source.href);
    const pointsHere = (a: Element) => fileName(a.getAttribute('href') ?? '') === target;
    const linksHere = (root: Document) => Array.from(root.querySelectorAll('a[href]')).filter(pointsHere);
    for (const a of linksHere(source.doc)) {
        const url = (a.textContent ?? '').trim();
        if (/^(https?:\/\/|www\.)\S+$/.test(url)) a.setAttribute('href', url.startsWith('http') ? url : `https://${url}`);
        else unwrap(a);
    }
    // páginas impressas da secção de notas deixam de existir (o InDesign às vezes mete texto lá dentro: fica)
    source.doc.querySelectorAll('[role="doc-pagebreak"]').forEach(unwrap);

    const changed = new Set<(typeof documents)[number]['doc']>();
    const unlinked: string[] = [], recovered: string[] = [], dropped: string[] = [];
    chapters.forEach((chapter, c) => {
        const doc = chapter.doc;
        const make = (tag: string, attrs: Record<string, string> = {}) => {
            const el = doc.createElementNS(XHTML_NS, tag);
            for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
            return el;
        };
        const section = make('section', { class: '_idFootnotes', role: 'doc-endnotes' });
        const list = make('ol', { class: '_listStyleNone' });
        section.setAttributeNS(EPUB_NS, 'epub:type', 'endnotes');
        section.appendChild(list);
        groups[c].forEach(({ lead, paragraphs }, i) => {
            const n = String(i + 1), id = `nota-${c + 1}-${n}`;
            let call = chapter.calls.get(i + 1);
            const flat = call ? null : flatCall(doc, chapter.calls, i + 1, resolve);
            if (flat) { // passa a <sup>: sem as classes que a deixavam ao nível do texto
                recovered.push(`${chapter.href}, nota ${n} («…${textBefore(flat).slice(-30)}${n}»)`);
                call = make('sup');
                call.append(...Array.from(flat.childNodes));
                flat.replaceWith(call);
                chapter.calls.set(i + 1, call);
            }
            if (!call && opts.dropUnlinked) { dropped.push(`${chapter.href}, nota ${n}`); return; } // a numeração das outras mantém-se
            const number = call ? make('a', { class: '_idFootnoteAnchor', role: 'doc-backlink', href: `#${id}-ref` }) : make('sup');
            number.textContent = n;
            if (call) {
                const a = make('a', { id: `${id}-ref`, class: '_idFootnoteLink', role: 'doc-noteref', href: `#${id}` });
                a.setAttributeNS(EPUB_NS, 'epub:type', 'noteref');
                a.append(...Array.from(call.childNodes));
                call.appendChild(a);
            } else unlinked.push(`${chapter.href}, nota ${n}`);
            // "<nº>\ttexto" → nº (ligação de volta) + espaço + texto
            const after = lead.nextSibling;
            if (after?.nodeType === 3) after.textContent = after.textContent!.replace(/^\s+/, '');
            lead.replaceWith(number, source.doc.createTextNode(' '));
            const li = make('li', { id, class: '_idFootnote' });
            for (const p of paragraphs) li.appendChild(doc.importNode(p, true));
            list.appendChild(li);
        });
        // no fim do capítulo, dentro do contentor do InDesign se houver
        const body = doc.querySelector('body')!;
        const last = body.lastElementChild;
        (last?.localName === 'div' && !last.getAttribute('role') ? last : body).appendChild(section);
        changed.add(doc);
    });
    for (const { doc } of documents.filter(d => d !== source)) {
        for (const a of linksHere(doc)) {
            const p = a.closest('p');
            if (p && p.textContent?.trim() === a.textContent?.trim()) p.remove(); else unwrap(a);
            changed.add(doc);
        }
    }
    for (const { href, doc } of documents) if (changed.has(doc)) zip.file(opfDir + href, writeDoc(doc));

    // nav (fora dos documentos de conteúdo) e ncx
    for (const item of items.filter(i => i.type === 'application/xhtml+xml' && !documents.some(d => d.href === i.href))) {
        const doc = parseXml(await zip.file(opfDir + item.href)!.async('text'));
        const links = linksHere(doc);
        if (!links.length) continue;
        for (const a of links) (a.closest('li') ?? a).remove();
        doc.querySelectorAll('ol').forEach(ol => { if (!ol.querySelector('li')) ol.remove(); });
        zip.file(opfDir + item.href, writeDoc(doc));
    }
    for (const item of items.filter(i => i.type === 'application/x-dtbncx+xml')) {
        let ncx = await zip.file(opfDir + item.href)!.async('text'), before = '';
        const entry = /\s*<(navPoint|pageTarget)\b(?:(?!<(?:navPoint|pageTarget)\b|<\/(?:navPoint|pageTarget)>)[\s\S])*?<content\b[^>]*src="([^"]*)"[^>]*\/>\s*<\/\1>/g;
        while (ncx !== before) {
            before = ncx;
            ncx = ncx.replace(entry, (m, _tag, src) => fileName(src) === target ? '' : m);
        }
        zip.file(opfDir + item.href, ncx);
    }
    const item = items.find(i => i.href === source.href)!;
    zip.file(opfPath, opf.replace(item.raw, '')
        .replace(new RegExp(`\\s*<itemref\\b[^>]*idref="${item.id}"[^>]*/>`), '')
        .replace(/\s*<reference\b[^>]*href="([^"]*)"[^>]*\/>/g, (m, href) => fileName(href) === target ? '' : m));
    zip.remove(opfDir + source.href);

    return { bytes: await packEpub(zip), endnotes: { ok: true, notes: groups.reduce((s, g) => s + g.length, 0), unlinked, ...(recovered.length ? { recovered } : {}), ...(dropped.length ? { dropped } : {}) } };
}

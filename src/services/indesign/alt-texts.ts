// Texto alternativo da capa e das imagens do conteúdo: listar (com o contexto que ajuda a descrevê-las) e aplicar o
// que o utilizador aprovou.
//   listImages(bytes)             → BookImage[] (uma por ficheiro de imagem, por ordem de leitura)
//   applyAlts(body, href, alts)   → escreve alt / marca como decorativa as <img> do documento `href`
//   writeAlts(bytes, alts)        → o mesmo EPUB só com o texto alternativo escrito (sem optimizar nem adaptar)
import { openBook, packEpub } from './book';

/** Chave = caminho da imagem relativo ao OPF (o mesmo ficheiro leva o mesmo texto em todas as ocorrências). */
export type Alts = Record<string, { alt: string; decorative?: boolean }>;
export type BookImage = {
    path: string; type: string; bytes: Uint8Array; chapter: string;
    before: string; after: string;   // texto do bloco antes e depois (a legenda costuma estar num deles)
    alt: string; decorative: boolean; count: number;
};

const pathOf = (src: string, href: string) => decodeURIComponent(new URL(src, `file:///${encodeURI(href)}`).pathname.slice(1));
const isDecorative = (img: Element) => /^(presentation|none)$/.test(img.getAttribute('role') ?? '');

/** `book` = o livro já aberto (só leitura), em vez de o abrir de novo. */
export async function listImages(bytes: Uint8Array, book?: Awaited<ReturnType<typeof openBook>>): Promise<BookImage[]> {
    const { zip, opfDir, items, documents, covers } = book ?? await openBook(bytes);
    const found = new Map<string, BookImage>();
    for (const { href, doc } of [...covers, ...documents]) {
        const nodes = Array.from(doc.querySelectorAll('body p, body h1, body h2, body h3, body h4, body h5, body h6, body img'));
        const textOf = (list: Element[]) => list.map(n => n.localName === 'img' ? '' : (n.textContent ?? '').replace(/\s+/g, ' ').trim())
            .find(Boolean)?.slice(0, 240) ?? '';
        for (const [i, img] of nodes.entries()) {
            const src = img.localName === 'img' ? img.getAttribute('src') : null;
            if (!src) continue;
            const path = pathOf(src, href);
            const seen = found.get(path);
            if (seen) { seen.count++; continue; }
            const file = zip.file(opfDir + path);
            if (!file) continue;
            found.set(path, {
                path, type: items.find(item => item.href === path)?.type ?? '', bytes: await file.async('uint8array'),
                chapter: doc.querySelector('title')?.textContent ?? '',
                before: textOf(nodes.slice(0, i).reverse()), after: textOf(nodes.slice(i + 1)),
                alt: img.getAttribute('alt') ?? '', decorative: isDecorative(img), count: 1,
            });
        }
    }
    return [...found.values()];
}

export function applyAlts(body: Element, href: string, alts: Alts) {
    for (const img of Array.from(body.querySelectorAll('img'))) {
        const decision = alts[pathOf(img.getAttribute('src') ?? '', href)];
        if (!decision) continue;
        img.setAttribute('alt', decision.decorative ? '' : decision.alt);
        if (decision.decorative) img.setAttribute('role', 'presentation');
        else if (isDecorative(img)) img.removeAttribute('role');
    }
}

/** A língua em que está a maior parte do texto: o InDesign lista várias em dc:language e a 1.ª pode ser a de uma citação. */
export async function languageOf(bytes: Uint8Array) {
    const { documents, opf } = await openBook(bytes);
    const chars = new Map<string, number>();
    for (const { doc } of documents) {
        for (const p of Array.from(doc.querySelectorAll('body p'))) {
            const owner = p.closest('[lang]') ?? p.closest('[xml\\:lang]');
            const lang = owner?.getAttribute('lang') ?? owner?.getAttribute('xml:lang');
            if (lang) chars.set(lang, (chars.get(lang) ?? 0) + (p.textContent ?? '').length);
        }
    }
    return [...chars].sort((a, b) => b[1] - a[1])[0]?.[0] ?? opf.match(/<dc:language[^>]*>([^<]+)</)?.[1].trim() ?? 'pt';
}

const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/** Mexe só nos atributos das <img> no texto original: o resto do ficheiro fica byte a byte. */
export async function writeAlts(bytes: Uint8Array, alts: Alts) {
    const { zip, opfDir, documents, covers } = await openBook(bytes);
    for (const { href, raw } of [...covers, ...documents]) {
        const out = raw.replace(/<img\b[^>]*>/g, (tag) => {
            const src = tag.match(/\ssrc=(["'])(.*?)\1/)?.[2];
            const decision = src ? alts[pathOf(src.replace(/&amp;/g, '&'), href)] : undefined;
            if (!decision) return tag;
            const img = tag.replace(/\salt=(["'])[\s\S]*?\1/, '').replace(/\srole=(["'])(presentation|none)\1/, '');
            const added = decision.decorative ? 'alt="" role="presentation"' : `alt="${escapeAttr(decision.alt)}"`;
            return img.replace(/\s*\/?>$/, (end) => ` ${added}${end}`);
        });
        if (out !== raw) zip.file(opfDir + href, out);
    }
    return packEpub(zip);
}

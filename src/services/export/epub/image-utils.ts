import type JSZip from 'jszip';
import { isPlaceholderAlt, DECORATIVE_ATTR } from '../../../utils/image-alt';

export type ImageEntry = { id: string; filename: string; mediaType: string };

const IMAGE_EXT_BY_TYPE: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/svg+xml': 'svg',
};

const getImageExtension = (blob: Blob): string => IMAGE_EXT_BY_TYPE[blob.type] || 'png';

// id do manifesto OPF tem de ser XML NCName: sem ":" etc. e sem começar por dígito (Xerces
// reporta sempre "without colons" mesmo quando o problema real é o dígito inicial — ids tipo
// "001" vindos de imagens numeradas de EPUBs antigos disparavam RSC-005 apesar de não terem ":").
export const toNCName = (id: string): string => {
    const cleaned = id.replace(/[^A-Za-z0-9_-]/g, '_');
    return /^[A-Za-z_]/.test(cleaned) ? cleaned : `img-${cleaned}`;
};

// ids fixos do content.opf (assets.ts / epub-service.ts).
const RESERVED_MANIFEST_IDS = /^(cover|cover-image|nav|ncx|style|pagelist|page-list|toc|BookId|isbn-id|src-id|section\d+)$/;

const createImageFilename = (id: string, blob: Blob, includeFolder = true): string => {
    const ext = getImageExtension(blob);
    return includeFolder ? `Images/${id}.${ext}` : `${id}.${ext}`;
};

// Parágrafo cujo único conteúdo é uma imagem nunca resolvida (data-image-id sem blob
// correspondente — ficheiro apagado/nunca carregado): src fica literalmente "placeholder" mesmo
// depois de replaceImageUrlsInContent. Só sai no export/preview (o editor mantém-na visível,
// para o autor saber que há uma imagem por resolver).
const PLACEHOLDER_IMAGE_P = /<p\b[^>]*>\s*<img\b[^>]*\bsrc=["']placeholder["'][^>]*\/?>\s*<\/p>/gi;

export const stripPlaceholderImages = (content: string): string => content.replace(PLACEHOLDER_IMAGE_P, '');

// Valor de um atributo da tag, até à MESMA aspa que o abriu: um apóstrofo dentro de alt="Retrato d'el-rei" faz parte do texto.
const attrOf = (tag: string, name: string): string | undefined =>
    tag.match(new RegExp(`\\s${name}=(["'])([\\s\\S]*?)\\1`, 'i'))?.[2].replace(/"/g, '&quot;'); // volta a sair entre aspas duplas

export const replaceImageUrlsInContent = (content: string, images: Map<string, Blob>): string => {
    if (images.size === 0) return content;
    // Pre-compute filenames once; then two passes total (not 2 new RegExp per image)
    const filenames = new Map<string, string>();
    images.forEach((blob, id) => filenames.set(id, createImageFilename(id, blob, true)));

    let processed = content.replace(/<img[^>]*?data-image-id=["']([^"']+)["'][^>]*?>/gi, (tag, id) => {
        const filename = filenames.get(id);
        if (!filename) return tag;
        const aligns = (attrOf(tag, 'class') || '').split(/\s+/).filter((c) => /^img-(left|right|center|inline)$/.test(c));
        const classAttr = aligns.length ? ` class="${aligns.join(' ')}"` : '';
        // Tamanho definido pelo resize do TinyMCE (setSizeProp: width como atributo HTML,
        // height como style inline) — preservar, senão o resize não sobrevive ao preview/export.
        const sizeAttrs = ['width', 'height', 'style'].map((name) => {
            const value = attrOf(tag, name);
            return value === undefined ? '' : ` ${name}="${value}"`;
        }).join('');
        // alt escrito pelo utilizador; placeholder (utils/image-alt) → "Imagem {id}".
        const altText = attrOf(tag, 'alt')?.trim();
        if (new RegExp(`\\s${DECORATIVE_ATTR}=["']true["']`, 'i').test(tag)) return `<img src="${filename}"${classAttr}${sizeAttrs} alt="" role="presentation" />`;
        const alt = isPlaceholderAlt(altText) ? `Imagem ${id}` : altText;
        return `<img src="${filename}"${classAttr}${sizeAttrs} alt="${alt}" />`;
    });

    processed = processed.replace(/src=["']\/api\/ebooks\/[^/]+\/images\/([^"'?/]+)[^"']*["']/gi, (m, id) => {
        const filename = filenames.get(id);
        return filename ? `src="${filename}"` : m;
    });
    return processed;
};

export const addImagesToArchive = (
    images: Map<string, Blob>,
    imagesFolder: JSZip,
): { manifestItems: string; entries: ImageEntry[] } => {
    const entries: ImageEntry[] = [];
    images.forEach((blob, id) => {
        const filename = createImageFilename(id, blob, false);
        imagesFolder.file(filename, blob);
        entries.push({ id, filename: createImageFilename(id, blob, true), mediaType: blob.type });
    });
    // ids únicos no manifest: não colidir com os fixos do OPF nem entre si (ex.: "a b" e "a_b" → "a_b")
    const used = new Set<string>();
    const manifestId = (id: string): string => {
        const base = RESERVED_MANIFEST_IDS.test(toNCName(id)) ? `img-${toNCName(id)}` : toNCName(id);
        let out = base;
        for (let n = 2; used.has(out); n++) out = `${base}-${n}`;
        used.add(out);
        return out;
    };
    const manifestItems = entries
        .map(({ id, filename, mediaType }) => `<item id="${manifestId(id)}" href="${filename}" media-type="${mediaType}"/>`)
        .join('\n    ');
    return { manifestItems, entries };
};

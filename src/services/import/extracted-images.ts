import { IMPORTED_ALT } from '../../utils/image-alt';
import { imageSrc } from '../../utils/book-image';
import { jpegUnder } from '../../utils/jpeg-under';
// Imagens extraídas pelos importadores (EPUB, IDML, Word, PDF) → servidor.
// Todos os extratores marcam a imagem como <img data-image-id="{id}" src="placeholder" …>; aqui sobe-se o blob
// e troca-se SÓ o src pelo URL do servidor — alt, class e o resto do que o extrator produziu ficam.

// Extensão real do blob (jpeg/png/…). EPS → .eps (servidor rasteriza com Ghostscript); PSD → .psd (ImageMagick).
export function uploadName(id: string, blob: Blob): string {
    const ext = blob.type === 'application/postscript' ? 'eps'
        : blob.type === 'image/vnd.adobe.photoshop' ? 'psd'
        : (blob.type.split('/')[1] || 'png');
    return `${id}.${ext}`;
}

// src="placeholder" → /api/ebooks/{isbn}/images/{id}, independente da ordem dos atributos.
// Sem alt → alt genérico (o Ace exige alt; alt="" de imagem decorativa é mantido).
export function pointImagesToServer(html: string, isbn: string, failed: ReadonlySet<string> = new Set()): string {
    return html.replace(/<img\b[^>]*>/gi, (tag) => {
        const id = tag.match(/data-image-id="([^"]+)"/)?.[1];
        if (!id || failed.has(id)) return tag;
        const out = tag.replace(/\bsrc="placeholder"/, `src="${imageSrc(isbn, id)}"`);
        return /\balt=/.test(out) ? out : out.replace(/^<img\b/i, `<img alt="${IMPORTED_ALT}"`);
    });
}

const MAX_IMAGE_BYTES = 2_000_000; // = MAX_IMAGE_SIZE do servidor (server/routes/images.js): uma só acima recusa o lote inteiro
// Ficheiros de origem que o servidor converte: têm lá um limite próprio, mais alto.
const SOURCE_TYPES = new Set(['application/postscript', 'image/vnd.adobe.photoshop', 'image/tiff']);
const shrinkImage = (blob: Blob) => jpegUnder(blob, MAX_IMAGE_BYTES, 2400);

/** Sobe as imagens; as grandes de mais são reduzidas. Uma que nem reduzida sirva fica por resolver no texto (src="placeholder", visível no editor). */
export async function uploadExtractedImages(
    isbn: string, html: string, images: Map<string, Blob>, upload: (fd: FormData) => Promise<unknown>, shrink = shrinkImage,
): Promise<string> {
    if (!images.size) return html;
    const fd = new FormData();
    const failed = new Set<string>();
    for (const [id, original] of images) {
        let blob = original;
        if (blob.size > MAX_IMAGE_BYTES && !SOURCE_TYPES.has(blob.type)) {
            try { blob = await shrink(blob); }
            catch (err) { console.error('Imagem por enviar (não se conseguiu reduzir):', id, err); failed.add(id); continue; }
        }
        fd.append('images', blob, uploadName(id, blob));
    }
    if (failed.size < images.size) await upload(fd);
    return pointImagesToServer(html, isbn, failed);
}

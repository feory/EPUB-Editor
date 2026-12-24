import { test, expect, mock } from 'bun:test';
import '../indesign/happy-dom'; // extractEpub usa o DOMParser global (browser)
import JSZip from 'jszip';
import { extractEpub, parseOpfMetadata } from './epub-importer';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);

async function makeEpub(opts: { declareCover: boolean }) {
    const zip = new JSZip();
    zip.file('mimetype', 'application/epub+zip');
    zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
    zip.file('OEBPS/image/capa.jpg', JPEG);
    const page = (body: string) => `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>T</title></head><body>${body}</body></html>`;
    zip.file('OEBPS/cover.xhtml', page('<img src="image/capa.jpg" alt=""/>'));
    zip.file('OEBPS/c1.xhtml', page('<h1>Um</h1><p>texto</p>'));
    zip.file('OEBPS/content.opf', `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Livro</dc:title><dc:identifier>9789720000000</dc:identifier>${opts.declareCover ? '<meta name="cover" content="capa"/>' : ''}</metadata>
<manifest><item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/><item id="capa" href="image/capa.jpg" media-type="image/jpeg"/><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest>
<spine><itemref idref="cover" linear="no"/><itemref idref="c1"/></spine></package>`);
    return new File([await zip.generateAsync({ type: 'arraybuffer' })], 'livro.epub');
}

test('extractEpub devolve a capa declarada no OPF (meta name="cover") e não a põe na galeria', async () => {
    const { cover, images } = await extractEpub(await makeEpub({ declareCover: true }));
    expect(cover?.type).toBe('image/jpeg');
    expect(new Uint8Array(await cover!.arrayBuffer())).toEqual(JPEG);
    expect(images.size).toBe(0);
});

test('extractEpub sem capa declarada usa a imagem da página de capa (cover.xhtml)', async () => {
    const { cover, images } = await extractEpub(await makeEpub({ declareCover: false }));
    expect(new Uint8Array(await cover!.arrayBuffer())).toEqual(JPEG);
    expect(images.size).toBe(0);
});

const opf = (meta: string) => `<package><metadata><dc:identifier>9789896948993</dc:identifier>${meta}</metadata></package>`;

test('parseOpfMetadata lê o ISBN físico do pageBreakSource (InDesign, com espaço após urn:isbn:)', () => {
    const m = parseOpfMetadata(opf('<meta property="pageBreakSource">urn:isbn: 9789896948986</meta>'), 'x');
    expect(m.physical_isbn).toBe('9789896948986');
    expect(parseOpfMetadata(opf(''), 'x').physical_isbn).toBeUndefined();
});

test('parseOpfMetadata tira o sufixo _ebook do título (InDesign)', () => {
    expect(parseOpfMetadata(opf('<dc:title>Porque falham as equipas_ebook</dc:title>'), 'x').title).toBe('Porque falham as equipas');
    expect(parseOpfMetadata(opf('<dc:title>O ebook do futuro</dc:title>'), 'x').title).toBe('O ebook do futuro');
});

test('parseOpfMetadata: ISBN vem do identificador que não é urn:uuid (EPUB exportado pela app)', () => {
    const bare = (ids: string) => `<package><metadata>${ids}</metadata></package>`;
    const uuid = '<dc:identifier id="BookId">urn:uuid:123e4567-e89b-12d3-a456-426614174000</dc:identifier>';
    expect(parseOpfMetadata(bare(uuid + '<dc:identifier id="isbn-id">978-972-44-3000-3</dc:identifier>'), 'x').ebook_isbn).toBe('978-972-44-3000-3');
    expect(parseOpfMetadata(bare(uuid), 'fallback').ebook_isbn).toBe('fallback');
});

test('notas exportadas vão em <div> (visíveis no leitor) no fim do capítulo e voltam a p.footnote ao importar', async () => {
    mock.module('file-saver', () => ({ saveAs: () => {} })); // exige DOM real só ao importar
    const { generateEpubBlob } = await import('../export/epub-service');
    const blob = await generateEpubBlob('<h1>Um</h1><p>texto<sup>1</sup></p><p class="footnote"><sup>1</sup> Nota um</p><p>fim</p>', { title: 'Livro', author: 'Autor' });
    const xhtml = await (await JSZip.loadAsync(await blob.arrayBuffer())).file('OEBPS/section1.xhtml')!.async('string');
    expect(xhtml).not.toContain('<aside');
    expect(xhtml).toMatch(/fim[\s\S]*<div id="[^"]+" epub:type="footnote" role="doc-footnote" class="footnote">/);
    const { html } = await extractEpub(new File([await blob.arrayBuffer()], 'livro.epub'));
    expect(html).toContain('<p class="footnote"><sup>1</sup> Nota um</p>');
});

test('export: só declara conformidade com alt escrito em todas as imagens (ou decorativas)', async () => {
    mock.module('file-saver', () => ({ saveAs: () => {} }));
    const { generateEpubBlob } = await import('../export/epub-service');
    const opfOf = async (body: string) => {
        const blob = await generateEpubBlob(`<h1>Um</h1><p>texto</p>${body}`, { title: 'Livro', author: 'Autor' });
        return (await JSZip.loadAsync(await blob.arrayBuffer())).file('OEBPS/content.opf')!.async('string');
    };
    const img = (attrs: string) => `<p><img src="/api/ebooks/x/images/fig1" data-image-id="fig1" ${attrs}></p>`;
    const plain = await opfOf(''); // sem imagens não se afirma modo visual nem textos alternativos
    expect(plain).toContain('dcterms:conformsTo');
    for (const gone of ['>visual<', 'alternativeText', 'textual,visual']) expect(plain).not.toContain(gone);
    for (const ok of [img('alt="Mapa de Moçambique"'), img('alt="" data-decorative="true"')]) {
        const opf = await opfOf(ok);
        for (const there of ['>visual<', 'alternativeText', 'textual,visual']) expect(opf).toContain(there);
        expect(opf).toContain('dcterms:conformsTo');
        expect(opf).toContain('<meta property="schema:accessModeSufficient">textual</meta>');
    }
    for (const bad of ['alt=""', 'alt="Imagem importada"', 'alt="Imagem fig1"', '']) {
        const opf = await opfOf(img(bad));
        for (const gone of ['conformsTo', 'accessibilitySummary', 'WCAG', 'alternativeText', 'accessModeSufficient">textual</meta>']) expect(opf).not.toContain(gone);
        expect(opf).toContain('<meta property="schema:accessMode">visual</meta>');
        expect(opf).toContain('<meta property="schema:accessibilityFeature">tableOfContents</meta>');
    }
});

async function epubWithImages(files: Record<string, string | Uint8Array>, body: string) {
    const zip = new JSZip();
    zip.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="content.opf"/></rootfiles></container>');
    zip.file('content.opf', '<package xmlns="http://www.idpf.org/2007/opf"><metadata/><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>');
    zip.file('c.xhtml', `<html><head><title>Um</title></head><body><h1>Um</h1>${body}</body></html>`);
    for (const [name, data] of Object.entries(files)) zip.file(name, data);
    return new File([await zip.generateAsync({ type: 'arraybuffer' })], 'livro.epub');
}

test('extractEpub: imagens com o mesmo nome em pastas ou extensões diferentes ficam as duas, cada uma no seu sítio', async () => {
    const { images, html } = await extractEpub(await epubWithImages(
        { 'a/fig1.png': 'A', 'b/fig1.png': 'B', 'a/fig1.jpg': 'C' },
        '<p><img src="a/fig1.png"/><img src="b/fig1.png"/><img src="a/fig1.jpg"/><img src="a/fig1.png"/></p>'));
    const shown = await Promise.all([...html.matchAll(/data-image-id="([^"]+)"/g)].map(m => images.get(m[1])!.text()));
    expect(shown).toEqual(['A', 'B', 'C', 'A']);
    expect(images.size).toBe(3);
});

test('extractEpub: o id é o nome com que o servidor grava a imagem ("foto (1).jpg" ficava partida)', async () => {
    const { images } = await extractEpub(await epubWithImages({ 'foto (1).jpg': 'A' }, '<p><img src="foto%20(1).jpg"/></p>'));
    expect([...images.keys()]).toEqual(['foto_1_']);
});

test('extractEpub: uma imagem acima de 2 MB já não desaparece do livro', async () => {
    const { images, html } = await extractEpub(await epubWithImages({ 'grande.png': 'x'.repeat(2_000_001) }, '<p><img src="grande.png"/></p>'));
    expect(images.get('grande')!.size).toBe(2_000_001);
    expect(html).toContain('data-image-id="grande"');
});

test('extractEpub: um JPEG chamado ".png" entra como JPEG (a extensão errada chumbava no EPUBCheck)', async () => {
    const { images } = await extractEpub(await epubWithImages({ 'figura1.png': JPEG, 'b.png': 'B' }, '<p><img src="figura1.png"/><img src="b.png"/></p>'));
    expect([...images.values()].map(b => b.type)).toEqual(['image/jpeg', 'image/png']);
});

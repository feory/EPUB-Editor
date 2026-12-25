// Testes de livro inteiro: EPUBs mínimos "à InDesign" construídos em memória → convertBook / verifyBook.
// Correr: bun test src/services/indesign
import { test, expect } from 'bun:test';
import '../happy-dom';
import JSZip from 'jszip';
import { parseXml } from '../book';
import { analyzeBook, convertBook, optimizeBook, verifyBook, OWN_STYLE, type BookMap } from '../commands';
import { parseOpfMetadata } from '../../import/epub-importer';

type Doc = { href: string; title: string; body: string };

const CSS = `
p.TXT { text-align: justify; text-indent: 1.2em; font-size: 1em; }
p.ABERTURA { text-align: center; font-size: 3em; }
p.NOTAS { font-size: 0.75em; }
span.Subido { vertical-align: super; }`;

const MAP: BookMap = {
    classes: {
        'p.TXT': { target: '' }, 'p.ABERTURA': { target: 'h1' }, 'p.NOTAS': { target: '' }, 'span.Subido': { target: 'sup' },
    },
};

// EPUB mínimo como o InDesign exporta: OPF + CSS próprio + documentos .xhtml (+ nav opcional, fora do conteúdo)
async function makeEpub(documents: Doc[], nav = '', metadata = ''): Promise<Uint8Array> {
    const zip = new JSZip();
    zip.file('mimetype', 'application/epub+zip');
    zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
    zip.file('OEBPS/css/idGeneratedStyles.css', CSS);
    const xhtml = (title: string, body: string) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="pt-PT"><head><title>${title}</title><link href="css/idGeneratedStyles.css" rel="stylesheet" type="text/css"/></head><body>${body}</body></html>`;
    documents.forEach(d => zip.file(`OEBPS/${d.href}`, xhtml(d.title, d.body)));
    if (nav) zip.file('OEBPS/toc.xhtml', xhtml('Conteúdo', `<nav epub:type="toc">${nav}</nav>`));
    zip.file('OEBPS/content.opf', `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">${metadata}</metadata><manifest>
${documents.map((d, i) => `<item id="d${i}" href="${d.href}" media-type="application/xhtml+xml"/>`).join('\n')}
${nav ? '<item id="toc" href="toc.xhtml" media-type="application/xhtml+xml" properties="nav"/>' : ''}
<item id="css" href="css/idGeneratedStyles.css" media-type="text/css"/>
</manifest><spine>${documents.map((_, i) => `<itemref idref="d${i}"/>`).join('')}</spine></package>`);
    return zip.generateAsync({ type: 'uint8array' });
}

async function readDoc(bytes: Uint8Array, href: string) {
    const zip = await JSZip.loadAsync(bytes);
    return parseXml(await zip.file(`OEBPS/${href}`)!.async('text'));
}
// CSS do editor mínimo (o real é o DEFAULT_CSS da app, passado pela CLI)
const EDITOR_CSS = `p { text-align: justify; text-indent: 0; margin: 0; }
.p-indent { text-indent: 2.15em !important; }
.p-top { margin-top: 30px !important; }
.p-center { text-align: center !important; text-indent: 0 !important; }`;
const convert = (bytes: Uint8Array) => convertBook(bytes, MAP, EDITOR_CSS);

test('notas: chamada em <sup><a noteref>, nota com vários parágrafos inteira e quebra de página lá dentro', async () => {
    const epub = await makeEpub([{ href: 'c1.xhtml', title: 'Um', body:
        '<p class="TXT">texto<span class="Subido"><a class="_idFootnoteLink" id="fn1-back" href="#fn1" epub:type="noteref">1</a></span> mais</p>' +
        '<section class="_idFootnotes"><ol class="_listStyleNone"><li class="_idFootnote" id="fn1">' +
        '<p class="NOTAS"><a class="_idFootnoteAnchor" href="#fn1-back">1</a> primeiro</p>' +
        '<div id="page9" role="doc-pagebreak" aria-label="9" epub:type="pagebreak"></div>' +
        '<p class="NOTAS">segundo</p></li></ol></section>' }]);
    const { bytes, report } = await convert(epub);
    const doc = await readDoc(bytes, 'c1.xhtml');
    expect(report.notes).toBe(1);
    expect(doc.querySelector('sup > a[role="doc-noteref"]')?.textContent).toBe('1');
    const aside = doc.querySelector('div.footnotes-section > div.footnote')!;
    expect(aside.getAttribute('id')).toBe('fn1');
    expect(Array.from(aside.querySelectorAll('p')).map(p => p.textContent?.trim())).toEqual(['1 primeiro', 'segundo']);
    expect(aside.querySelectorAll('p')[1].firstElementChild?.getAttribute('aria-label')).toBe('9'); // quebra no início do 2.º parágrafo
});

test('quebra de página em <div> entre parágrafos → <span> vazio no início do parágrafo seguinte', async () => {
    const epub = await makeEpub([{ href: 'c1.xhtml', title: 'Um', body:
        '<p class="TXT">antes</p><div id="page5" role="doc-pagebreak" aria-label="5" epub:type="pagebreak"></div><p class="TXT">depois</p>' }]);
    const doc = await readDoc((await convert(epub)).bytes, 'c1.xhtml');
    const pb = doc.querySelector('[role="doc-pagebreak"]')!;
    expect(pb.localName).toBe('span');
    expect(pb.parentElement?.textContent).toBe('depois');
    expect(pb.childNodes.length).toBe(0);
});

test('antes do Índice: Rosto e Ficha Técnica; títulos do rosto não criam capítulo', async () => {
    const epub = await makeEpub([
        { href: 'rosto.xhtml', title: 'Título original:', body: '<p class="ABERTURA">O Livro</p><img src="r.png" alt=""/>' },
        { href: 'ficha.xhtml', title: 'ficha', body: '<p class="TXT">© 2026 Editora · ISBN 978</p>' },
        { href: 'ind.xhtml', title: 'Índice', body: '<p class="TXT">Índice</p>' },
        { href: 'cap.xhtml', title: 'Capítulo 1', body: '<p class="ABERTURA">Capítulo 1</p><p class="TXT">texto</p>' },
    ]);
    const { bytes } = await convert(epub);
    const rosto = await readDoc(bytes, 'rosto.xhtml');
    expect(rosto.querySelector('title')?.textContent).toBe('Rosto');
    expect(rosto.querySelector('h1')).toBeNull();
    expect((await readDoc(bytes, 'ficha.xhtml')).querySelector('title')?.textContent).toBe('Ficha Técnica');
    expect((await readDoc(bytes, 'cap.xhtml')).querySelector('h1')?.textContent).toBe('Capítulo 1');
});

test('<h1> seguidos fundem-se num só (A<br/>B)', async () => {
    const epub = await makeEpub([{ href: 'c1.xhtml', title: 'Dois', body:
        '<p class="ABERTURA">Capítulo 2</p><p class="ABERTURA">O Título</p><p class="TXT">texto</p>' }]);
    const doc = await readDoc((await convert(epub)).bytes, 'c1.xhtml');
    const h1s = doc.querySelectorAll('h1');
    expect(h1s.length).toBe(1);
    expect(h1s[0].querySelector('br')).not.toBeNull();
    expect(h1s[0].textContent).toBe('Capítulo 2O Título');
});

test('parágrafo vazio (espaço à mão) sai e o seguinte ganha p-top', async () => {
    const epub = await makeEpub([{ href: 'c1.xhtml', title: 'Um', body: '<p class="TXT">a</p><p class="TXT"></p><p class="TXT">depois</p>' }]);
    const doc = await readDoc((await convert(epub)).bytes, 'c1.xhtml');
    expect(Array.from(doc.querySelectorAll('p')).map(p => p.getAttribute('class'))).toEqual(['p-indent', 'p-indent p-top']);
});

test('contentor com id referenciado no nav: o contentor sai, o id passa para dentro', async () => {
    const epub = await makeEpub(
        [{ href: 'c1.xhtml', title: 'Um', body: '<div id="box1" class="Quadro"><p class="TXT">dentro</p></div>' }],
        '<ol><li><a href="c1.xhtml#box1">Um</a></li></ol>');
    const doc = await readDoc((await convert(epub)).bytes, 'c1.xhtml');
    expect(doc.querySelector('div')).toBeNull();
    expect(doc.querySelector('#box1')?.textContent).toBe('dentro');
});

test('verify: original × optimizado limpo; e apanha texto perdido', async () => {
    const epub = await makeEpub([{ href: 'c1.xhtml', title: 'Um', body:
        '<p class="TXT">primeiro parágrafo</p><p class="TXT">segundo parágrafo</p>' }]);
    const { bytes } = await convert(epub);
    const ok = await verifyBook(epub, bytes);
    expect(ok.text.ok).toBe(true);
    expect(ok.diffs).toEqual([]);
    expect(ok.foreignClasses).toEqual([]);

    // estragar o optimizado de propósito: perder uma palavra
    const zip = await JSZip.loadAsync(bytes);
    const xml = await zip.file('OEBPS/c1.xhtml')!.async('text');
    zip.file('OEBPS/c1.xhtml', xml.replace('segundo parágrafo', 'segundo'));
    const bad = await verifyBook(epub, await zip.generateAsync({ type: 'uint8array' }));
    expect(bad.text.ok).toBe(false);
});

test('verify: caracteres fora do BMP (emoji) não dão falso texto perdido', async () => {
    const epub = await makeEpub([{ href: 'c1.xhtml', title: 'Um', body: '<p class="TXT">a 😀 b</p>' }]);
    const { bytes } = await convert(epub);
    expect((await verifyBook(epub, bytes)).text.ok).toBe(true);
});

test('verify: texto a mais no optimizado (o original é prefixo) também falha, com a posição no fim do original', async () => {
    const epub = await makeEpub([{ href: 'c1.xhtml', title: 'Um', body: '<p class="TXT">primeiro</p>' }]);
    const { bytes } = await convert(epub);
    const zip = await JSZip.loadAsync(bytes);
    const xml = await zip.file('OEBPS/c1.xhtml')!.async('text');
    zip.file('OEBPS/c1.xhtml', xml.replace('primeiro', 'primeiro e mais'));
    const extra = await verifyBook(epub, await zip.generateAsync({ type: 'uint8array' }));
    expect(extra.text.ok).toBe(false);
    expect(extra.text.at).toBe(extra.text.length);
});

test('verify: parágrafos fundidos mantêm o texto (ok) mas ficam sem par', async () => {
    const paragraphs = Array.from({ length: 20 }, (_, i) => `<p class="TXT">parágrafo ${i}</p>`).join('');
    const epub = await makeEpub([{ href: 'c1.xhtml', title: 'Um', body: paragraphs }]);
    const { bytes } = await convert(epub);
    const zip = await JSZip.loadAsync(bytes);
    const xml = await zip.file('OEBPS/c1.xhtml')!.async('text');
    // o texto fica todo, mas os parágrafos fundem-se: o texto bate e o emparelhamento não
    zip.file('OEBPS/c1.xhtml', xml.replace(/<\/p>\s*<p[^>]*>/g, ' '));
    const v = await verifyBook(epub, await zip.generateAsync({ type: 'uint8array' }));
    expect(v.text.ok).toBe(true); // o texto compara-se sem espaços: só o emparelhamento denuncia a fusão
    expect(v.unpaired).toBeGreaterThan(10);
});

test('título repetido em vários ficheiros só cria um capítulo: os seguintes ficam sem título', async () => {
    const epub = await makeEpub([
        { href: 'c1.xhtml', title: 'Sun Tzu disse:', body: '<p class="TXT">um</p>' },
        { href: 'c2.xhtml', title: 'Outro', body: '<p class="TXT">dois</p>' },
        { href: 'c3.xhtml', title: 'Sun Tzu disse:', body: '<p class="TXT">três</p>' },
    ]);
    const { bytes } = await convert(epub);
    expect((await readDoc(bytes, 'c1.xhtml')).querySelector('title')?.textContent).toBe('Sun Tzu disse:');
    expect((await readDoc(bytes, 'c3.xhtml')).querySelector('title')?.textContent).toBe('c3'); // nome do ficheiro = sem título
});

test('verify: EPUB já optimizado (notas no formato da app) conta as notas do original — não dá "notas 0 → N"', async () => {
    const epub = await makeEpub([{ href: 'c1.xhtml', title: 'Um', body:
        '<p class="TXT">texto<span class="Subido"><a class="_idFootnoteLink" id="fn1-back" href="#fn1" epub:type="noteref">1</a></span></p>' +
        '<section class="_idFootnotes"><ol class="_listStyleNone"><li class="_idFootnote" id="fn1">' +
        '<p class="NOTAS"><a class="_idFootnoteAnchor" href="#fn1-back">1</a> nota</p></li></ol></section>' }]);
    const once = (await convert(epub)).bytes;          // já no formato da app (div.footnote)
    const twice = (await convert(once)).bytes;         // escolher um EPUB já optimizado na Importação InDesign
    expect((await verifyBook(once, twice)).notes).toEqual([1, 1]);
});

test('EPUB já optimizado: optimizar de novo não muda nada (não perde capítulos nem subtítulos)', async () => {
    const epub = await makeEpub([{ href: 'c1.xhtml', title: 'Um', body:
        '<p class="ABERTURA">Capítulo 1</p><p class="SUB">Uma secção</p><p class="TXT">texto</p>' }]);
    const map: BookMap = { classes: { ...MAP.classes, 'p.SUB': { target: 'h3' } } };
    const once = (await convertBook(epub, map, EDITOR_CSS)).bytes;
    const doc1 = await readDoc(once, 'c1.xhtml');
    expect([doc1.querySelectorAll('h1').length, doc1.querySelectorAll('h3').length]).toEqual([1, 1]);
    const { bytes: twice, report } = await convertBook(once, { classes: {} }, EDITOR_CSS);
    expect(report.alreadyOptimized).toBe(true);
    expect(twice).toEqual(once); // tal e qual
    const { alreadyOptimized } = await analyzeBook(once, { baseStyles: {} });
    expect(alreadyOptimized).toBe(true);
    expect((await analyzeBook(epub, { baseStyles: {} })).alreadyOptimized).toBe(false);
});

test('optimizeBook: perder conteúdo é problema (bloqueia); livro limpo e já optimizado não têm problemas', async () => {
    const epub = await makeEpub([{ href: 'c1.xhtml', title: 'Um', body: '<p class="ABERTURA">Capítulo 1</p><p class="TXT">texto corrido do capítulo</p>' }]);
    const clean = await optimizeBook(epub, MAP, EDITOR_CSS);
    expect(clean.problems).toEqual([]);

    const removed = await optimizeBook(epub, { classes: { ...MAP.classes, 'p.TXT': { target: '__remove__' } } }, EDITOR_CSS);
    expect(removed.problems.map(p => p.kind)).toEqual(['text']);

    const again = await optimizeBook(clean.bytes, { classes: {} }, EDITOR_CSS);
    expect([again.report.alreadyOptimized, again.verify, again.problems, again.warnings]).toEqual([true, null, [], []]);
});

test('<br/> do paginador: analyze conta por tipo com exemplo; convert só junta quando pedido; títulos ficam', async () => {
    const body = '<p class="ABERTURA">I<br/>O TÍTULO</p>'
        + '<p class="TXT">anti-intelectual<br/>ou anti-espiritual. Para vender.<br/>É ironia, não-<br/>-instrumentalizado, direccionar/<br/>/desviar, pseudo-<br/>profundidade e fim.</p>';
    const epub = await makeEpub([{ href: 'c1.xhtml', title: 'Um', body }]);
    const { map, lineBreaks } = await analyzeBook(epub, { baseStyles: { 'p.ABERTURA': 'h1' } });
    expect(lineBreaks.map(l => [l.kind, l.count])).toEqual([
        ['meio-da-frase', 1], ['fim-da-frase', 1], ['hifen-repetido', 1], ['barra-repetida', 1], ['hifen-no-fim', 1]]);
    expect(lineBreaks.find(l => l.kind === 'hifen-repetido')!.after).toBe('…É ironia, não-instrumentalizado, direc…');

    const { bytes, problems } = await optimizeBook(epub, map, EDITOR_CSS, { joinLineBreaks: true });
    const doc = await readDoc(bytes, 'c1.xhtml');
    expect(doc.querySelector('h1')!.innerHTML).toContain('<br');
    expect(doc.querySelector('p')!.textContent).toBe(
        'anti-intelectual ou anti-espiritual. Para vender. É ironia, não-instrumentalizado, direccionar/desviar, pseudo-profundidade e fim.');
    expect(problems).toEqual([]); // hífen/barra a menos não é "texto diferente"

    const kept = await optimizeBook(epub, map, EDITOR_CSS); // sem resposta do utilizador → não mexe
    expect((await readDoc(kept.bytes, 'c1.xhtml')).querySelectorAll('p br').length).toBe(5);
});

test('estilo próprio: mesma classe, mesmas propriedades na folha de estilos, sem diferenças na verificação', async () => {
    const epub = await makeEpub([{ href: 'c1.xhtml', title: 'Um', body: '<p class="TXT">texto</p><p class="NOTAS">Contexto</p>' }]);
    const map: BookMap = { classes: { ...MAP.classes, 'p.NOTAS': { target: OWN_STYLE } } };
    const { bytes, verify, problems, warnings } = await optimizeBook(epub, map, EDITOR_CSS);
    expect((await readDoc(bytes, 'c1.xhtml')).querySelectorAll('body p')[1].getAttribute('class')).toBe('NOTAS');
    const css = await (await JSZip.loadAsync(bytes)).file('OEBPS/css/style.css')!.async('text');
    expect(css).toContain('.NOTAS { font-size: 0.75em; }');
    expect(verify!.foreignClasses).toEqual([]);
    expect([problems, warnings.filter(w => w.kind === 'classes')]).toEqual([[], []]);
});

test('altura das imagens: vh só nas imagens sozinhas; sem a opção não há style', async () => {
    const epub = await makeEpub([{ href: 'c1.xhtml', title: 'Um', body:
        '<div><img src="a.png" alt=""/></div><p class="TXT">texto <img src="b.png" alt=""/></p>' }]);
    const styles = async (bytes: Uint8Array) => Array.from((await readDoc(bytes, 'c1.xhtml')).querySelectorAll('img')).map(i => i.getAttribute('style'));
    expect(await styles((await convertBook(epub, MAP, EDITOR_CSS, { imageHeight: 60 })).bytes)).toEqual(['height: 60vh; width: auto; max-width: 100%; object-fit: contain;', null]);
    expect(await styles((await convert(epub)).bytes)).toEqual([null, null]);
});

test('nomes de imagem com caracteres estranhos: simplificados no zip, OPF e referências, sem colisões', async () => {
    const base = await makeEpub([{ href: 'c1.xhtml', title: 'Um', body:
        '<img src="image/Capa%C3%A7%20%281%29.png" alt=""/><img src="image/Capac_1.png" alt=""/>' }]);
    const zip = await JSZip.loadAsync(base);
    zip.file('OEBPS/image/Capaç (1).png', 'a');
    zip.file('OEBPS/image/Capac_1.png', 'b');
    const opf = await zip.file('OEBPS/content.opf')!.async('text');
    zip.file('OEBPS/content.opf', opf.replace('</manifest>',
        '<item id="a" href="image/Capa%C3%A7%20%281%29.png" media-type="image/png"/><item id="b" href="image/Capac_1.png" media-type="image/png"/></manifest>'));
    const { bytes, report } = await convert(await zip.generateAsync({ type: 'uint8array' }));
    const out = await JSZip.loadAsync(bytes);
    expect(report.renamedImages).toEqual([['Capaç (1).png', 'Capac_1-2.png']]);
    expect(await out.file('OEBPS/image/Capac_1-2.png')!.async('text')).toBe('a');
    expect(out.file('OEBPS/image/Capaç (1).png')).toBeNull();
    expect(await out.file('OEBPS/content.opf')!.async('text')).toContain('href="image/Capac_1-2.png"');
    expect(Array.from((await readDoc(bytes, 'c1.xhtml')).querySelectorAll('img')).map(i => i.getAttribute('src')))
        .toEqual(['image/Capac_1-2.png', 'image/Capac_1.png']);
});

test('ficheiros com "cover" no nome são convertidos; só a capa fica de fora; livro sem conteúdo falha', async () => {
    const epub = await makeEpub([{ href: 'cover.xhtml', title: 'Capa', body: '<p class="TXT">capa</p>' },
        { href: 'Recovery_ebook.xhtml', title: 'Um', body: '<p class="TXT">texto</p>' }]);
    const { bytes, report } = await convert(epub);
    expect(report.documents).toBe(1);
    expect((await readDoc(bytes, 'Recovery_ebook.xhtml')).querySelector('body p')!.getAttribute('class')).not.toBe('TXT');
    await expect(convert(await makeEpub([{ href: 'cover.xhtml', title: 'Capa', body: '<p>capa</p>' }]))).rejects.toThrow('sem conteúdo');
});

test('front matter acaba no Sumário; um Índice Remissivo no fim não tira os capítulos', async () => {
    const chapter = { href: 'b.xhtml', title: 'Capítulo 1', body: '<p class="ABERTURA">Capítulo 1</p><p class="TXT">texto</p>' };
    const index = { href: 'c.xhtml', title: 'Índice Remissivo', body: '<p class="ABERTURA">Índice Remissivo</p>' };
    for (const docs of [
        [{ href: 'a.xhtml', title: 'Sumário', body: '<p class="TXT">Sumário</p>' }, chapter, index],
        [chapter, index],
    ]) {
        const { bytes } = await convert(await makeEpub(docs));
        expect((await readDoc(bytes, 'b.xhtml')).querySelector('h1')?.textContent).toBe('Capítulo 1');
    }
});

test('encryption.xml: saem as entradas das fontes apagadas; sem entradas o ficheiro sai', async () => {
    const entry = (uri: string) => `<enc:EncryptedData xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:CipherData><enc:CipherReference URI="${uri}"/></enc:CipherData></enc:EncryptedData>`;
    const run = async (uris: string[]) => {
        const zip = await JSZip.loadAsync(await makeEpub([{ href: 'c1.xhtml', title: 'Um', body: '<p class="TXT">texto</p>' }]));
        const opf = await zip.file('OEBPS/content.opf')!.async('text');
        zip.file('OEBPS/content.opf', opf.replace('</manifest>', '<item id="f" href="font/A%20B.otf" media-type="font/otf"/></manifest>'));
        zip.file('OEBPS/font/A B.otf', 'x');
        zip.file('META-INF/encryption.xml', `<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container">${uris.map(entry).join('')}</encryption>`);
        const { bytes } = await convert(await zip.generateAsync({ type: 'uint8array' }));
        return (await JSZip.loadAsync(bytes)).file('META-INF/encryption.xml')?.async('text');
    };
    expect(await run(['OEBPS/font/A%20B.otf'])).toBeUndefined();
    const kept = await run(['OEBPS/font/A%20B.otf', 'OEBPS/outro.bin']);
    expect(kept).toContain('OEBPS/outro.bin');
    expect(kept).not.toContain('.otf');
});

const SUMMARY = '<meta property="schema:accessibilitySummary">This publication conforms to WCAG 2.0 Level AA.</meta>';
const LANG = '<dc:language>pt-PT</dc:language>';
const TOC = '<ol><li><a href="c1.xhtml">Um</a></li></ol>';
async function accessibilityRun(metadata: string, body = '<p class="TXT">texto</p>', nav = TOC) {
    const epub = await makeEpub([{ href: 'c1.xhtml', title: 'Um', body }], nav, metadata);
    const { bytes, warnings } = await optimizeBook(epub, MAP, EDITOR_CSS);
    const opf = await (await JSZip.loadAsync(bytes)).file('OEBPS/content.opf')!.async('text');
    return { opf, warning: warnings.find(w => w.kind === 'accessibility')?.message ?? '' };
}

test('dcterms:conformsTo: acrescentado quando o OPF declara WCAG e o livro passa a verificação; nunca inventado nem duplicado', async () => {
    const ok = await accessibilityRun(LANG + SUMMARY, '<p class="TXT">texto <img src="a.png" alt="Mapa"/><img src="b.png" alt="" role="presentation"/></p>');
    expect(ok.opf).toContain('<meta property="dcterms:conformsTo">EPUB Accessibility 1.1 - WCAG 2.0 Level AA</meta>');
    expect(ok.warning).toBe('');
    expect((await accessibilityRun(LANG)).opf).not.toContain('conformsTo');
    expect((await accessibilityRun(LANG + '<meta property="schema:accessibilitySummary">Sem declaração.</meta>')).opf).not.toContain('conformsTo');
    const own = await accessibilityRun(LANG + SUMMARY + '<meta property="dcterms:conformsTo">EPUB Accessibility 1.1 - WCAG 2.1 Level A</meta>');
    expect(own.opf.match(/conformsTo/g)).toHaveLength(1);
});

test('livro que passa: accessMode e accessibilityFeature dizem o que o livro tem; sem imagens nem lista de páginas não se afirmam', async () => {
    const indesign = SUMMARY + '<meta property="schema:accessMode">textual</meta><meta property="schema:accessModeSufficient">textual</meta>'
        + '<meta property="schema:accessibilityFeature">none</meta>';
    const nav = TOC + '</nav><nav epub:type="page-list"><ol><li><a href="c1.xhtml#p1">1</a></li></ol>';
    const full = await accessibilityRun(LANG + indesign, '<p class="TXT">t <img src="a.png" alt="Mapa"/></p>', nav);
    for (const [property, value] of [['accessMode', 'textual'], ['accessMode', 'visual'], ['accessModeSufficient', 'textual'],
        ...['tableOfContents', 'alternativeText', 'printPageNumbers', 'pageNavigation'].map(v => ['accessibilityFeature', v])]) {
        expect(full.opf.match(new RegExp(`schema:${property}">${value}<`, 'g'))).toHaveLength(1);
    }
    expect(full.opf).not.toContain('>none<');
    const plain = await accessibilityRun(LANG + indesign);
    for (const gone of ['>visual<', 'alternativeText', 'printPageNumbers', '>none<']) expect(plain.opf).not.toContain(gone);
});

test('acessibilidade em falta (alt, índice ou língua): a conformidade sai do OPF e os dados descritivos ficam verdadeiros', async () => {
    const claims = SUMMARY + '<meta property="dcterms:conformsTo">EPUB Accessibility 1.1 - WCAG 2.0 Level AA</meta>'
        + '<meta property="a11y:certifiedBy">X</meta><meta property="schema:accessMode">textual</meta>'
        + '<meta property="schema:accessModeSufficient">textual</meta><meta property="schema:accessibilityFeature">alternativeText</meta>';
    const { opf, warning } = await accessibilityRun(LANG + claims, '<p class="TXT">texto <img src="a.png" alt=""/></p>');
    for (const gone of ['conformsTo', 'WCAG', 'certifiedBy', 'accessModeSufficient', 'alternativeText', 'accessibilitySummary']) expect(opf).not.toContain(gone);
    expect(opf).toContain('<meta property="schema:accessMode">textual</meta>');
    expect(opf).toContain('<meta property="schema:accessMode">visual</meta>');
    expect(opf).toContain('<meta property="schema:accessibilityFeature">tableOfContents</meta>');
    expect(warning).toContain('1 imagem(ns) sem texto alternativo');
    expect((await accessibilityRun(claims)).warning).toContain('língua');
    expect((await accessibilityRun(LANG + claims, '<p class="TXT">texto</p>', '')).warning).toContain('índice');
    const kept = await accessibilityRun(LANG + '<meta property="schema:accessibilitySummary">Texto adaptável. Cumpre WCAG 2.0 AA.</meta>', '<p class="TXT">t <img src="a.png"/></p>');
    expect(kept.opf).toContain('>Texto adaptável.</meta>');
});

test('Índice: entradas recuadas viram p-indice-sub (não p-quote), sem avisos; fora do Índice continuam citação', async () => {
    const css = EDITOR_CSS + '\n.p-quote { margin-left: 4.5em !important; }\n.p-indice-sub { margin: 0 0 0 2.4em !important; text-indent: -1.2em !important; text-align: left !important; }';
    const body = '<p class="TXT">Contexto</p><p class="RECUADO">Subentrada</p>';
    const epub = await makeEpub([
        { href: 'i.xhtml', title: 'Índice', body },
        { href: 'c.xhtml', title: 'Um', body },
    ]);
    const zip = await JSZip.loadAsync(epub);
    zip.file('OEBPS/css/idGeneratedStyles.css', CSS + '\np.RECUADO { text-align: justify; font-size: 0.8em; margin-left: 1.4em; }');
    const source = await zip.generateAsync({ type: 'uint8array' });
    const map: BookMap = { classes: { ...MAP.classes, 'p.RECUADO': { target: '' } } };
    const { bytes, verify } = await optimizeBook(source, map, css);
    const classOf = async (href: string) => (await readDoc(bytes, href)).querySelectorAll('body p')[1].getAttribute('class');
    expect(await classOf('i.xhtml')).toBe('p-indice-sub');
    expect(await classOf('c.xhtml')).toBe('p-quote');
    expect(verify!.diffs.filter(d => d.optimized === 'p.p-indice-sub')).toEqual([]);
    // citação escolhida no mapa manda
    const forced = await convertBook(source, { classes: { ...map.classes, 'p.RECUADO': { target: 'p-quote' } } }, css);
    expect((await readDoc(forced.bytes, 'i.xhtml')).querySelectorAll('body p')[1].getAttribute('class')).toContain('p-quote');
});

test('separador de ornamentos centrado → p-asterisk, sem avisos; "[…]" e ornamentos não centrados ficam como estão', async () => {
    const css = EDITOR_CSS + '\n.p-asterisk { text-align: center !important; font-style: italic; margin-top: 1.5em; margin-bottom: 1.5em; }';
    const zip = await JSZip.loadAsync(await makeEpub([{ href: 'c1.xhtml', title: 'Um', body:
        '<p class="TXT">texto</p><p class="ESTRELA">✻</p><p class="ESTRELA">* * *</p><p class="ESTRELA">[…]</p><p class="TXT">✻</p>' }]));
    zip.file('OEBPS/css/idGeneratedStyles.css', CSS + '\np.ESTRELA { text-align: center; margin-top: 1.25em; margin-bottom: 1.25em; }');
    const { bytes, verify } = await optimizeBook(await zip.generateAsync({ type: 'uint8array' }), { classes: { ...MAP.classes, 'p.ESTRELA': { target: '' } } }, css);
    const classes = Array.from((await readDoc(bytes, 'c1.xhtml')).querySelectorAll('body p')).map(p => p.getAttribute('class') ?? '');
    expect(classes.slice(1, 3)).toEqual(['p-asterisk', 'p-asterisk']);
    expect(classes[3]).toContain('p-center');
    expect(classes[4]).not.toContain('p-asterisk');
    expect(verify!.diffs.filter(d => d.optimized === 'p.p-asterisk')).toEqual([]);
});

test('título e autor: substituídos no OPF e no ncx, com escape; autor em falta é acrescentado; sem opção nada muda', async () => {
    const base = await makeEpub([{ href: 'c1.xhtml', title: 'Um', body: '<p class="TXT">texto</p>' }], '', '<dc:title>LIVRO_ebook</dc:title>');
    const zip = await JSZip.loadAsync(base);
    zip.file('OEBPS/toc.ncx', '<ncx><docTitle><text>LIVRO_ebook</text></docTitle><navMap/></ncx>');
    const manifest = await zip.file('OEBPS/content.opf')!.async('text');
    zip.file('OEBPS/content.opf', manifest.replace('</manifest>', '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/></manifest>'));
    const source = await zip.generateAsync({ type: 'uint8array' });
    const read = async (bytes: Uint8Array, f: string) => (await JSZip.loadAsync(bytes)).file(`OEBPS/${f}`)!.async('text');
    const { bytes } = await convertBook(source, MAP, EDITOR_CSS, { title: 'Progresso & <Fim> $1', author: 'Samuel McDonald' });
    const opf = await read(bytes, 'content.opf');
    expect(opf).toContain('<dc:title>Progresso &amp; &lt;Fim&gt; $1</dc:title>');
    expect(opf).toContain('<dc:creator>Samuel McDonald</dc:creator>');
    expect(await read(bytes, 'toc.ncx')).toContain('<docTitle><text>Progresso &amp; &lt;Fim&gt; $1</text></docTitle>');
    expect((await analyzeBook(bytes, { baseStyles: {} })).metadata.author).toBe('Samuel McDonald');
    expect((await analyzeBook(source, { baseStyles: {} })).metadata).toEqual({ title: 'LIVRO_ebook', author: '', publisher: '', isbn: '', language: '', isbnInText: '', isbnPrintInText: '', fichaTecnica: '' });
    const withLang = await convertBook(source, MAP, EDITOR_CSS, { language: 'pt-PT' });
    expect(await read(withLang.bytes, 'content.opf')).toContain('<dc:language>pt-PT</dc:language>');
    expect((await analyzeBook(withLang.bytes, { baseStyles: {} })).metadata.language).toBe('pt-PT');
    expect(await read((await convert(source)).bytes, 'content.opf')).toContain('<dc:title>LIVRO_ebook</dc:title>');
});

test('ISBN da ficha sem "e-" fica à parte do e-ISBN (costuma ser o da edição impressa)', async () => {
    const print = await makeEpub([{ href: 'c1.xhtml', title: 'Um', body: '<p class="TXT">ISBN: 978-972-44-2997-7</p>' }]);
    expect((await analyzeBook(print, { baseStyles: {} })).metadata).toMatchObject({ isbnInText: '', isbnPrintInText: '9789724429977' });
    const both = await makeEpub([{ href: 'c1.xhtml', title: 'Um', body: '<p class="TXT">e-ISBN: 978-972-44-2975-5</p>' }]);
    expect((await analyzeBook(both, { baseStyles: {} })).metadata).toMatchObject({ isbnInText: '9789724429755', isbnPrintInText: '' });
});

test('ficha técnica: o texto vai nos metadados do analyze (uma linha por parágrafo) para o assistente propor os campos em falta', async () => {
    const source = await makeEpub([{ href: 'c1.xhtml', title: 'Um', body: '<p class="TXT">Um capítulo.</p>' }, { href: 'ficha.xhtml', title: 'Ficha', body: '<p>Título original: X</p><p>Copyright © 2024 by Ana Autora</p><p>ISBN: 978-972-44-2997-7</p><p>EDIÇÕES 70</p>' }]);
    expect((await analyzeBook(source, { baseStyles: {} })).metadata.fichaTecnica).toBe('Título original: X\nCopyright © 2024 by Ana Autora\nISBN: 978-972-44-2997-7\nEDIÇÕES 70');
});

test('ISBN e editora: acrescentados ao OPF e lidos pela importação; pageBreakSource sem espaço; e-ISBN da ficha sugerido', async () => {
    const source = await makeEpub([{ href: 'c1.xhtml', title: 'Um', body: '<p class="TXT">e-ISBN: 978-972-44-2975-5</p>' }], '',
        '<dc:identifier id="bookid">urn:uuid:29d919dd-24f5-4384-be78-b447c9dc299b</dc:identifier><meta property="pageBreakSource">urn:isbn: 9789724429748</meta>');
    expect((await analyzeBook(source, { baseStyles: {} })).metadata).toMatchObject({ isbn: '', isbnInText: '9789724429755' });
    const { bytes } = await convertBook(source, MAP, EDITOR_CSS, { publisher: 'Edições 70', isbn: '9789724429755' });
    const opf = await (await JSZip.loadAsync(bytes)).file('OEBPS/content.opf')!.async('text');
    expect(opf).toContain('<dc:identifier id="isbn-id">9789724429755</dc:identifier>');
    expect(opf).toContain('urn:uuid:29d919dd-24f5-4384-be78-b447c9dc299b');
    expect(opf).toContain('<meta property="pageBreakSource">urn:isbn:9789724429748</meta>');
    expect(parseOpfMetadata(opf, 'x')).toMatchObject({ ebook_isbn: '9789724429755', physical_isbn: '9789724429748', publisher: 'Edições 70' });
    // um ISBN já presente é substituído, não duplicado
    const again = await convertBook(await makeEpub([{ href: 'c1.xhtml', title: 'Um', body: '<p class="TXT">t</p>' }], '',
        '<dc:identifier id="bookid">9780000000002</dc:identifier>'), MAP, EDITOR_CSS, { isbn: '9789724429755' });
    const other = await (await JSZip.loadAsync(again.bytes)).file('OEBPS/content.opf')!.async('text');
    expect(other.match(/<dc:identifier/g)).toHaveLength(1);
    expect(other).toContain('<dc:identifier id="bookid">9789724429755</dc:identifier>');
});

test('nav: <li> vazio (landmarks do InDesign) sai; os outros ficam', async () => {
    const epub = await makeEpub([{ href: 'c1.xhtml', title: 'Um', body: '<p class="TXT">texto</p>' }], TOC + '</nav><nav epub:type="landmarks"><ol><li><a href="c1.xhtml">Um</a></li><li>\n</li></ol>');
    const nav = await (await JSZip.loadAsync(await convert(epub).then(r => r.bytes))).file('OEBPS/toc.xhtml')!.async('text');
    expect(nav).not.toMatch(/<li>\s*<\/li>/);
    expect(nav.match(/<li>/g)).toHaveLength(2);
});

test('destinos de ligação: o id de um título fundido ou de um parágrafo vazio passa para o que fica', async () => {
    const epub = await makeEpub([{ href: 'c1.xhtml', title: 'Um', body:
        '<p class="ABERTURA" id="a1">Parte I</p><p class="ABERTURA" id="a2">Céu</p>' +
        '<p class="TXT" id="v1">&#160;</p><p class="TXT">texto</p><p class="TXT" id="v2"> </p><p class="TXT" id="t">fim <a href="#v2">ver</a></p>' +
        '<p class="TXT" id="solto"> </p><p class="TXT">mais</p>' }],
        '<ol><li><a href="c1.xhtml#a2">Céu</a></li><li><a href="c1.xhtml#a1">I</a></li><li><a href="c1.xhtml#v1">x</a></li><li><a href="c1.xhtml#t">t</a></li></ol>');
    const { bytes, warnings } = await optimizeBook(epub, MAP, EDITOR_CSS);
    const doc = await readDoc(bytes, 'c1.xhtml');
    const at = (id: string) => doc.querySelector(`#${id}`)?.closest('p, h1')?.textContent?.trim();
    expect([at('a1'), at('a2'), at('v1'), at('v2'), at('t')]).toEqual(['Parte ICéu', 'Parte ICéu', 'texto', 'fim ver', 'fim ver']);
    expect(doc.querySelector('#solto')).toBeNull(); // sem ligações não se guarda
    expect(warnings.map(w => w.kind)).not.toContain('links');
});

test('<a class> com itálico ou negrito no CSS: o realce fica dentro da ligação', async () => {
    const zip = await JSZip.loadAsync(await makeEpub([{ href: 'c1.xhtml', title: 'Um', body: '<p class="TXT">ver <a class="Obra" href="https://a.pt">Os Maias</a> e <a class="Normal" href="https://b.pt">b</a></p>' }]));
    zip.file('OEBPS/css/idGeneratedStyles.css', `${CSS} a.Obra { font-style: italic; font-weight: bold; } a.Normal { color: #000; }`);
    const doc = await readDoc((await convert(await zip.generateAsync({ type: 'uint8array' }))).bytes, 'c1.xhtml');
    expect(doc.querySelector('a[href="https://a.pt"] > b > i')?.textContent).toBe('Os Maias');
    expect(doc.querySelector('a[href="https://b.pt"]')?.children).toHaveLength(0);
});

test('ligação cujo destino foi retirado: avisa, com o destino; as que já vinham partidas não contam', async () => {
    const map: BookMap = { classes: { ...MAP.classes, 'p.FORA': { target: '__remove__' } } };
    const epub = await makeEpub([{ href: 'c1.xhtml', title: 'Um', body: '<p class="FORA" id="x">fora</p><p class="TXT"><a href="#x">ver</a> <a href="#nunca">n</a> <a href="#100%">m</a></p>' }], '<ol><li><a href="c1.xhtml#x">X</a></li></ol>');
    const { warnings } = await optimizeBook(epub, map, EDITOR_CSS);
    expect(warnings.find(w => w.kind === 'links')?.message).toBe('2 ligação(ões) ficaram sem destino: #x, c1.xhtml#x');
});

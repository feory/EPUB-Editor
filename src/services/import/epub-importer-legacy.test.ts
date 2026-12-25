import { test, expect } from 'bun:test';
import '../indesign/happy-dom'; // extractEpub usa o DOMParser global (browser)
import JSZip from 'jszip';
import { extractEpub, scanEpubClasses } from './epub-importer';
import { classifyChapterPart, insertChapterMarkers, splitChapters } from '../../utils/chapters';

async function legacyEpub(...pages: string[]) {
    const zip = new JSZip();
    zip.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>');
    zip.file('OEBPS/content.opf', `<package xmlns="http://www.idpf.org/2007/opf"><metadata/><manifest>${pages.map((_, i) => `<item id="s${i}" href="Text/S${i}.html" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${pages.map((_, i) => `<itemref idref="s${i}"/>`).join('')}</spine></package>`);
    pages.forEach((body, i) => zip.file(`OEBPS/Text/S${i}.html`, `<html><head><title>T</title></head><body>${body}</body></html>`));
    return new File([await zip.generateAsync({ type: 'arraybuffer' })], 'livro.epub');
}

test('EPUB antigo: número + título em <h2> seguidos ficam um só; dois títulos ou dois números não', async () => {
    const { html } = await extractEpub(await legacyEpub(
        '<h2>1.</h2> <h2><strong>As ondas</strong></h2><p>a</p>', '<h2>Parte I</h2><h2>Capítulo 1</h2><h2>Início</h2>', '<h2>Introdução</h2><h2>Âmbito</h2>'));
    expect(html).toMatch(/<h2>1\.<br><strong>As ondas<\/strong><\/h2>/);
    expect(html).toMatch(/Parte I<\/h2>/);
    expect(html).toContain('<h2>Capítulo 1<br>Início</h2>');
    expect(html).toContain('<h2>Âmbito</h2>');
});

test('EPUB antigo: links do Índice (ficheiro inteiro e #id repetido entre ficheiros) apontam para o sítio certo; notas intactas', async () => {
    const { html } = await extractEpub(await legacyEpub(
        '<p><a href="S1.html">Um</a></p><p><a href="S2.html#a1">Dois, a1</a></p><p><a href="https://x.pt/">ext</a></p>',
        '<p></p><h2>Um</h2><p><a id="a1"></a>errado</p><p>x<a id="note1" href="#footnote1"><sup>*</sup></a></p><p class="footnote"><a id="footnote1" href="#note1"><sup>*</sup></a> Nota</p>',
        '<h2>Dois</h2><p><a id="a1"></a>certo</p>'));
    const target = (text: string) => html.match(new RegExp(`data-target="([^"]+)">${text}<`))![1];
    expect(html).toMatch(new RegExp(`Um</h2><p class="chapter-anchor" id="${target('Um')}"></p>`));
    expect(html).toMatch(new RegExp(`<p class="chapter-anchor" id="${target('Dois, a1')}"></p><p><a></a>certo`));
    expect(html).not.toContain('lnk-');
    expect(html.match(/idx-link/g)).toHaveLength(2);
    expect(html).toContain('<a href="https://x.pt/">ext</a>');
    expect(html).toContain('<sup><a href="#footnote-1" class="footnote-ref">1</a></sup>');
    expect(html).toContain('<p class="footnote" id="footnote-1"><sup>1</sup> Nota</p>');
});

const BOXES = '<p class="boxtop noindent">A</p><p class="box"></p><p class="box">B</p><p class="boxbottom">C</p><p class="boxtop boxbottom">D</p><p>fora</p><p class="graybox">E</p>';

test('EPUB antigo: parágrafos boxtop/box/boxbottom seguidos → uma div.box; graybox → caixa de destaque', async () => {
    const file = await legacyEpub(BOXES);
    const { classes } = await scanEpubClasses(file);
    const suggested = Object.fromEntries(classes.map(c => [c.name, c.suggested]));
    expect(suggested).toMatchObject({ boxtop: 'box', graybox: 'box box--destaque' });
    for (const mapping of [undefined, suggested]) { // importação direta e modal com as sugestões aceites
        const { html } = await extractEpub(file, mapping);
        expect(html).toContain('<div class="box"><p class="p-non-indent">A</p><p>B</p><p>C</p></div><div class="box"><p>D</p></div><p>fora</p><div class="box box--destaque"><p>E</p></div>');
    }
});

test('EPUB antigo: "Remover" no mapeamento continua a tirar a caixa', async () => {
    const { html } = await extractEpub(await legacyEpub(BOXES), { box: '__drop__', boxtop: '__drop__', boxbottom: '__drop__', graybox: '__drop__' });
    expect(html).not.toContain('box');
});

test('EPUB antigo: h2→h1 e h3→h2 no mapeamento sobe um nível, mantém o alinhamento e não funde títulos distintos', async () => {
    const { html } = await extractEpub(await legacyEpub(
        '<h1>Livro</h1><p>x</p>', '<h2 style="text-align: center;">1.</h2><h2>Um</h2><h3>A</h3>', '<h2>Introdução</h2><h2>Âmbito</h2>'), { h1: 'h1', h2: 'h1', h3: 'h2' });
    expect(html).toContain('<h1 style="text-align: center;">1.<br>Um</h1><h2>A</h2>');
    expect(html).toContain('<h1>Introdução</h1><h1>Âmbito</h1>');
});

test('EPUB antigo: <a id="…"/> auto-fechado não se estende à nota seguinte (a entrada do Índice e a chamada ficam)', async () => {
    const { html } = await extractEpub(await legacyEpub(
        '<p><a href="S1.html#c1">Morte e luto</a></p>',
        '<h2/><p><em><a id="c1"/>Morte e luto</em></p><p>x<a id="note1" href="#footnote1"><sup>*</sup></a></p><p class="footnote"><a id="footnote1" href="#note1"><sup>*</sup></a> Nota</p>'));
    expect(html).toMatch(/<span class="idx-link" data-target="[^"]+">Morte e luto<\/span>/);
    expect(html).toContain('<p>x<sup><a href="#footnote-1" class="footnote-ref">1</a></sup></p>');
    expect(html).toContain('<h2></h2>');
});

test('EPUB antigo: legenda com classe footnote não tira a entrada do Índice de Figuras; chamada com o nome do ficheiro liga-se à nota', async () => {
    const { html } = await extractEpub(await legacyEpub(
        '<p><a href="S1.html#figura1">Figura 1</a></p>',
        '<p>x<a id="note1" href="S1.html#footnote1"><sup>*</sup></a></p><p class="footnote"><a id="figura1"/>Figura 1</p><p class="footnote"><a id="footnote1" href="S1.html#note1"><sup>*</sup></a> Nota</p>'));
    expect(html).toMatch(/<span class="idx-link" data-target="[^"]+">Figura 1<\/span>/);
    expect(html).toContain('<p>x<sup><a href="#footnote-2" class="footnote-ref">2</a></sup></p>');
});

test('EPUB antigo: o parágrafo só com "-" antes das notas sai; noutro sítio fica', async () => {
    const { html } = await extractEpub(await legacyEpub(
        '<p>a</p><p>-</p><p>b<a id="note1" href="#footnote1"><sup>*</sup></a></p><p>-</p><p class="p1"/><p class="footnote"><a id="footnote1" href="#note1"><sup>*</sup></a> - Nota</p>'));
    expect(html.match(/<p>-<\/p>/g)).toHaveLength(1);
    expect(html).toMatch(/<\/sup><\/p>\s*<p class="footnote" id="footnote-1"><sup>1<\/sup> - Nota<\/p>/);
});

test('EPUB antigo: classes com CSS igual ficam no mesmo grupo; títulos e classes com função conhecida, à parte', async () => {
    const zip = await JSZip.loadAsync(await (await legacyEpub('<h2>T</h2><p class="p5 noindent">a</p><p class="p7">b</p><p class="box">c</p><p class="n">d</p>')).arrayBuffer());
    zip.file('OEBPS/s.css', 'p.p5 {font-size:.8em} p.p7 {font-size:0.8em;} p.noindent {text-indent:0} p.box {border:1px solid}');
    const file = new File([await zip.generateAsync({ type: 'arraybuffer' })], 'livro.epub');
    const by = Object.fromEntries((await scanEpubClasses(file)).classes.map(c => [c.name, c]));
    expect(by.p5.group).toBe(by.p7.group!);
    expect([by.p5.suggested, by.p7.suggested]).toEqual(['p-small', 'p-small']);
    expect([by.h2.group, by.noindent.group, by.box.group]).toEqual([undefined, undefined, undefined]);
    expect([by.n.group, by.n.suggested]).toEqual(['', '__drop__']);
    // sem passar pela janela, o resultado é o das sugestões
    expect((await extractEpub(file)).html).toContain('<p class="p-small p-non-indent">a</p><p class="p-small">b</p>');
});

test('EPUB antigo: div.naoQuebra → União; o título de capítulo sai para a frente dela, o h3 fica', async () => {
    const zip = await JSZip.loadAsync(await (await legacyEpub(
        '<div class="naoQuebra"><p></p><h2>Cap</h2><p>a</p><p>b</p></div><div class="naoQuebra"><h3>Sub</h3><p>c</p></div><div class="naoQuebra"><h2>Só</h2></div><p>d</p>')).arrayBuffer());
    zip.file('OEBPS/s.css', 'div.naoQuebra{page-break-inside: avoid;}');
    const file = new File([await zip.generateAsync({ type: 'arraybuffer' })], 'livro.epub');
    expect((await scanEpubClasses(file)).classes.find(c => c.name === 'naoQuebra')!.suggested).toBe('noBreak');
    expect((await extractEpub(file)).html).toBe('<h2>Cap</h2><div class="noBreak"><p>a</p><p>b</p></div><div class="noBreak"><h3>Sub</h3><p>c</p></div><h2>Só</h2><p>d</p>');
    expect((await extractEpub(file, { naoQuebra: '__drop__' })).html).not.toContain('noBreak');
});

test('EPUB antigo: número + título em <h1> seguidos ficam na página, com o alinhamento e a imagem, e num só capítulo', async () => {
    const file = await legacyEpub('<h1 style="text-align: center;">CAPÍTULO I</h1><h1><img src="x.png" alt="Lua"/>A Lua</h1><p>texto</p>');
    for (const mapping of [undefined, { h1: 'h1' }, { h1: 'h2' }]) {
        const html = insertChapterMarkers((await extractEpub(file, mapping)).html);
        const tag = mapping?.h1 ?? 'h1';
        expect(html).toMatch(new RegExp(`<${tag} style="text-align: center;?">CAPÍTULO I<br ?/?><img[^>]*>A Lua</${tag}>`));
        expect(html.match(/chapter-break[^>]*data-title="[^"]*"/g)).toEqual([`chapter-break-${tag}" data-title="CAPÍTULO I A Lua"`]);
    }
});

/** EPUB antigo com toc.ncx; cada entrada é [nível, nome, página]. */
async function withToc(pages: string[], entries: [number, string, number][]) {
    const zip = await JSZip.loadAsync(await (await legacyEpub(...pages)).arrayBuffer());
    const opf = await zip.file('OEBPS/content.opf')!.async('text');
    zip.file('OEBPS/content.opf', opf.replace('<manifest>', '<manifest><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>'));
    let depth = 0, map = '';
    for (const [level, name, page] of entries) {
        map += '</navPoint>'.repeat(depth - level + 1) + `<navPoint><navLabel><text>${name}</text></navLabel><content src="Text/S${page}.html"/>`;
        depth = level;
    }
    zip.file('OEBPS/toc.ncx', `<?xml version="1.0" encoding="utf-8"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><docTitle><text>Livro</text></docTitle><navMap>${map}${'</navPoint>'.repeat(depth)}</navMap></ncx>`);
    return new File([await zip.generateAsync({ type: 'arraybuffer' })], 'livro.epub');
}
const chapters = (html: string) => splitChapters(insertChapterMarkers(html)).map((part, i) => { const { title, level } = classifyChapterPart(part, i); return `${level} ${title}`; });
const TOC_PAGES = ['<p>capa</p>', '<p>rosto</p>', '<h1>PARTE I</h1>', '<h1>CAPÍTULO I</h1><h1>A Lua</h1><p>a</p><h2>Sub</h2><p>b</p>', '<h2>Solta</h2><p>c</p>', '<p>sem título na página</p>'];

test('EPUB antigo: a Estrutura vem do TOC (nome e nível); os títulos da página ficam como estão', async () => {
    const { html } = await extractEpub(await withToc(TOC_PAGES,
        [[1, 'Cover', 0], [1, 'Frontispício', 1], [1, 'Parte I &amp; "única"', 2], [2, 'CAPÍTULO I - A Lua', 3], [1, 'Fim', 5]]));
    expect(chapters(html)).toEqual(['h1 Sem Título 1', 'h1 Frontispício', 'h1 Parte I & "única"', 'h2 CAPÍTULO I - A Lua', 'h1 Fim']);
    expect(html).toContain('<h1>CAPÍTULO I<br>A Lua</h1><p>a</p><h2>Sub</h2>');
    expect(html).toContain('<h2>Solta</h2><p>c</p>'); // fora do TOC: fica no capítulo anterior
});

test('EPUB antigo: sem TOC, ou com 1 ou 2 entradas, a Estrutura continua a vir dos títulos da página', async () => {
    const byHeadings = ['h1 Sem Título 1', 'h1 PARTE I', 'h1 CAPÍTULO I A Lua', 'h2 Sub', 'h2 Solta'];
    expect(chapters((await extractEpub(await legacyEpub(...TOC_PAGES))).html)).toEqual(byHeadings);
    expect(chapters((await extractEpub(await withToc(TOC_PAGES, [[1, 'Cover', 0], [1, 'Início', 1]]))).html)).toEqual(byHeadings);
});

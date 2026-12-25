import { test, expect } from 'bun:test';
import JSZip from 'jszip';
import { Window } from 'happy-dom';
import '../indesign/happy-dom'; // DOMParser do bun (adaptador)
import { linkFootnotes } from './notes';

const win = new Window() as unknown as Record<string, unknown>;
Object.assign(globalThis, { document: win.document, NodeFilter: win.NodeFilter, window: win });

const refs = (html: string) => (html.match(/epub:type="noteref"/g) || []).length;
const defs = (html: string) => (html.match(/epub:type="footnote"/g) || []).length;

test('linkFootnotes: ref → noteref, definição → aside com backlink; nº de refs == nº de definições', () => {
    const out = linkFootnotes('<p>A<sup>1</sup> B<sup>2</sup></p><p id="footnote-1" class="footnote"><sup>1</sup> Um</p><p id="footnote-2" class="footnote"><sup>2</sup> Dois</p>');
    expect(refs(out)).toBe(2);
    expect(defs(out)).toBe(2);
    expect(out).toContain('role="doc-backlink"');
});

test('linkFootnotes: aceita id antes ou depois da classe (importadores não normalizam como o TinyMCE)', () => {
    const out = linkFootnotes('<p>A<sup>1</sup></p><p class="footnote" id="footnote-1"><sup>1</sup> Um</p>');
    expect(refs(out)).toBe(1);
    expect(defs(out)).toBe(1);
});

test('ida e volta: EPUB com notas semânticas → modelo da app → export → as mesmas notas', async () => {
    const { extractEpub } = await import('../import/epub-importer');
    const z = new JSZip();
    z.file('mimetype', 'application/epub+zip');
    z.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>');
    z.file('OEBPS/content.opf', '<package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>T</dc:title></metadata><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>');
    z.file('OEBPS/c.xhtml', '<html xmlns:epub="http://www.idpf.org/2007/ops"><head><title>C</title></head><body><h1>Cap</h1><p>Texto<sup id="r1"><a epub:type="noteref" role="doc-noteref" href="#n1">1</a></sup></p>'
        + '<aside id="n1" epub:type="footnote" role="doc-footnote" class="footnote"><p><sup><a href="#r1" role="doc-backlink">1</a></sup> Nota um</p></aside></body></html>');
    const { html } = await extractEpub(new File([await z.generateAsync({ type: 'arraybuffer' })], 'a.epub'));
    expect(html).toContain('<sup>1</sup>'); // modelo da app: ref simples
    const out = linkFootnotes(html);
    expect(refs(out)).toBe(1);
    expect(defs(out)).toBe(1);
    expect(out).toContain('Nota um');
});

test('import: duas chamadas de nota seguidas no mesmo <sup> ficam as duas (uma por nota)', async () => {
    const { extractEpub } = await import('../import/epub-importer');
    const z = new JSZip();
    z.file('mimetype', 'application/epub+zip');
    z.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>');
    z.file('OEBPS/content.opf', '<package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>T</dc:title></metadata><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>');
    z.file('OEBPS/c.xhtml', '<html xmlns:epub="http://www.idpf.org/2007/ops"><head><title>C</title></head><body><h1>Cap</h1>'
        + '<p>Texto<sup><a epub:type="noteref" role="doc-noteref" href="#n1">1</a> <a epub:type="noteref" role="doc-noteref" href="#n2">2</a></sup></p>'
        + '<aside id="n1" epub:type="footnote" role="doc-footnote" class="footnote"><p><sup><a role="doc-backlink" href="#r">1</a></sup> Um</p></aside>'
        + '<aside id="n2" epub:type="footnote" role="doc-footnote" class="footnote"><p><sup><a role="doc-backlink" href="#r">2</a></sup> Dois</p></aside></body></html>');
    const { html } = await extractEpub(new File([await z.generateAsync({ type: 'arraybuffer' })], 'a.epub'));
    expect(html).toContain('<sup>1</sup> <sup>2</sup>');
    expect(refs(linkFootnotes(html))).toBe(2);
});

test('linkFootnotes: um expoente (10<sup>12</sup>) antes da referência não lhe rouba a nota', () => {
  const html = '<p>18 x 10<sup>12</sup> watts e um facto.<sup>12</sup></p><p class="footnote" id="footnote-12">(<sup>12</sup>) A nota.</p>';
  const out = linkFootnotes(html);
  expect(out).toContain('10<sup>12</sup> watts');                                      // o expoente fica como está
  expect(out).toMatch(/facto\.<sup id="fnref-1"><a epub:type="noteref" role="doc-noteref" href="#fn-1">12<\/a><\/sup>/);
});

test('linkFootnotes: a chamada logo a seguir a uma nota curta também fica ligada', () => {
    const out = linkFootnotes('<p>A<sup>1</sup></p><p class="footnote"><sup>1</sup> Ibid.</p><p>B<sup>2</sup></p><p class="footnote"><sup>2</sup> Idem.</p>');
    expect(refs(out)).toBe(2);
    expect(out.match(/doc-backlink/g)).toHaveLength(2);
});

test('linkFootnotes: um nº elevado dentro de uma nota comprida não rouba a ligação à chamada do texto', () => {
    const out = linkFootnotes(`<p class="footnote"><sup>1</sup> ${'texto '.repeat(60)}ver<sup>2</sup></p><p>A<sup>1</sup> B<sup>2</sup></p><p class="footnote"><sup>2</sup> Dois</p>`);
    expect(out).toContain('ver<sup>2</sup>');
    expect(out).toMatch(/B<sup id="[^"]+"><a epub:type="noteref"/);
});

test('linkFootnotes: "$" no texto da nota sai como foi escrito', () => {
    expect(linkFootnotes("<p>A<sup>1</sup></p><p class=\"footnote\"><sup>1</sup> $$ e $& e $' fim</p>")).toContain("$$ e $& e $' fim</p></aside>");
});

test('linkFootnotes: 6000 notas ligam-se numa só passagem (uma por nota bloqueava a página)', () => {
    const n = 6000, filler = 'texto corrido de um parágrafo '.repeat(10);
    const html = Array.from({ length: n }, (_, i) => `<p>${filler}<sup>${i + 1}</sup></p>`).join('') + Array.from({ length: n }, (_, i) => `<p class="footnote"><sup>${i + 1}</sup> Nota ${i + 1}</p>`).join('');
    const start = performance.now();
    const out = linkFootnotes(html);
    expect(performance.now() - start).toBeLessThan(500); // antes: vários segundos
    expect(refs(out)).toBe(n);
    expect(out).toContain('href="#fn-6000">6000</a>');
    expect(out).toContain('<a href="#fnref-6000" role="doc-backlink">6000</a></sup> Nota 6000</p></aside>');
});

test('linkFootnotes: números repetidos ligam-se por ordem; a nota sem chamada fica sem retorno', () => {
    const out = linkFootnotes('<p>A<sup>1</sup> B<sup>*</sup></p><p class="footnote"><sup>1</sup> x</p><p>C<sup>1</sup></p><p class="footnote"><sup>1</sup> x</p><p class="footnote"><sup>1</sup> x</p><p class="footnote"><sup>*</sup> y</p>');
    expect([...out.matchAll(/href="#(fn[\w-]*)"/g)].map(m => m[1])).toEqual(['fn-1', 'fn-4', 'fnref-1', 'fn-2', 'fnref-2', 'fnref-4']);
    expect(out).toContain('id="fn-3" epub:type="footnote" role="doc-footnote" class="footnote"><p><sup>1</sup> x</p>');
});

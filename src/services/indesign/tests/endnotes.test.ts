// Notas no fim do livro → fim de cada capítulo. Correr: bun test src/services/indesign
import { test, expect } from 'bun:test';
import '../happy-dom';
import JSZip from 'jszip';
import { parseXml } from '../book';
import { moveEndnotes } from '../endnotes';
import { analyzeBook, optimizeBook } from '../commands';

const sup = (n: number | string) => `<span class="Subida">${n}</span>`;
const note = (n: number, text: string) => `<p class="TXT">${sup(n)}\t${text}</p>`;
const head = (t: string) => `<p class="sub">${t}</p>`;

const CHAPTERS = {
    'c1.xhtml': `<p class="TXT">um${sup(1)} dois${sup(2)} e 10${sup(2)} watts</p>`,
    'c2.xhtml': `<p class="TXT">três${sup(1)} quatro${sup(2)}</p>`,
    'ind.xhtml': '<p class="TXT"><a href="c1.xhtml">Um</a></p><p class="TXT"><a href="notas.xhtml#n">NOTAS</a></p>',
};
const NOTES = head('<a id="n"></a>NOTAS') + head('Um') + note(1, 'primeira <a href="notas.xhtml">www.exemplo.pt/a</a>')
    + '<div id="page9" role="doc-pagebreak" aria-label="9"></div>' + note(2, 'segunda') + '<p class="TXT">1)\tsubitem</p>'
    + head('Dois') + note(1, 'terceira') + note(2, 'quarta');

async function makeEpub(docs: Record<string, string>): Promise<Uint8Array> {
    const zip = new JSZip();
    zip.file('mimetype', 'application/epub+zip');
    zip.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>');
    zip.file('OEBPS/s.css', 'span.Subida { vertical-align: super; }');
    const xhtml = (body: string) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>t</title><link href="s.css" rel="stylesheet" type="text/css"/></head><body>${body}</body></html>`;
    for (const [href, body] of Object.entries(docs)) zip.file(`OEBPS/${href}`, xhtml(body));
    zip.file('OEBPS/toc.xhtml', xhtml('<nav epub:type="toc"><ol><li><a href="c1.xhtml">Um</a></li><li><a href="notas.xhtml">NOTAS</a></li></ol></nav><nav epub:type="page-list"><ol><li><a href="notas.xhtml#page9">9</a></li></ol></nav>'));
    zip.file('OEBPS/toc.ncx', '<ncx><navMap><navPoint id="a"><content src="c1.xhtml"/></navPoint><navPoint id="b"><content src="notas.xhtml"/></navPoint></navMap></ncx>');
    const ids = Object.keys(docs);
    zip.file('OEBPS/content.opf', `<package xmlns="http://www.idpf.org/2007/opf"><manifest>
${ids.map((h, i) => `<item id="d${i}" href="${h}" media-type="application/xhtml+xml"/>`).join('\n')}
<item id="toc" href="toc.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
<item id="css" href="s.css" media-type="text/css"/>
</manifest><spine>${ids.map((_, i) => `<itemref idref="d${i}"/>`).join('')}</spine></package>`);
    return zip.generateAsync({ type: 'uint8array' });
}
const book = (notes = NOTES, chapters: Record<string, string> = CHAPTERS) => makeEpub({ ...chapters, 'notas.xhtml': notes });
const open = async (bytes: Uint8Array) => {
    const zip = await JSZip.loadAsync(bytes);
    return { zip, doc: async (h: string) => parseXml(await zip.file(`OEBPS/${h}`)!.async('text')) };
};

test('cada grupo vai para o fim do seu capítulo, ligado nos dois sentidos; o expoente fica', async () => {
    const r = await moveEndnotes(await book());
    expect(r.endnotes).toEqual({ ok: true, notes: 4, unlinked: [] });
    const { zip, doc } = await open(r.bytes);
    const c1 = await doc('c1.xhtml');
    const refs = Array.from(c1.querySelectorAll('a._idFootnoteLink'));
    const items = Array.from(c1.querySelectorAll('section._idFootnotes li._idFootnote'));
    expect(refs.map(a => a.textContent)).toEqual(['1', '2']);
    expect(items.length).toBe(2);
    refs.forEach((a, i) => {
        expect(a.getAttribute('href')).toBe(`#${items[i].getAttribute('id')}`);
        expect(items[i].querySelector('a._idFootnoteAnchor')?.getAttribute('href')).toBe(`#${a.getAttribute('id')}`);
    });
    expect(Array.from(items[1].querySelectorAll('p')).map(p => p.textContent)).toEqual(['2 segunda', '1)\tsubitem']);
    expect(items[0].querySelector('a[href="https://www.exemplo.pt/a"]')).not.toBeNull();
    expect((await doc('c2.xhtml')).querySelector('li')?.textContent).toBe('1 terceira');
    // o ficheiro das notas e todas as ligações para ele desaparecem
    expect(zip.file('OEBPS/notas.xhtml')).toBeNull();
    for (const f of Object.values(zip.files).filter(f => /\.(xhtml|opf|ncx)$/.test(f.name))) {
        expect(await f.async('text')).not.toContain('notas.xhtml');
    }
    expect((await doc('ind.xhtml')).querySelectorAll('p').length).toBe(1);
    expect(Object.keys((await JSZip.loadAsync(r.bytes)).files)[0]).toBe('mimetype');
});

test('nota sem chamada no texto fica na lista e é reportada', async () => {
    const r = await moveEndnotes(await book(NOTES, { ...CHAPTERS, 'c1.xhtml': `<p class="TXT">um${sup(1)}</p>` }));
    expect(r.endnotes).toEqual({ ok: true, notes: 4, unlinked: ['c1.xhtml, nota 2'] });
});

test('dropUnlinked apaga a nota sem chamada e mantém a numeração das outras', async () => {
    const r = await moveEndnotes(await book(NOTES, { ...CHAPTERS, 'c1.xhtml': `<p class="TXT">um${sup(1)}</p>` }), { dropUnlinked: true });
    expect(r.endnotes).toEqual({ ok: true, notes: 4, unlinked: [], dropped: ['c1.xhtml, nota 2'] });
});

test('recusa (sem alterar nada) quando perderia ou trocaria conteúdo', async () => {
    const cases = [
        await book(NOTES + head('Bibliografia')),                                       // sobra texto
        await book(NOTES + '<img src="x.png" alt=""/>'),                                // conteúdo que não é nota
        await book(NOTES, { 'c1.xhtml': CHAPTERS['c1.xhtml'] }),                        // 2 grupos, 1 capítulo
        await book(head('Um') + note(1, 'a') + note(3, 'c') + note(4, 'd')),            // numeração com salto
    ];
    for (const [i, bytes] of cases.entries()) {
        const r = await moveEndnotes(bytes);
        expect([i, r.endnotes?.ok]).toEqual([i, false]);
        expect(r.bytes).toBe(bytes);
    }
});

test('sem secção de notas no fim: null', async () => {
    const r = await moveEndnotes(await makeEpub(CHAPTERS));
    expect(r.endnotes).toBeNull();
});

test('analyze informa; optimizeBook só move a pedido e a verificação passa', async () => {
    const bytes = await book();
    expect((await analyzeBook(bytes, { baseStyles: {} })).endnotes).toEqual({ ok: true, notes: 4, unlinked: [] });
    const map = (await analyzeBook(bytes, { baseStyles: {} })).map;
    const css = 'p { margin: 0; } .p-indent { text-indent: 2em; }';
    const kept = await optimizeBook(bytes, map, css);
    expect((await open(kept.bytes)).zip.file('OEBPS/notas.xhtml')).not.toBeNull();
    const moved = await optimizeBook(bytes, map, css, { moveEndnotes: true });
    expect(moved.problems).toEqual([]);
    expect(moved.report.notes).toBe(4);
    const c1 = await (await open(moved.bytes)).doc('c1.xhtml');
    expect(c1.querySelectorAll('sup > a[role="doc-noteref"]').length).toBe(2);
    expect(c1.querySelectorAll('sup sup').length).toBe(0);
    expect(c1.querySelectorAll('div.footnote sup > a[role="doc-backlink"]').length).toBe(2);
});

// chamada que o InDesign deixou sem expoente (ex. "…na Terra76" numa legenda em versaletes)
const flat = (n: number) => `<span class="Versalete">${n}</span>`;
const THREE = head('Um') + note(1, 'a') + note(2, 'b') + note(3, 'c');

test('chamada sem expoente, colada ao texto e entre as vizinhas: passa a chamada em <sup> e é reportada', async () => {
    for (const body of [
        `<p class="TXT">um${sup(1)}</p><p class="TXT"><span>Fig. na Terra</span>${flat(2)}</p><p class="TXT">três${sup(3)}</p>`,
        `<p class="TXT">um${sup(1)} dois${sup(2)}</p><p class="TXT">fim.${flat(3)} Depois</p>`,
        `<p class="TXT">um${sup(1)} três${sup(3)}</p><p class="TXT"><span>Biomassa na Terra</span>${flat(2)}</p>`, // legenda mais à frente
    ]) {
        const n = body.includes('fim.') ? 3 : 2;
        const r = await moveEndnotes(await book(THREE, { 'c1.xhtml': body }));
        expect(r.endnotes).toEqual({ ok: true, notes: 3, unlinked: [], recovered: [expect.stringContaining(`c1.xhtml, nota ${n}`)] });
        const c1 = await (await open(r.bytes)).doc('c1.xhtml');
        const call = Array.from(c1.querySelectorAll('a._idFootnoteLink')).find(a => a.textContent === String(n))!;
        expect([call.textContent, call.parentElement!.localName, call.parentElement!.getAttribute('class')]).toEqual([String(n), 'sup', null]);
        expect(c1.querySelectorAll('li a._idFootnoteAnchor')).toHaveLength(3);
        if (body.includes('Biomassa')) expect(call.textContent).toBe('2');
        const { problems } = await optimizeBook(await book(THREE, { 'c1.xhtml': body }), (await analyzeBook(await book(THREE, { 'c1.xhtml': body }), { baseStyles: {} })).map, 'p { margin: 0; }', { moveEndnotes: true });
        expect(problems).toEqual([]);
    }
});

test('chamada sem expoente em dúvida fica por ligar: solta, antes da anterior, repetida, expoente ou colada a um número', async () => {
    const around = (mid: string) => `<p class="TXT">um${sup(1)}</p>${mid}<p class="TXT">três${sup(3)}</p>`;
    for (const body of [
        around(`<p class="TXT">capítulo ${flat(2)}</p>`),                                   // solta
        around(`<p class="TXT">19${flat(2)}</p>`),                                          // colada a um número
        around(`<p class="TXT">Terra${flat(2)}0</p>`),                                      // faz parte de outro
        around(`<p class="TXT">km${flat(2)}</p>`),                                          // expoente
        around(`<p class="TXT">a${flat(2)}</p><p class="TXT">b${flat(2)}</p>`),             // duas candidatas
        `<p class="TXT">Terra${flat(2)}</p><p class="TXT">um${sup(1)} três${sup(3)}</p>`,   // antes da nota 1
    ]) {
        const r = await moveEndnotes(await book(THREE, { 'c1.xhtml': body }));
        expect(r.endnotes).toEqual({ ok: true, notes: 3, unlinked: ['c1.xhtml, nota 2'] });
    }
});

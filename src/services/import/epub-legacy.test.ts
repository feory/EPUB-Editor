import { expect, test } from 'bun:test';
import '../indesign/happy-dom'; // DOMParser global (browser)
import { listLegacyClasses, openLegacyBook } from './epub-legacy';

const CSS = 'p.p5 { font-size: .8em } div.naoQuebra { page-break-inside: avoid }';
const PAGES = [
    '<p><a href="S1.html">Um</a></p>',
    '<h2>1.</h2><h2>Um</h2><div class="naoQuebra"><p class="p5">a<a id="note1" href="#footnote1"><sup>*</sup></a></p><p class="p5">b</p></div><p class="footnote"><a id="footnote1" href="#note1"><sup>*</sup></a> Nota</p>',
];

function convert(mapping?: Record<string, string>) {
    const book = openLegacyBook(CSS, ['OEBPS/Text/S0.html', 'OEBPS/Text/S1.html'], mapping);
    return book.finish(PAGES.map((page, i) => {
        const { body } = book.parsePage(page);
        book.adaptPage(body, `OEBPS/Text/S${i}.html`);
        return body.innerHTML;
    }).join('\n'));
}

test('livro antigo inteiro, sem zip: título, união, estilos, nota e ligação do Índice entre páginas', () => {
    const html = convert();
    const target = html.match(/data-target="([^"]+)">Um</)![1];
    expect(html).toContain(`<h2>1.<br>Um</h2><p class="chapter-anchor" id="${target}"></p><div class="noBreak"><p class="p-small">a<sup><a href="#footnote-1" class="footnote-ref">1</a></sup></p><p class="p-small">b</p></div>`);
    expect(html).toContain('<p class="footnote" id="footnote-1"><sup>1</sup> Nota</p>');
    expect(html).not.toContain('lnk-');
});

test('a escolha do utilizador vence a sugestão', () => {
    expect(listLegacyClasses(CSS, PAGES).map(c => [c.name, c.count, c.suggested])).toEqual([['p5', 2, 'p-small'], ['h2', 2, 'h2'], ['naoQuebra', 1, 'noBreak']]);
    expect(convert({ p5: 'p-quote' })).toContain('<p class="p-quote">b</p>');
});

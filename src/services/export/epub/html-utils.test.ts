import { test, expect } from 'bun:test';
import '../../indesign/happy-dom'; // decodeHtmlEntities usa o DOMParser (browser)
import { cleanHtmlForXhtml, escapeXml, linkUrls } from './html-utils';

test('cleanHtmlForXhtml auto-fecha <col> sem tocar em <colgroup>', () => {
    const out = cleanHtmlForXhtml('<table><colgroup><col><col span="2"></colgroup><tr><td>a</td></tr></table>');
    expect(out).toContain('<colgroup><col /><col span="2" /></colgroup>');
});

test('cleanHtmlForXhtml auto-fecha os restantes elementos vazios (source, track…), sem tocar em <basefont>', () => {
    expect(cleanHtmlForXhtml('<video><source src="a.mp4"><track src="a.vtt"></video>')).toContain('<source src="a.mp4" /><track src="a.vtt" />');
});

test('cleanHtmlForXhtml dá epub:type + role às variantes de caixa e ignora .box simples', () => {
    const out = cleanHtmlForXhtml('<div class="box box--aviso"><p>a</p></div><div class="box"><p>b</p></div>');
    expect(out).toContain('<div class="box box--aviso" epub:type="warning" role="note"><p>a</p></div>');
    expect(out).toContain('<div class="box"><p>b</p></div>');
    expect(cleanHtmlForXhtml('<div class="box box--nota"><p>n</p></div>')).toContain('epub:type="notice" role="doc-notice"'); // ACE: epub-type-has-matching-role
});

test('linkUrls: URL solto vira link sem a pontuação final; não toca em URLs já ligados', () => {
    expect(linkUrls('<p>Ver https://doi.org/10.1/x.</p>')).toBe('<p>Ver <a href="https://doi.org/10.1/x">https://doi.org/10.1/x</a>.</p>');
    expect(linkUrls('<p>(http://a.pt/b_(c))</p>')).toBe('<p>(<a href="http://a.pt/b_(c)">http://a.pt/b_(c)</a>)</p>');
    expect(linkUrls('<p><a href="http://a.pt">http://a.pt</a></p>')).toBe('<p><a href="http://a.pt">http://a.pt</a></p>');
});

test('linkUrls: endereços com www. (sem http) também ficam clicáveis, com href https://', () => {
    expect(linkUrls('<p>Ver www.exemplo.pt/pagina, e depois www.un.org.</p>')).toBe('<p>Ver <a href="https://www.exemplo.pt/pagina">www.exemplo.pt/pagina</a>, e depois <a href="https://www.un.org">www.un.org</a>.</p>');
    expect(linkUrls('<p>(www.bbc.com/future/article-1)</p>')).toBe('<p>(<a href="https://www.bbc.com/future/article-1">www.bbc.com/future/article-1</a>)</p>');
    expect(linkUrls('<p>http://a.pt e www.b.pt</p>')).toBe('<p><a href="http://a.pt">http://a.pt</a> e <a href="https://www.b.pt">www.b.pt</a></p>');
    // não conta: já dentro de <a>, no meio de uma palavra, num email, dentro de outro endereço, ou sem domínio
    expect(linkUrls('<p><a href="https://www.a.pt">www.a.pt</a></p>')).toBe('<p><a href="https://www.a.pt">www.a.pt</a></p>');
    expect(linkUrls('<p>awww.a.pt</p>')).toBe('<p>awww.a.pt</p>');
    expect(linkUrls('<p>rui@www.a.pt</p>')).toBe('<p>rui@www.a.pt</p>');
    expect(linkUrls('<p>https://x.pt/www.a.pt</p>')).toBe('<p><a href="https://x.pt/www.a.pt">https://x.pt/www.a.pt</a></p>');
    expect(linkUrls('<p>www. e www.pt</p>')).toBe('<p>www. e www.pt</p>');
});

test('cleanHtmlForXhtml descodifica entidades HTML fora do mapa (não as escapa para &amp;)', () => {
    const out = cleanHtmlForXhtml('<p>Ni&ntilde;o, Herm&egrave;s, 40&deg;, &Scaron;imle&scaron;a, c&oelig;ur, AT&amp;T, &lt;b&gt;, &foo;</p>');
    expect(out).toBe('<p>Niño, Hermès, 40°, Šimleša, cœur, AT&amp;T, &lt;b&gt;, &amp;foo;</p>');
});

test('linkUrls: uma entidade no fim do endereço sai inteira do link (não fica "&amp" sem ";")', () => {
    expect(linkUrls('<p>(http://x.pt/?newsId=453&amp; fileName=a.pdf)</p>')).toBe('<p>(<a href="http://x.pt/?newsId=453">http://x.pt/?newsId=453</a>&amp; fileName=a.pdf)</p>');
    expect(linkUrls('<p>&lt;http://x.pt/a.pdf&gt;. Fim</p>')).toBe('<p>&lt;<a href="http://x.pt/a.pdf">http://x.pt/a.pdf</a>&gt;. Fim</p>');
    expect(linkUrls('<p>http://x.pt/?a=1&amp;b=2;</p>')).toBe('<p><a href="http://x.pt/?a=1&amp;b=2">http://x.pt/?a=1&amp;b=2</a>;</p>');
});

test('caracteres que o XML não aceita saem do texto e dos metadados (a página ficava ilegível)', () => {
    expect(cleanHtmlForXhtml('<p>uma\u000Blinha\u0002 e\uFFFF &#11;fim &#x1F;\tok 😀</p>')).toBe('<p>uma linha e fim \tok 😀</p>');
    expect(escapeXml('A\u000B&\u0001B')).toBe('A &amp;B');
});

test('linkUrls: "]" a mais fica fora do link; um endereço inválido fica como texto', () => {
    expect(linkUrls('<p>[em https://www.dgsi.pt]</p>')).toBe('<p>[em <a href="https://www.dgsi.pt">https://www.dgsi.pt</a>]</p>');
    expect(linkUrls('<p>https://a.pt/?q[]=1|2</p>')).toBe('<p><a href="https://a.pt/?q%5B%5D=1%7C2">https://a.pt/?q[]=1|2</a></p>');
    expect(linkUrls('<p>https://a.pt/%C3% fim</p>')).toBe('<p>https://a.pt/%C3% fim</p>');
    expect(linkUrls('<p>http://a.pt:porta/x</p>')).toBe('<p>http://a.pt:porta/x</p>');
});

// Texto alternativo: listar, aplicar na conversão e a página local de aprovação do skill.
import { test, expect } from 'bun:test';
import '../happy-dom';
import JSZip from 'jszip';
import { listImages } from '../alt-texts';
import { optimizeBook, type BookMap } from '../commands';
import { reviewAlts } from '../../../../.claude/skills/epub-indesign/alt';

const MAP: BookMap = { classes: { 'p.TXT': { target: '' } } };
const CSS = 'p { margin: 0; }';

async function book() {
    const zip = new JSZip();
    zip.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="O/c.opf"/></rootfiles></container>');
    zip.file('O/img/mapa (1).png', 'a');
    zip.file('O/img/orn.png', 'b');
    zip.file('O/t/c1.xhtml', '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Um</title></head><body>'
        + '<p class="TXT">Antes</p><div><img src="../img/mapa%20(1).png" alt=""/></div><p class="TXT">Fig. 1: Mapa</p><div><img src="../img/orn.png" alt=""/></div></body></html>');
    zip.file('O/nav.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="t/c1.xhtml">Um</a></li></ol></nav></body></html>');
    zip.file('O/c.opf', '<package><metadata><dc:language>pt</dc:language><meta property="schema:accessibilitySummary">This publication conforms to WCAG 2.0 Level AA.</meta>\n</metadata><manifest>'
        + '<item id="a" href="img/mapa%20(1).png" media-type="image/png"/><item id="b" href="img/orn.png" media-type="image/png"/>'
        + '<item id="c" href="t/c1.xhtml" media-type="application/xhtml+xml"/><item id="n" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/></manifest><spine><itemref idref="c"/></spine></package>');
    return zip.generateAsync({ type: 'uint8array' });
}

test('listImages: uma entrada por imagem, com o texto antes e depois', async () => {
    const images = await listImages(await book());
    expect(images.map(i => [i.path, i.before, i.after])).toEqual([['img/mapa (1).png', 'Antes', 'Fig. 1: Mapa'], ['img/orn.png', 'Fig. 1: Mapa', '']]);
});

test('convert com textos aprovados: alt escrito (mesmo com o nome simplificado), decorativa marcada, conformidade declarada', async () => {
    const alts = { 'img/mapa (1).png': { alt: 'Mapa da "região" <norte>' }, 'img/orn.png': { alt: '', decorative: true } };
    const { bytes, report } = await optimizeBook(await book(), MAP, CSS, { alts });
    const zip = await JSZip.loadAsync(bytes);
    const imgs = Array.from(new DOMParser().parseFromString(await zip.file('O/t/c1.xhtml')!.async('text'), 'application/xhtml+xml').querySelectorAll('img'));
    expect(imgs.map(i => [i.getAttribute('src'), i.getAttribute('alt'), i.getAttribute('role')]))
        .toEqual([['../img/mapa_1.png', 'Mapa da "região" <norte>', null], ['../img/orn.png', '', 'presentation']]);
    expect(report.accessibility).toEqual([]);
    expect(await zip.file('O/c.opf')!.async('text')).toContain('dcterms:conformsTo');
});

test('página de aprovação: mostra as sugestões, só grava o aprovado e recusa pedidos inválidos', async () => {
    const images = await listImages(await book());
    const saved: unknown[] = [];
    const { url, done } = reviewAlts('Livro <1>', images, { 'img/mapa (1).png': { alt: 'Um "mapa" <x>' } }, alts => saved.push(alts));
    const html = await (await fetch(url)).text();
    expect(html).toContain('Um &quot;mapa&quot; &lt;x&gt;</textarea>');
    expect(html).toContain('Livro &lt;1&gt;');
    expect(await (await fetch(`${url}img/1`)).text()).toBe('b');
    expect((await fetch(new URL('/', url))).status).toBe(404);
    const post = (body: unknown) => fetch(`${url}save`, { method: 'POST', body: JSON.stringify(body) });
    for (const bad of [{}, [], { 'outra.png': { alt: 'x' } }, { 'img/orn.png': { alt: '  ' } }, { 'img/orn.png': { alt: 'x'.repeat(301) } }]) {
        expect((await post(bad)).status).toBe(400);
    }
    expect(saved).toEqual([]);
    expect((await post({ 'img/mapa (1).png': { alt: '  Mapa  corrigido ' } })).status).toBe(200);
    expect(await done).toEqual({ 'img/mapa (1).png': { alt: 'Mapa corrigido', decorative: false } });
    expect(saved).toHaveLength(1);
});

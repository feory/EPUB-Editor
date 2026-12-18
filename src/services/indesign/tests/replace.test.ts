// Substituir texto no livro. Correr: bun test src/services/indesign
import { test, expect } from 'bun:test';
import '../happy-dom';
import JSZip from 'jszip';
import { replaceText } from '../replace';
import { cleanAndVerify } from '../commands';

async function makeEpub(body: string): Promise<Uint8Array> {
    const zip = new JSZip();
    zip.file('mimetype', 'application/epub+zip');
    zip.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>');
    zip.file('OEBPS/c1.xhtml', `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body>${body}</body></html>`);
    zip.file('OEBPS/content.opf', '<package xmlns="http://www.idpf.org/2007/opf"><manifest><item id="d0" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="d0"/></spine></package>');
    return zip.generateAsync({ type: 'uint8array' });
}
const textOf = async (b: Uint8Array) => (await (await JSZip.loadAsync(b)).file('OEBPS/c1.xhtml')!.async('text'));

test('substitui em texto, não em atributos, e conta', async () => {
    const r = await replaceText(await makeEpub('<p>ISBN 111-2 e <i>111-2</i></p><img src="111-2.png" alt=""/>'), [['111-2', '999-8']]);
    expect(r.counts).toEqual([2]);
    const out = await textOf(r.bytes);
    expect(out).toContain('ISBN 999-8 e <i>999-8</i>');
    expect(out).toContain('src="111-2.png"');
});

test('texto não encontrado é erro (nada gravado)', async () => {
    await expect(replaceText(await makeEpub('<p>x</p>'), [['y', 'z']])).rejects.toThrow('texto não encontrado');
});

test('cleanAndVerify: a verificação compara com o livro já corrigido e avisa', async () => {
    const r = await cleanAndVerify(await makeEpub('<p>ISBN 111-2</p>'), { replacements: [['111-2', '999-8']] });
    expect(r.problems).toEqual([]);
    expect(r.warnings.map((w) => w.message)).toContain('texto substituído (1×): «111-2» → «999-8»');
    expect(await textOf(r.bytes)).toContain('ISBN 999-8');
});

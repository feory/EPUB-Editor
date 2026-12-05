// "Optimizar" (cleanBook): só limpar o EPUB do InDesign, sem passar às classes do editor.
// Correr: bun test src/services/indesign
import { test, expect } from 'bun:test';
import '../happy-dom';
import JSZip from 'jszip';
import { cleanAndVerify, cleanCss, previewClean } from '../commands';

const CSS = `@font-face { font-family: "Minion"; src: url(../font/Minion.otf); }
p.TXT { font-family: "Minion", serif; text-align: justify; text-indent: 1.2em; }
p.ABERTURA { text-align: center; font-size: 3em; }`;

async function makeEpub(): Promise<Uint8Array> {
    const zip = new JSZip();
    zip.file('mimetype', 'application/epub+zip');
    zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
    zip.file('META-INF/encryption.xml', '<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:CipherData><enc:CipherReference URI="OEBPS/font/Minion.otf"/></enc:CipherData></enc:EncryptedData></encryption>');
    zip.file('OEBPS/css/idGeneratedStyles.css', CSS);
    zip.file('OEBPS/font/Minion.otf', 'fonte');
    zip.file('OEBPS/image/Rosto (1).png', 'png');
    zip.file('OEBPS/c1.xhtml', `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="pt-PT"><head><title>Um</title><link href="css/idGeneratedStyles.css" rel="stylesheet" type=""/></head><body>
<div class="_idGenObjectStyleOverride-1"><p class="ABERTURA" style="">Capítulo um</p></div>
<p class="TXT">Pala­vra <a></a>fim.</p><p class="TXT"><img src="image/Rosto%20(1).png" alt="Rosto"/></p>
<div id="page5" role="doc-pagebreak" aria-label="5" epub:type="pagebreak"></div><p class="TXT">Depois.</p></body></html>`);
    zip.file('OEBPS/toc.xhtml', '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Conteúdo</title></head><body><nav epub:type="toc"><ol><li><a href="c1.xhtml">Um</a></li><li></li></ol></nav></body></html>');
    zip.file('OEBPS/content.opf', `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>livro.indd</dc:title><dc:language>pt-PT</dc:language></metadata><manifest>
<item id="d0" href="c1.xhtml" media-type="application/xhtml+xml"/>
<item id="toc" href="toc.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="css" href="css/idGeneratedStyles.css" media-type="text/css"/>
<item id="font" href="font/Minion.otf" media-type="application/vnd.ms-opentype"/>
<item id="img" href="image/Rosto%20(1).png" media-type="image/png"/>
</manifest><spine><itemref idref="toc"/><itemref idref="d0"/></spine></package>`);
    return zip.generateAsync({ type: 'uint8array' });
}

test('cleanCss: tira @font-face e font-family, deixa o resto', () => {
    expect(cleanCss(CSS)).toBe('p.TXT { text-align: justify; text-indent: 1.2em; }\np.ABERTURA { text-align: center; font-size: 3em; }');
});

test('optimizar: mantém as classes e o CSS do InDesign; tira fontes, lixo e o nav do spine; simplifica imagens; metadados', async () => {
    const { bytes, report, problems } = await cleanAndVerify(await makeEpub(), { title: 'O Livro' });
    expect(problems).toEqual([]);
    expect(report.fonts).toBe(1);
    expect(report.renamedImages).toEqual([['Rosto (1).png', 'Rosto_1.png']]);
    const zip = await JSZip.loadAsync(bytes);
    const doc = await zip.file('OEBPS/c1.xhtml')!.async('text');
    expect(doc).toContain('class="ABERTURA"');                 // classes originais, não as do editor
    expect(doc).not.toContain('_idGenObjectStyleOverride');    // <div> contentor desembrulhado
    expect(doc).not.toContain('style=""');
    expect(doc).not.toContain('type=""');
    expect(doc).not.toContain('­');
    expect(doc).not.toContain('<a></a>');
    expect(doc).toContain('src="image/Rosto_1.png"');
    expect(doc).toContain('role="doc-pagebreak"');              // quebras ficam como o InDesign as fez
    expect(await zip.file('OEBPS/css/idGeneratedStyles.css')!.async('text')).not.toMatch(/font-family|@font-face/);
    expect(zip.file('OEBPS/font/Minion.otf')).toBeNull();
    expect(zip.file('META-INF/encryption.xml')).toBeNull();
    expect(await zip.file('OEBPS/toc.xhtml')!.async('text')).not.toContain('<li></li>');
    const opf = await zip.file('OEBPS/content.opf')!.async('text');
    expect(opf).not.toContain('Minion');
    expect(opf).not.toContain('idref="toc"');
    expect(opf).toContain('O Livro');
});

test('previewClean: o plano diz o que a optimização vai mexer, sem gravar nada', async () => {
    const bytes = await makeEpub();
    const plan = await previewClean(bytes, { title: 'O Livro' });
    expect(plan).toContain('retirar 1 fonte(s) embutida(s)');
    expect(plan).toContain('desembrulhar 1 <div> contentor(es) do InDesign');
    expect(plan).toContain('tirar o índice de navegação da ordem de leitura (spine)');
    expect(plan).toContain('título → O Livro');
    expect(plan.some((l) => l.includes('Rosto (1).png → Rosto_1.png'))).toBe(true);
});

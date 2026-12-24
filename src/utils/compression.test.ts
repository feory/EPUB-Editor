import { test, expect } from 'bun:test';
import { compressHtml, compressHtmlAsync, decompressHtml } from './compression';

const html = '<p>Olá, ação — </p>'.repeat(5000);

test('compressHtmlAsync: ida e volta, com acentos e texto grande', async () => {
    const c = await compressHtmlAsync(html);
    expect(c.startsWith('UNCOMPRESSED:')).toBe(false);
    expect(decompressHtml(c)).toBe(html);
});

test('compressHtmlAsync e compressHtml dão o mesmo resultado (o servidor não distingue)', async () => {
    expect(decompressHtml(await compressHtmlAsync(html))).toBe(decompressHtml(compressHtml(html)));
});

test('decompressHtml: uma versão corrompida dá erro em vez de abrir como texto', () => {
    const good = compressHtml(html);
    for (const bad of [good.slice(0, good.length / 2), good.slice(0, -40), 'isto não é base64', '']) expect(() => decompressHtml(bad)).toThrow('corrompida');
});

test('decompressHtml: HTML antigo por comprimir continua a abrir', () => {
    expect(decompressHtml('<p>antigo</p>')).toBe('<p>antigo</p>');
    expect(decompressHtml('UNCOMPRESSED:<p>a</p>')).toBe('<p>a</p>');
});

import { test, expect, mock } from 'bun:test';
import JSZip from 'jszip';
import '../indesign/happy-dom'; // DOMParser do bun (adaptador)

async function languages(language?: string) {
    mock.module('file-saver', () => ({ saveAs: () => {} })); // exige DOM real só ao importar
    const { generateEpubBlob } = await import('./epub-service');
    const blob = await generateEpubBlob('<p class="chapter-break-h1" data-title="One"></p><h1>One</h1><p>Text</p>',
        { title: 'T', author: 'A', language, cover: new Blob(['x'], { type: 'image/jpeg' }) } as never);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const pages = await Promise.all(zip.file(/\.(xhtml|opf)$/).map(async f => [f.name.split('/').pop(), [...new Set([...(await f.async('string')).matchAll(/\blang="([^"]*)"/g)].map(m => m[1]))]]));
    return Object.fromEntries(pages);
}

test('generateEpubBlob: todas as páginas levam a língua do livro (os leitores de ecrã leem por ela)', async () => {
    expect(await languages('en')).toEqual({ 'cover.xhtml': ['en'], 'section1.xhtml': ['en'], 'nav.xhtml': ['en'], 'content.opf': ['en'] });
    expect((await languages())['section1.xhtml']).toEqual(['pt']); // sem língua definida
});

test('bookUuid: o mesmo ISBN dá sempre o mesmo identificador (UUID v5 normal); sem ISBN é aleatório', async () => {
    mock.module('file-saver', () => ({ saveAs: () => {} }));
    const { bookUuid } = await import('./epub-service');
    expect(await bookUuid('9789724012345')).toBe(Bun.randomUUIDv5('urn:isbn:9789724012345', 'url'));
    expect(await bookUuid('9789724012346')).not.toBe(await bookUuid('9789724012345'));
    expect(await bookUuid()).not.toBe(await bookUuid());
});

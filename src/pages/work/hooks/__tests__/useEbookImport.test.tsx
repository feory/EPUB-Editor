/** Reimportar para um livro existente: nada do que havia se apaga antes de as imagens novas estarem no servidor. */
import { test, expect } from 'bun:test';
import { Window } from 'happy-dom';
import '../../../../services/indesign/happy-dom'; // DOMParser do bun (adaptador)
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import JSZip from 'jszip';
import { ebooksApi } from '../../../../api/ebooks-api';
import { StyleProvider, DEFAULT_CSS } from '../../../../context/StyleContext';
import { createCustomStyle, forExport } from '../../../../utils/book-css';

const win = new Window();
Object.assign(globalThis, { window: win, document: win.document, NodeFilter: win.NodeFilter, HTMLAnchorElement: win.HTMLAnchorElement, IS_REACT_ACT_ENVIRONMENT: true });
const { useEbookImport } = await import('../useEbookImport');

async function epub(css?: string) {
    const zip = new JSZip();
    zip.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="content.opf"/></rootfiles></container>');
    zip.file('content.opf', '<package xmlns="http://www.idpf.org/2007/opf"><metadata/><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>');
    zip.file('c.xhtml', '<html><head><title>Um</title></head><body><h1>Um</h1><p><img src="nova.png" alt="x"/></p></body></html>');
    zip.file('nova.png', 'png');
    if (css) zip.file('style.css', css);
    return new File([await zip.generateAsync({ type: 'arraybuffer' })], 'livro.epub');
}

async function run(upload: () => Promise<unknown>, file?: File, onStyle: (css: string) => void = () => {}) {
    const calls: string[] = [];
    const original = { ...ebooksApi };
    Object.assign(ebooksApi, {
        listImages: async () => ({ data: { images: [{ id: 'velha' }, { id: 'nova' }] } }),
        getComments: async () => ({ data: { comments: [{ id: 7, parent_id: null }] } }),
        uploadImages: async () => { calls.push('upload'); return upload(); },
        saveStyle: async (_: string, css: string) => { calls.push('style'); onStyle(css); },
        deleteImage: async (_: string, id: string) => { calls.push(`image ${id}`); },
        deleteComment: async (_: string, id: number) => { calls.push(`comment ${id}`); },
    });
    let hook!: ReturnType<typeof useEbookImport>;
    function Harness() { hook = useEbookImport({ isbn: '978', onImport: () => calls.push('import'), showNotification: () => {} }); return null; }
    const root = createRoot(document.createElement('div'));
    act(() => { root.render(<QueryClientProvider client={new QueryClient()}><StyleProvider><Harness /></StyleProvider></QueryClientProvider>); });
    try {
        await act(async () => { await hook.importDocumentMutation.mutateAsync({ file: file ?? await epub(), options: {} as never }).catch(() => {}); });
    } finally {
        act(() => root.unmount());
        Object.assign(ebooksApi, original);
    }
    return calls;
}

test('envio das imagens recusado: as imagens e os comentários do livro ficam como estavam', async () => {
    expect(await run(async () => { throw new Error('413'); })).toEqual(['upload']);
});

test('importação bem sucedida: só depois do envio se apaga o que era do projeto anterior e não voltou', async () => {
    expect(await run(async () => ({ data: { saved: [{ id: 'nova', filename: 'nova.png' }] } }))).toEqual(['upload', 'style', 'image velha', 'comment 7', 'import']);
});

test('EPUB com estilos personalizados: importar para um livro que já existe guarda-os na folha dele', async () => {
    const made = createCustomStyle(DEFAULT_CSS, 'p-meu', 'color: #123456;') as { css: string };
    let saved = '';
    await run(async () => ({ data: { saved: [] } }), await epub(forExport(made.css)), (css) => { saved = css; });
    expect(saved).toMatch(/\.p-meu \{ color: #123456;/);
});

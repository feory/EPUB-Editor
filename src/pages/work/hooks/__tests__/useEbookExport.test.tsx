/**
 * Pré-visualizar/exportar usavam getSyncedHtmlContent (só o reducer) e geravam o EPUB sem a edição
 * ainda presa no debounce. O hook recebe agora o getter "latest": o EPUB tem de trazer o texto acabado de digitar.
 */
import { test, expect, mock, spyOn } from 'bun:test';
import { Window } from 'happy-dom';
import '../../../../services/indesign/happy-dom'; // DOMParser do bun (adaptador)
import { useReducer, act } from 'react';
import { createRoot } from 'react-dom/client';
import JSZip from 'jszip';
import { contentReducer, initialContentState, type ContentAction } from '../contentReducer';
import { useChapterSync } from '../useChapterSync';

// file-saver (via epub-service) lê HTMLAnchorElement ao ser importado → globais ANTES do import.
const win = new Window();
Object.assign(globalThis, { window: win, document: win.document, NodeFilter: win.NodeFilter, HTMLAnchorElement: win.HTMLAnchorElement, IS_REACT_ACT_ENVIRONMENT: true });
mock.module('file-saver', () => ({ saveAs: () => {} }));
const { useEbookExport } = await import('../useEbookExport');
const { ebooksApi } = await import('../../../../api/ebooks-api');

const BOOK = '<p class="chapter-break-h1" data-title="Um"></p><h1>Um</h1><p>original um</p>';

test('handlePreview gera o EPUB com a edição que ainda está no debounce', async () => {
    let sync!: ReturnType<typeof useChapterSync>;
    let exp!: ReturnType<typeof useEbookExport>;
    let dispatch!: (a: ContentAction) => void;
    function Harness() {
        const [state, d] = useReducer(contentReducer, initialContentState);
        dispatch = d;
        sync = useChapterSync(state, d);
        exp = useEbookExport({ isbn: undefined, ebook: undefined, getLatestHtmlContent: sync.getLatestHtmlContent, customCss: '', showNotification: () => {} });
        return null;
    }
    const root = createRoot(document.createElement('div'));
    act(() => { root.render(<Harness />); });
    act(() => { dispatch({ type: 'LOAD_CONTENT', payload: BOOK }); });
    act(() => { dispatch({ type: 'CHANGE_CHAPTER', index: 0 }); });
    act(() => { sync.handleEditorChange(BOOK.replace('original um', 'EDITADO AGORA MESMO')); });

    await act(async () => { await exp.handlePreview(); });

    const zip = await JSZip.loadAsync(await exp.previewBlob!.arrayBuffer());
    const texts = await Promise.all(Object.keys(zip.files).filter(f => f.endsWith('.xhtml')).map(f => zip.files[f].async('string')));
    expect(texts.join('')).toContain('EDITADO AGORA MESMO');
    act(() => root.unmount());
});

test('handleExport: diz que imagens faltam no EPUB em vez de anunciar sucesso', async () => {
    const html = '<p><img data-image-id="mapa.jpg" src="/api/ebooks/1/images/mapa.jpg"><img data-image-id="ok.jpg" src="/api/ebooks/1/images/ok.jpg"></p>';
    let failing = true;
    let coverStatus = 500;
    const spies = [
        spyOn(ebooksApi, 'getImage').mockImplementation((async (_: string, id: string) => { if (failing && id === 'mapa.jpg') throw new Error('rede'); return { data: new Blob(['x']) }; }) as never),
        spyOn(ebooksApi, 'getCover').mockImplementation((async () => { throw { response: { status: coverStatus } }; }) as never),
        spyOn(ebooksApi, 'uploadEpub').mockImplementation((async () => ({})) as never),
    ];
    const notices: [string, string][] = [];
    let exp!: ReturnType<typeof useEbookExport>;
    function Harness() {
        exp = useEbookExport({ isbn: '1', ebook: { title: 'T' }, getLatestHtmlContent: () => html, customCss: '', showNotification: (type, message) => { notices.push([type, message]); } });
        return null;
    }
    const root = createRoot(document.createElement('div'));
    act(() => { root.render(<Harness />); });
    await act(async () => { await exp.handleExport(); });
    expect(notices).toEqual([['error', 'O EPUB foi descarregado, mas falta o que não foi possível carregar: mapa.jpg, capa. Exporta outra vez.']]);

    failing = false;
    coverStatus = 404; // livro sem capa: não é uma falha
    await act(async () => { await exp.handleExport(); });
    expect(notices.at(-1)![0]).toBe('success');
    act(() => root.unmount());
    spies.forEach(s => s.mockRestore());
});

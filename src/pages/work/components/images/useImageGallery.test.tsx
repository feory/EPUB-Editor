/** Galeria com um capítulo aberto: "não usada" é não usada no LIVRO, e apagar/renomear vale para o livro inteiro. */
import { test, expect } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { ebooksApi } from '../../../../api/ebooks-api';
import { NotificationProvider } from '../../../../context/NotificationContext';
import { imageTag, removeImagesIn, renameImageIn } from '../../../../utils/book-image';

const win = new Window();
Object.assign(globalThis, { window: win, document: win.document, HTMLAnchorElement: win.HTMLAnchorElement, IS_REACT_ACT_ENVIRONMENT: true });
const { useImageGallery } = await import('./useImageGallery');

async function withGallery(run: (g: () => ReturnType<typeof useImageGallery>, book: { html: string; deleted: string[] }) => Promise<void>) {
    const original = { ...ebooksApi };
    // cap. 1 usa "a", cap. 2 usa "b" (só pelo src), "c" não está no livro
    const book = { html: `<p>${imageTag('978', 'a')}</p><p>${imageTag('978', 'b').replace('data-image-id="b" ', '')}</p>`, deleted: [] as string[] };
    let ids = ['a', 'b', 'c'];
    Object.assign(ebooksApi, {
        listImages: async () => ({ data: { images: ids.map((id) => ({ id, filename: `${id}.png`, size: 1 })) } }),
        deleteImage: async (_: string, id: string) => { book.deleted.push(id); },
        renameImage: async (_: string, oldId: string, newId: string) => { ids = ids.map((id) => (id === oldId ? newId : id)); return { data: { oldId, newId } }; },
    });
    const bookHtml = book.html; // o que o React ainda mostra; getBookHtml lê o mais recente
    let gallery!: ReturnType<typeof useImageGallery>;
    function Harness() {
        gallery = useImageGallery({
            isbn: '978', bookHtml, getBookHtml: () => book.html, editorRef: { current: null },
            onRenameImage: (oldId, newId) => { book.html = renameImageIn(book.html, oldId, newId); },
            onRemoveImages: (gone) => { book.html = removeImagesIn(book.html, gone); },
        });
        return null;
    }
    const root = createRoot(document.body.appendChild(document.createElement('div')));
    await act(async () => { root.render(<NotificationProvider><Harness /></NotificationProvider>); });
    try { await run(() => gallery, book); } finally { act(() => root.unmount()); Object.assign(ebooksApi, original); }
}

test('"Não usadas" + selecionar tudo + apagar: só sai a que nenhum capítulo usa', () => withGallery(async (g, book) => {
    act(() => g().setFilter('unused'));
    expect(g().filteredImages.map((i) => i.id)).toEqual(['c']);
    act(() => g().selectAll());
    await act(async () => { await g().handleDeleteSelected(); });
    expect(book.deleted).toEqual(['c']);
}));

test('imagem inserida depois da última contagem: não se apaga', () => withGallery(async (g, book) => {
    book.html += imageTag('978', 'c');
    await act(async () => { await g().handleDeleteImage(g().images.get('c')!); });
    expect(book.deleted).toEqual([]);
    expect(book.html).toContain('images/c');
    expect(g().images.get('c')?.usageCount).toBe(1);
}));

test('apagar uma imagem usada tira-a do livro inteiro; renomear troca-a em todos os capítulos', () => withGallery(async (g, book) => {
    await act(async () => { await g().handleRenameImage('b', 'z'); });
    expect(book.html).toContain('/images/z');
    expect(book.html).not.toContain('/images/b');
    expect(g().images.get('z')?.usageCount).toBe(1);
    await act(async () => { await g().handleDeleteImage(g().images.get('z')!); });
    expect(book.deleted).toEqual(['z']);
    expect(book.html).not.toContain('/images/z');
}));

test('apagar várias e o servidor recusar uma: essa continua na galeria', () => withGallery(async (g, book) => {
    const remove = ebooksApi.deleteImage;
    ebooksApi.deleteImage = (async (isbn: string, id: string) => { if (id === 'b') throw new Error('500'); return remove(isbn, id); }) as typeof remove;
    act(() => g().selectAll());
    await act(async () => { await g().handleDeleteSelected(); });
    expect(book.deleted).toEqual(['a', 'c']);
    expect([...g().images.keys()]).toEqual(['b']);
    expect(document.body.textContent).toContain('1 de 3 imagens não foram apagadas');
}));

/** Cada PDF aberto ocupa memória no pdfjs até ser libertado: quem abre, liberta — também quando falha ou quando a janela fecha a meio. */
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { ebooksApi } from '../../api/ebooks-api';
import { getPdfPageCount, readPdfPages, withPdf } from './pdf-pages';

const MINI = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>endobj\n'
    + '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\n4 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>';
const bytes = () => new TextEncoder().encode(MINI).buffer as ArrayBuffer;

const win = new Window();
const globals = { window: win, document: win.document, HTMLElement: win.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true };
// O happy-dom não desenha: um contexto de canvas que aceita tudo.
win.HTMLCanvasElement.prototype.getContext = function (this: unknown) {
    return new Proxy({ canvas: this, getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) }, { get: (t, k) => k in t ? t[k as keyof typeof t] : () => {}, set: () => true });
} as never;
const before = Object.keys(globals).map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)] as const);
let proto: { destroy(): Promise<void> }, destroy: () => Promise<void>;
const original = { ...ebooksApi };
let freed = new Set<unknown>();
beforeAll(async () => {
    Object.assign(globalThis, globals);
    // No bun o caminho do worker (feito para o Vite) não existe; o pdfjs guarda o primeiro que carrega, e os seguintes usam-no.
    pdfjsLib.GlobalWorkerOptions.workerSrc = Bun.resolveSync('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.dir);
    const first = pdfjsLib.getDocument({ data: bytes() });
    await first.promise;
    proto = Object.getPrototypeOf(first);
    destroy = proto.destroy;
    await first.destroy();
    proto.destroy = function (this: unknown) { freed.add(this); return destroy.call(this); };
});
beforeEach(() => { freed = new Set(); });
afterAll(() => {
    proto.destroy = destroy;
    Object.assign(ebooksApi, original);
    for (const [n, d] of before) { if (d) Object.defineProperty(globalThis, n, d); else delete (globalThis as Record<string, unknown>)[n]; }
});
const wait = (ms: number) => act(async () => { await Bun.sleep(ms); });

test('ler páginas, contá-las ou falhar a meio: o PDF é sempre libertado', async () => {
    expect((await readPdfPages(bytes())).length).toBe(2);
    expect(freed.size).toBe(1);
    expect(await getPdfPageCount(bytes())).toBe(2);
    expect(freed.size).toBe(2);
    await expect(withPdf({ data: bytes() }, async () => { throw new Error('a meio'); })).rejects.toThrow('a meio');
    expect(freed.size).toBe(3);
    await expect(getPdfPageCount(new TextEncoder().encode('não é um PDF').buffer as ArrayBuffer)).rejects.toThrow();
    expect(freed.size).toBe(4);
});

test('importar um PDF liberta-o no fim', async () => {
    const { extractHtmlFromPdf } = await import('../import/pdf/pdf-service');
    await extractHtmlFromPdf(new File([MINI], 'a.pdf'));
    expect(freed.size).toBe(1);
});

test('painel do PDF: fechar liberta o que estava a mostrar, e fechar a meio de abrir também', async () => {
    const { createRoot } = await import('react-dom/client');
    const { NotificationProvider } = await import('../../context/NotificationContext');
    const { PrintPdfSidebar } = await import('../../pages/work/components/PrintPdfSidebar');
    const open = async (isbn: string, ms: number) => {
        Object.assign(ebooksApi, { getPrintPdf: async () => ({ status: 200, data: bytes() }) });
        const host = document.createElement('div');
        const root = createRoot(host);
        await act(async () => root.render(<NotificationProvider><PrintPdfSidebar isbn={isbn} onClose={() => {}} width={400} onResize={() => {}} /></NotificationProvider>));
        await wait(ms);
        const text = host.textContent;
        await act(async () => root.unmount());
        await wait(150);
        return text;
    };
    expect(await open('pdf-a', 150)).not.toContain('Erro');
    expect(freed.size).toBe(2); // o do ecrã e o da leitura do texto
    freed = new Set();
    await open('pdf-b', 0);
    expect(freed.size).toBeGreaterThanOrEqual(1);
});

test('margens da importação: o ficheiro abre-se uma vez, por muitas páginas que se vejam, e liberta-se ao fechar', async () => {
    const { createRoot } = await import('react-dom/client');
    const { MarginPreview } = await import('../../components/MarginPreview');
    const file = new File([MINI], 'a.pdf');
    let reads = 0;
    file.arrayBuffer = async () => { reads++; return bytes(); };
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    await act(async () => root.render(<MarginPreview file={file} onConfirm={() => {}} onCancel={() => {}} />));
    await wait(150);
    expect(host.textContent).toContain('de 2');
    await act(async () => { host.querySelector<HTMLElement>('[aria-label="Página seguinte"]')!.click(); });
    await wait(150);
    expect(host.querySelector<HTMLInputElement>('input[type="number"]')!.value).toBe('2');
    expect([reads, freed.size]).toEqual([1, 0]);
    await act(async () => root.unmount());
    expect(freed.size).toBe(1);
});

/** O que cada página descarrega ao abrir: segue os imports estáticos (os `import()` só se descarregam quando são precisos). */
import { expect, test } from 'bun:test';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import config from '../vite.config';

const SRC = import.meta.dir;
// Um por tipo: em .tsx, um genérico `<T>(…) =>` de um .ts lê-se como JSX e dá erro.
const transpilers = { ts: new Bun.Transpiler({ loader: 'ts' }), tsx: new Bun.Transpiler({ loader: 'tsx' }) };

/** Ficheiros (relativos a src/) e pacotes que chegam com `entry`. Os imports só de tipos não contam: o transpiler tira-os. */
function loadedWith(entry: string): Set<string> {
    const seen = new Set<string>();
    const visit = (file: string) => {
        const name = relative(SRC, file);
        if (seen.has(name)) return;
        seen.add(name);
        if (!/\.tsx?$/.test(file)) return;
        for (const { path, kind } of transpilers[file.endsWith('x') ? 'tsx' : 'ts'].scanImports(readFileSync(file, 'utf8'))) {
            if (kind !== 'import-statement') continue;
            if (!path.startsWith('.')) { seen.add(path); continue; }
            const base = join(dirname(file), path.replace(/\?.*$/, ''));
            const found = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((f) => existsSync(f) && statSync(f).isFile());
            if (found) visit(found);
        }
    };
    visit(join(SRC, entry));
    return seen;
}

test('abrir o editor não descarrega o leitor de PDF nem os importadores', () => {
    const files = loadedWith('pages/WorkPage.tsx');
    expect(files).toContain('pages/work/components/WorkEditor.tsx');
    expect([...files].filter((f) => /^(pdfjs-dist|mammoth)$|^services\/import\/(document-importer|epub-importer|idml\/importer|pdf\/)|MarginPreview/.test(f))).toEqual([]);
    // O CSS do pdf.js vem com o editor; no mesmo grupo do pdf.js, arrastava-o inteiro.
    const output = config.build!.rolldownOptions!.output as { manualChunks(id: string): string | undefined };
    expect(output.manualChunks('/x/node_modules/pdfjs-dist/web/pdf_viewer.css')).toBeUndefined();
    expect(output.manualChunks('/x/node_modules/pdfjs-dist/build/pdf.mjs')).toBe('pdf-worker');
});

test.each(['HomePage', 'PainelPage', 'DocsPage'])('%s não descarrega a importação de EPUB e InDesign nem o assistente', (page) => {
    const files = loadedWith(`pages/${page}.tsx`);
    expect(files).toContain('pages/home/AppNavbar.tsx');
    expect([...files].filter((f) => /^(pdfjs-dist|mammoth|jszip|fflate)$|^services\/(import|indesign)\/|^pages\/(EpubMappingModal|IndesignImportModal|indesign-ai\/)|html-cleaner/.test(f))).toEqual([]);
});

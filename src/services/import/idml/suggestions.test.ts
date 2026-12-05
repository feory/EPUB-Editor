import { test, expect } from 'bun:test';
import { applyIdmlSuggestions } from './suggestions';
import { DEFAULT_CSS } from '../../../context/StyleContext';
import { withCustomStyles } from '../../../pages/work/hooks/useEbookImport';

const mapping = { Titulo: { target: 'auto' as const }, Biblio: { target: 'auto' as const }, Mau: { target: 'p' as const }, Igual: { target: 'auto' as const } };

test('aplica destinos e estilos novos; um estilo novo inválido fica como estava, com o erro', () => {
    const r = applyIdmlSuggestions(mapping, {
        Titulo: { target: 'h2', centered: true, why: 'subtítulo' },
        Biblio: { target: 'p', new: { name: 'Bibliografia', props: { 'margin-left': '1.18em', 'text-indent': '-1.18em' } }, why: 'recuo pendente' },
        Mau: { target: 'p', new: { name: 'p-quote', props: { color: '#555' } }, why: '' },
        Igual: { target: 'h7', why: '' },
        Fantasma: { target: 'h1', why: '' },
    }, DEFAULT_CSS);
    expect(r.mapping.Titulo).toEqual({ target: 'h2', centered: true, top: false });
    expect(r.mapping.Biblio.custom).toEqual({ cls: 'bibliografia', body: 'margin-left: 1.18em; text-indent: -1.18em;' });
    expect(r.customs.Biblio.cls).toBe('bibliografia');
    expect(r.mapping.Mau).toEqual({ target: 'p' });
    expect(r.errors.Mau).toContain('classe do editor');
    expect(r.mapping.Igual).toEqual({ target: 'auto' }); // destino desconhecido: fica
    expect(r.mapping).not.toHaveProperty('Fantasma');
    expect(r.why.Titulo).toBe('subtítulo');
});

test('importar grava os estilos novos no CSS do livro (uma vez cada)', () => {
    const custom = { cls: 'bibliografia', body: 'margin-left: 1.18em;' };
    const css = withCustomStyles(DEFAULT_CSS, { A: { target: 'p', custom }, B: { target: 'p', custom }, C: { target: 'h2' } });
    expect(css.match(/\.bibliografia\s*\{/g)?.length).toBe(1);
    expect(css).toContain('margin-left: 1.18em;');
    expect(withCustomStyles(DEFAULT_CSS, undefined)).toBe(DEFAULT_CSS);
});

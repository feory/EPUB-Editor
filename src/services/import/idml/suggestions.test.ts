import { test, expect } from 'bun:test';
import { applyIdmlSuggestions, styleContext, changedBySuggestion, importEstimate } from './suggestions';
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

test('estilos novos: o tamanho do texto arredonda aos tamanhos do editor; 1em (o corpo) sai do estilo', () => {
    const m = { A: { target: 'auto' as const }, B: { target: 'auto' as const }, C: { target: 'auto' as const }, D: { target: 'auto' as const }, E: { target: 'auto' as const } };
    const r = applyIdmlSuggestions(m, {
        A: { target: 'p', new: { name: 'nota', props: { 'font-size': '0.8em', 'font-style': 'italic' } }, why: '' },
        B: { target: 'p', new: { name: 'destaque', props: { 'font-size': '1.06em', color: '#555' } }, why: '' },
        C: { target: 'p', new: { name: 'grande', props: { 'font-size': '140%', 'font-weight': 'bold' } }, why: '' },
        D: { target: 'p', new: { name: 'estranho', props: { 'font-size': '9pt', 'text-indent': '0' } }, why: '' },
        E: { target: 'p-small', new: { name: 'so-tamanho', props: { 'font-size': '0.98em' } }, why: '' },
    }, DEFAULT_CSS);
    expect(r.mapping.A.custom?.body).toBe('font-size: 0.85em; font-style: italic;');
    expect(r.mapping.B.custom?.body).toBe('color: #555;');
    expect(r.mapping.C.custom?.body).toBe('font-size: 1.5em; font-weight: bold;');
    expect(r.mapping.D.custom?.body).toBe('text-indent: 0;'); // unidade absoluta: sem tamanho
    expect(r.mapping.E).toEqual({ target: 'p-small', centered: false, top: false }); // só tinha o tamanho: fica o destino
});

test('estilos novos com o mesmo nome dado pela IA partilham uma só classe; nomes diferentes, classes diferentes', () => {
    const m = { A: { target: 'auto' as const }, B: { target: 'auto' as const }, C: { target: 'auto' as const } };
    const caps = (name: string) => ({ target: 'p', new: { name, props: { 'font-size': '0.85em', 'text-transform': 'uppercase' } }, why: '' });
    const r = applyIdmlSuggestions(m, { A: caps('titulo-maiusculo'), B: caps('titulo-maiusculo'), C: caps('outro') }, DEFAULT_CSS);
    expect(r.mapping.A.custom).toEqual({ cls: 'titulo-maiusculo', body: 'font-size: 0.85em; text-transform: uppercase;' });
    expect(r.mapping.B.custom).toEqual(r.mapping.A.custom);
    expect(r.customs.B).toEqual(r.customs.A);
    expect(r.errors).toEqual({});
    expect(r.mapping.C.custom?.cls).toBe('outro');
});

test('styleContext: até 3 exemplos diferentes por estilo e os 2 estilos mais frequentes antes e depois (por story)', () => {
    const p = (name: string, text: string) => ({ name, text });
    const ctx = styleContext([
        [p('Cap', 'Capítulo 1'), p('Titulo', 'Introdução'), p('Corpo', 'Era uma vez'), p('Corpo', 'E depois'), p('Sub', 'Parte A'), p('Corpo', 'Mais')],
        [p('Cap', 'Capítulo 2'), p('Titulo', 'Meio'), p('Corpo', '   '), p('Corpo', 'Era uma vez'), p('Corpo', 'Outro'), p('Corpo', 'Quarto')],
        [p('Titulo', 'Fim')], // story nova: sem estilo antes
    ]);
    expect(ctx.get('Titulo')).toEqual({ samples: ['Introdução', 'Meio', 'Fim'], before: ['Cap'], after: ['Corpo'] });
    expect(ctx.get('Corpo')?.samples).toEqual(['Era uma vez', 'E depois', 'Mais']); // repetidos e vazios não contam
    expect(ctx.get('Corpo')?.before).toEqual(['Titulo', 'Sub']); // o próprio estilo não conta
    expect(ctx.get('Sub')).toEqual({ samples: ['Parte A'], before: ['Corpo'], after: ['Corpo'] });
});

test('changedBySuggestion: estilos cujo destino, opções ou estilo novo mudaram', () => {
    const before = { A: { target: 'auto' as const }, B: { target: 'p' as const, centered: false, top: false }, C: { target: 'auto' as const } };
    const after = {
        A: { target: 'h2' as const, centered: false, top: false },
        B: { target: 'p' as const, centered: false, top: false },
        C: { target: 'auto' as const, centered: false, top: false, custom: { cls: 'x', body: 'color: #555;' } },
    };
    expect(changedBySuggestion(before, after)).toEqual(new Set(['A', 'C'])); // B: só passou a ter os falsos explícitos
});

test('importEstimate: parágrafos por nível de título, estilos novos e os estilos de título suspeitos (≥ MANY_CHAPTERS)', () => {
    const styles = [{ styleId: 'Cap', count: 12 }, { styleId: 'Sub', count: 30 }, { styleId: 'Corpo', count: 600 }, { styleId: 'Bib', count: 18 }, { styleId: 'Aut', count: 12 }];
    const custom = { cls: 'bib', body: 'margin-left: 1em;' };
    const est = importEstimate(styles, {
        Cap: { target: 'h1' }, Sub: { target: 'h2' }, Corpo: { target: 'h2' }, Bib: { target: 'p', custom }, Aut: { target: 'p', custom },
    });
    expect(est).toEqual({ h1: 12, h2: 630, h3: 0, news: 1, suspicious: ['Corpo'] });
});

test('applyIdmlSuggestions: dúvida da IA passa para `doubts`; estilo novo com o nome de uma classe já criada reaproveita-a', () => {
    const existing = { cls: 'bibliografia', body: 'margin-left: 1.18em;' };
    const r = applyIdmlSuggestions({ A: { target: 'auto' }, B: { target: 'auto' } }, {
        A: { target: 'p', new: { name: 'Bibliografia', props: { color: '#555' } }, why: '' },
        B: { target: 'h3', doubt: true, why: 'pode ser corpo' },
    }, DEFAULT_CSS, [existing]);
    expect(r.mapping.A.custom).toEqual(existing);
    expect(r.errors).toEqual({});
    expect(r.doubts).toEqual(new Set(['B']));
});

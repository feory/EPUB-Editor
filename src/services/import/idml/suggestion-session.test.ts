import { test, expect } from 'bun:test';
import { startSession, sessionReducer, changedIn, type SuggestionSession } from './suggestion-session';
import { DEFAULT_CSS } from '../../../context/StyleContext';
import type { IdmlStyleSuggestion } from '../../../api/ebooks-api';

const initial = { Titulo: { target: 'auto' as const }, Bib: { target: 'auto' as const }, Corpo: { target: 'auto' as const } };
const all: Record<string, IdmlStyleSuggestion> = {
    Titulo: { target: 'h2', why: 'subtítulo', doubt: true },
    Bib: { target: 'p', new: { name: 'nome-repetido-p-quote', props: { 'margin-left': '1.18em' } }, why: 'recuo' },
    Corpo: { target: 'auto', why: 'corpo' },
};
const run = (s: SuggestionSession, ...events: Parameters<typeof sessionReducer>[1][]) => events.reduce(sessionReducer, s);

test('sugestão completa: aplica, guarda o antes, motivos e dúvidas; "mudou" só onde o destino mudou', () => {
    const s = run(startSession(initial, DEFAULT_CSS), { type: 'suggested', suggestions: all });
    expect(s.mapping.Titulo.target).toBe('h2');
    expect(s.before).toEqual(initial);
    expect(s.why).toEqual({ Titulo: 'subtítulo', Bib: 'recuo', Corpo: 'corpo' });
    expect(s.doubts).toEqual(['Titulo']);
    expect(changedIn(s)).toEqual(new Set(['Titulo', 'Bib']));
});

test('sugestão de uma linha: junta-se à anterior; a dúvida e o erro dessa linha são substituídos, os outros ficam', () => {
    let s = run(startSession(initial, DEFAULT_CSS), { type: 'suggested', suggestions: { ...all, Corpo: { target: 'p', new: { name: 'p-quote', props: { color: '#555' } }, why: '' } } });
    expect(s.errors.Corpo).toContain('classe do editor');
    s = run(s, { type: 'suggested', only: 'Corpo', suggestions: { Corpo: { target: 'p-indent', why: 'recuo da 1.ª linha', doubt: true } } });
    expect(s.mapping.Corpo.target).toBe('p-indent');
    expect(s.errors).toEqual({});
    expect(s.doubts).toEqual(['Titulo', 'Corpo']);
    expect(s.why.Titulo).toBe('subtítulo');
    expect(s.customs.Bib.cls).toBe('nome-repetido-p-quote');
    expect(s.before).toEqual(initial); // o antes é o da 1.ª sugestão
});

test('sugestão de uma linha reaproveita um estilo novo já criado com o mesmo nome', () => {
    const s = run(startSession(initial, DEFAULT_CSS), { type: 'suggested', suggestions: all },
        { type: 'suggested', only: 'Corpo', suggestions: { Corpo: { target: 'p', new: { name: 'nome-repetido-p-quote', props: { color: '#000' } }, why: '' } } });
    expect(s.mapping.Corpo.custom).toEqual(s.customs.Bib);
});

test('segunda sugestão completa: "Repor" volta ao de antes da primeira e limpa tudo', () => {
    const s = run(startSession(initial, DEFAULT_CSS), { type: 'suggested', suggestions: all },
        { type: 'suggested', suggestions: { Titulo: { target: 'h3', why: '' } } }, { type: 'reset' });
    expect(s.mapping).toEqual(initial);
    expect(s).toMatchObject({ before: null, why: {}, errors: {}, doubts: [], customs: {} });
    expect(changedIn(s)).toEqual(new Set());
});

test('editar à mão: junta ao destino; voltar ao valor de antes tira a marca de mudado', () => {
    let s = run(startSession(initial, DEFAULT_CSS), { type: 'suggested', suggestions: all });
    s = run(s, { type: 'edit', id: 'Titulo', patch: { target: 'auto', centered: false, top: false } });
    expect(changedIn(s).has('Titulo')).toBe(false);
    s = run(s, { type: 'edit', id: 'Bib', patch: { target: 'p', custom: undefined } });
    expect(s.mapping.Bib.custom).toBeUndefined();
    expect(s.customs.Bib).toBeDefined(); // a janela ainda o oferece no <select>
});

test('start: novo scan recomeça a sessão', () => {
    const s = run(startSession(initial, DEFAULT_CSS), { type: 'suggested', suggestions: all }, { type: 'start', mapping: { X: { target: 'p' } } });
    expect(s).toMatchObject({ mapping: { X: { target: 'p' } }, before: null, doubts: [] });
});

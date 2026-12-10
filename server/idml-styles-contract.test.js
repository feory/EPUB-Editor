import { test, expect } from 'bun:test';
import { idmlStyleRequest, cleanIdmlStyleRequest, parseIdmlStyles, REQUEST_FIELDS, RESPONSE_FIELDS } from '../shared/idml-styles-contract.js';
const { IDML_STYLES_SYSTEM } = await import('./routes/ai.js');

const info = (styleId, extra = {}) => ({ styleId, name: styleId, count: 3, sample: 'Início', suggested: 'auto', suggestedCentered: false, css: { 'font-size': '0.85em' }, ...extra });

test('ida e volta: o pedido que a janela monta é o que o servidor aceita, com os limites', () => {
    const ctx = { samples: ['A', 'B', 'C', 'D'], before: ['Cap', 'X', 'Y'], after: ['Corpo'] };
    const body = JSON.parse(JSON.stringify(idmlStyleRequest([info('Titulo', { context: ctx }), info('Corpo', { css: undefined })], '  é o autor  ')));
    const clean = cleanIdmlStyleRequest(body);
    expect(clean.list).toEqual([
        { name: 'Titulo', count: 3, samples: ['A', 'B', 'C'], before: ['Cap', 'X'], after: ['Corpo'], css: { 'font-size': '0.85em' } },
        { name: 'Corpo', count: 3, samples: ['Início'], before: [], after: [], css: {} },
    ]);
    expect(clean.hint).toBe('é o autor');
});

test('cleanIdmlStyleRequest: pedido inválido → null (vazio, demasiados, sem nome)', () => {
    expect(cleanIdmlStyleRequest({ styles: [] })).toBeNull();
    expect(cleanIdmlStyleRequest({ styles: [{ name: '' }] })).toBeNull();
    expect(cleanIdmlStyleRequest({ styles: Array.from({ length: 201 }, (_, i) => ({ name: `s${i}` })) })).toBeNull();
    expect(cleanIdmlStyleRequest(null)).toBeNull();
});

test('parseIdmlStyles: só estilos pedidos e campos válidos; null sem JSON', () => {
    expect(parseIdmlStyles('não sei', new Set(['A']))).toBeNull();
    const out = parseIdmlStyles('```json\n{"styles":{"A":{"target":"h9","doubt":true,"new":{"name":"x","props":{"color":"#555","position":"absolute"}}},"Z":{"target":"h1"}}}\n```', new Set(['A']));
    expect(out).toEqual({ A: { target: 'auto', why: '', doubt: true, new: { name: 'x', props: { color: '#555' } } } });
});

test('o prompt fala de todos os campos do contrato (pedido e resposta)', () => {
    for (const f of [...REQUEST_FIELDS, ...RESPONSE_FIELDS]) expect(IDML_STYLES_SYSTEM).toContain(`"${f}"`);
});

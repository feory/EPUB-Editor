import { test, expect } from 'bun:test';
import { linkPlainNoteMarkers } from './document-importer';

const ref = (n: number) => `<sup><a href="#footnote-${n}" class="footnote-ref">${n}</a></sup>`;
const notes = new Set(['1', '10', '24']);

test('número colado ao texto vira chamada de nota; com espaço não', () => {
    expect(linkPlainNoteMarkers('<p>riqueza total.10 e os 10 por cento</p>', notes)).toBe(`<p>riqueza total.${ref(10)} e os 10 por cento</p>`);
    expect(linkPlainNoteMarkers('<p>fim»1</p>', notes)).toBe(`<p>fim»${ref(1)}</p>`);
});

test('números dentro de URLs, de <a> e de atributos nunca viram chamada (partiam o endereço e o href)', () => {
    const html = '<p>CD25A, [http://www1.ci.uc.pt/x] e tvi24.iol.pt/v <a href="http://www1.ci.uc.pt">www1.ci.uc.pt</a> <span class="c1">a</span></p>';
    expect(linkPlainNoteMarkers(html, notes)).toBe(html);
});

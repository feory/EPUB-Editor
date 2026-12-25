import { expect, test } from 'bun:test';
import '../indesign/happy-dom';

(globalThis as { DOMMatrix?: unknown }).DOMMatrix ??= class {};
Object.assign(globalThis, { NodeFilter: { SHOW_ELEMENT: 1, SHOW_TEXT: 4 } });
const { auditDetails } = await import('./text-details');
type Page = import('./pdf-pages').PdfPageText;

type Line = [text: string, x0?: number, x1?: number];
/** Uma página com margens 60–360 e corpo 11; cada linha é [texto, x0, x1]. */
const page = (...lines: Line[]): Page => ({ vpH: 800, items: lines.map(([str, x0 = 60, x1 = 360], i) => ({ str, transform: [11, 0, 0, 11, x0, 700 - i * 14], width: x1 - x0 })) });
const ps = (...texts: string[]) => texts.map((t) => `<p>${t}</p>`).join('');

test('títulos com letras diferentes: a gralha aparece com os dois lados', () => {
    const pdf = [page(['A ESCOLHA ESTRATÉGICA DAS REDES'], ['E CANAIS DE DISTRIBUIÇÃO'], ['A escolha estratégica das redes e canais de distribuição constitui uma decisão'])];
    const corpo = 'A escolha estratégica das redes e canais de distribuição constitui uma decisão';
    expect(auditDetails(pdf, ps('A escolha estratégia das redes e canais de distribuição', corpo)).reworded)
        .toEqual([{ page: 1, text: 'A escolha estratégia das redes e canais de distribuição', pdf: 'A ESCOLHA ESTRATÉGICA DAS REDES E CANAIS DE DISTRIBUIÇÃO' }]);
    expect(auditDetails(pdf, ps('A escolha estratégica das redes e canais de distribuição', corpo)).reworded).toEqual([]);
});

test('títulos parecidos que são outros: só muda o número, ou o do PDF está noutro sítio do livro', () => {
    const pdf = [page(['Quadro 12 Evolução do mercado nacional'], ['Transporte de cargas aéreas'])];
    expect(auditDetails(pdf, ps('Quadro 13 Evolução do mercado nacional')).reworded).toEqual([]);
    expect(auditDetails(pdf, ps('Transporte de cargas aéreas', 'Transporte de carga aérea')).reworded).toEqual([]);
});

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

const A = ['Primeiro parágrafo com texto que enche a linha toda', 'e que acaba aqui nesta segunda linha mais curta.'], B = ['Segundo parágrafo com texto que também enche a linha', 'e que continua por mais uma linha inteira do livro'];

test('parágrafos colados: pelo recuo da 1.ª linha e pela última linha curta', () => {
    const recuado = [page([A[0]], [A[1]], [B[0], 77], [B[1]])];
    const curta = [page([A[0]], [A[1], 60, 200], [B[0]], [B[1]])];
    for (const pdf of [recuado, curta]) {
        expect(auditDetails(pdf, ps(A.join(' '), B.join(' '))).joined).toEqual([]);
        expect(auditDetails(pdf, ps([...A, ...B].join(' '))).joined).toEqual([{ page: 1, text: 'esta segunda linha mais curta. | Segundo parágrafo com texto qu' }]);
        expect(auditDetails(pdf, ps(`${A.join(' ')}<br>${B.join(' ')}`)).joined).toEqual([]);
    }
});

test('uma bibliografia (1.ª linha encostada, as outras recuadas) não são parágrafos colados', () => {
    const nota = ['Autor Primeiro, Título de uma obra bastante comprida.', 'Editora da Universidade de Coimbra, primeira edição'];
    expect(auditDetails([page([nota[0]], [nota[1], 77])], ps(nota.join(' '))).joined).toEqual([]);
});

test('pontuação diferente: mostra o trecho dos dois lados; as variantes tipográficas não contam', () => {
    const pdf = [page(['Journal, 62 (1994), http://pubs.exemplo.org/artigo'], ['disse «olá» e foi-se embora – outra vez… sem falar'])];
    const certo = 'disse “olá” e foi‑se embora — outra vez... sem falar';
    expect(auditDetails(pdf, ps('Journal, 62 (1994), http://pubs.exemplo.org/artigo', certo)).punctuation).toEqual([]);
    const [d, ...resto] = auditDetails(pdf, ps('Journal, 62 (1994), http:/pubs.exemplo.org/artigo', certo)).punctuation;
    expect(resto).toEqual([]);
    expect(d.page).toBe(1);
    expect(d.text).toContain('http:/pubs');
    expect(d.pdf).toContain('http://pubs');
});

test('onde o livro muda de linha, a pontuação que separava não conta', () => {
    const pdf = [page(['CAPÍTULO PRIMEIRO — FUNDAMENTOS DA CADEIA'])];
    expect(auditDetails(pdf, ps('Capítulo Primeiro<br>Fundamentos da Cadeia')).punctuation).toEqual([]);
});

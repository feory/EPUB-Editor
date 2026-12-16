import { test, expect } from 'bun:test';
import '../indesign/happy-dom';

(globalThis as { DOMMatrix?: unknown }).DOMMatrix ??= class {};
const { auditFidelity } = await import('./fidelity-audit');
type Page = import('./pdf-pages').PdfPageText;

type Part = [string, 'i' | 'b' | ''];
// cada linha = partes seguidas com a sua fonte
const page = (lines: Part[][], images?: Page['images']): Page => ({
    vpH: 800, images,
    items: lines.flatMap((parts, r) => {
        let x = 60;
        return parts.map(([str, f]) => {
            const it = { str, transform: [11, 0, 0, 11, x, 700 - r * 14], width: str.length * 5, font: { italic: f === 'i', bold: f === 'b' } };
            x += it.width;
            return it;
        });
    }),
});

const line: Part[] = [['uma frase com a palavra ', ''], ['outsourcing', 'i'], [' pelo meio', '']];

test('itálico do PDF que o livro perdeu, numa célula de tabela; com o itálico não há diferença', () => {
    const cell = (inner: string) => `<table><tr><td>${inner}</td></tr></table>`;
    const lost = auditFidelity([page([line])], cell('uma frase com a palavra outsourcing pelo meio'));
    expect(lost.emphasis).toEqual([{ page: 1, text: 'outsourcing', kind: 'itálico', missingIn: 'livro' }]);
    expect(auditFidelity([page([line])], cell('uma frase com a palavra <em>outsourcing</em> pelo meio')).emphasis).toEqual([]);
});

test('ênfase a mais: conta a meio da linha, não num pedaço inteiro (subtítulo)', () => {
    const plain: Part[] = [['um subtitulo qualquer do livro', '']];
    expect(auditFidelity([page([plain])], '<p class="p-bold">um subtitulo qualquer do livro</p>').emphasis).toEqual([]);
    expect(auditFidelity([page([plain])], '<p>um <strong>subtitulo</strong> qualquer do livro</p>').emphasis).toEqual([{ page: 1, text: 'subtitulo', kind: 'negrito', missingIn: 'pdf' }]);
});

test('imagem do PDF sem imagem no livro', () => {
    const pdf = [page([[['o paragrafo antes da imagem', '']]], [{ x0: 60, x1: 260, y0: 300, y1: 500 }])];
    expect(auditFidelity(pdf, '<p>o paragrafo antes da imagem</p>').missingImages).toEqual([{ page: 1, after: 'o paragrafo antes da imagem' }]);
    expect(auditFidelity(pdf, '<p>o paragrafo antes da imagem</p><p><img src="a.png"></p>').missingImages).toEqual([]);
});

test('número de nota errado: a linha fica em falta na auditoria de texto', async () => {
    Object.assign(globalThis, { NodeFilter: { SHOW_ELEMENT: 1, SHOW_TEXT: 4 } });
    const { auditText } = await import('./text-audit');
    const lines = [1, 2, 3].map((n): Part[] => [[`linha numero ${n} do texto corrido do livro`, '']]);
    const pdf = [page([...lines, [['uma frase que termina numa nota de rodape', ''], ['7', '']]])];
    const book = lines.map((l) => `<p>${l[0][0]}</p>`).join('');
    expect(auditText(pdf, `${book}<p>uma frase que termina numa nota de rodape<sup>7</sup></p>`).missing).toEqual([]);
    expect(auditText(pdf, `${book}<p>uma frase que termina numa nota de rodape<sup>8</sup></p>`).missing.length).toBe(1);
});

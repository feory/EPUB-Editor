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

test('título do PDF que o livro escreve de outra forma: não se confunde com o parágrafo que começa pelas mesmas palavras', () => {
    const pdf = [page([[['A ESCOLHA ESTRATÉGICA DAS REDES', 'b']], [['A escolha estratégica das redes constitui uma das decisões', '']], [['mais críticas da gestão', '']]])];
    const corpo = '<p>A escolha estratégica das redes constitui uma das decisões mais críticas da gestão</p>';
    expect(auditFidelity(pdf, `<p class="p-bold">A escolha estratégia das redes</p>${corpo}`).emphasis).toEqual([]);
    // o título certo, mas sem negrito, continua a contar; uma linha inteira a negrito a meio de um parágrafo também
    expect(auditFidelity([page([[['um subtitulo qualquer do livro', 'b']]])], '<p>um subtitulo qualquer do livro</p>').emphasis).toHaveLength(1);
    const meio = [page([[['primeira linha do paragrafo', '']], [['segunda linha toda a negrito', 'b']], [['e a terceira linha normal', '']]])];
    expect(auditFidelity(meio, '<p>primeira linha do paragrafo segunda linha toda a negrito e a terceira linha normal</p>').emphasis).toHaveLength(1);
});

test('Índice: compara-se com o índice impresso, e não com os títulos do corpo', () => {
    const entradas = ['Localização e gestão de armazéns', 'Eficiência na gestão de recursos', 'Diagnóstico e reconstrução operacional', 'As redes de distribuição', 'Transporte rodoviário de mercadorias'];
    const pdf = [
        page(entradas.map((t, i) => (i === 0 ? [['Localização e gestão de ', ''], ['armazéns', 'i'], ['45', '']] : [[t, ''], [String(50 + i), '']]) as Part[])),
        page([[['Localização e gestão de ', ''], ['armazéns', 'i']], [['o texto do capítulo começa aqui', '']]]),
    ];
    for (const it of pdf[0].items) if (/^\d+$/.test(it.str)) it.transform[4] += 60; // o nº de página, encostado à direita
    const livro = (indice: string, titulo: string) => `<p class="chapter-break-h1" data-title="Índice"></p><p>${indice}</p>${entradas.slice(1).map((t) => `<p>${t}</p>`).join('')}`
        + `<p class="chapter-break-h1" data-title="Um"></p><p>${titulo}</p><p>o texto do capítulo começa aqui</p>`;
    const certo = 'Localização e gestão de <em>armazéns</em>', sem = 'Localização e gestão de armazéns';
    const pages = (indice: string, titulo: string) => auditFidelity(pdf, livro(indice, titulo)).emphasis.map((e) => e.page);
    expect(pages(certo, certo)).toEqual([]);
    expect(pages(sem, certo)).toEqual([1]);
    expect(pages(certo, sem)).toEqual([2]);
});

test('maiúsculas: títulos que o PDF tem em maiúsculas e o livro não, e o contrário; o estilo do livro também conta', async () => {
    const { classEffects } = await import('../../utils/css-rule');
    const texto = (n: number): Part[] => [[`texto corrido do capítulo ${['', 'primeiro', 'segundo', 'terceiro'][n]}`, '']];
    const pdf = [page([[['BIBLIOGRAFIA RECOMENDADA', 'b']], texto(1)]), page([[['BIBLIOGRAFIA RECOMENDADA', 'b']], texto(2)]), page([[['Nota final', 'b']], [['A ESCOLHA DAS REDES', 'b']], [['E DOS CANAIS', 'b']], texto(3)])];
    const caps = (a: string, b: string, nota: string, redes: string, css = '') => auditFidelity(pdf,
        `<p>${a}</p><p>texto corrido do capítulo primeiro</p><p>${b}</p><p>texto corrido do capítulo segundo</p><h2>${nota}</h2><h3>${redes}</h3><p>texto corrido do capítulo terceiro</p>`, classEffects(css)).caps;
    expect(caps('BIBLIOGRAFIA RECOMENDADA', 'BIBLIOGRAFIA RECOMENDADA', 'Nota final', 'A ESCOLHA DAS REDES E DOS CANAIS')).toEqual([]);
    // cada título repetido compara-se com o seu; um título partido em duas linhas também se encontra
    expect(caps('BIBLIOGRAFIA RECOMENDADA', 'Bibliografia recomendada', 'NOTA FINAL', 'A escolha das redes e dos canais')).toEqual([
        { page: 2, text: 'Bibliografia recomendada', upperIn: 'pdf' },
        { page: 3, text: 'NOTA FINAL', upperIn: 'livro' },
        { page: 3, text: 'A escolha das redes e dos canais', upperIn: 'pdf' },
    ]);
    const maius = '<span class="grande">Bibliografia recomendada</span>';
    expect(caps(maius, maius, 'Nota final', 'A ESCOLHA DAS REDES E DOS CANAIS', '.grande { text-transform: uppercase; }')).toEqual([]);
});

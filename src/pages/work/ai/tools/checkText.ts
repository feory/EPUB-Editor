import type { AiTool } from './aiTool';

const MAX_PAGES = 25;     // páginas do PDF listadas
const PER_PAGE = 3;       // linhas por página
const EXCERPT = 100;
const MAX_LISTED = 20;    // células, trechos fora de ordem e blocos só no livro listados

/**
 * "O livro tem o texto do impresso?": o que falta no livro (linhas e células), o que está noutra ordem e o que só o livro tem (ver auditText).
 * Só lê. O provável texto de figuras (diagramas que o livro tem como imagem) não se mostra: era ruído.
 */
export const checkTextTool: AiTool = {
    name: 'check_text',
    async run(_input, { workspace }) {
        const audit = await workspace.textAudit();
        if (!audit) return { content: 'Não há PDF de impressão carregado para este livro (ou não foi possível lê-lo): sem ele não se sabe qual é o texto impresso. Carrega-o no painel do PDF.', is_error: true };
        const porPagina = new Map<number, string[]>();
        for (const m of audit.missing) (porPagina.get(m.page) ?? porPagina.set(m.page, []).get(m.page)!).push(m.text.slice(0, EXCERPT));
        return { content: JSON.stringify({
            resumo: { linhasDoPdf: audit.pdfLines, linhasQueFaltamNoLivro: audit.missing.length, celulasQueFaltam: audit.missingCells.length, trechosForaDeOrdem: audit.moved.length, textosComLetrasDiferentes: audit.reworded.length, paragrafosColados: audit.joined.length, pontuacaoDiferente: audit.punctuation.length, blocosSoNoLivro: audit.extra.length },
            celulasQueFaltam: audit.missingCells.slice(0, MAX_LISTED).map((c) => ({ paginaPdf: c.page, texto: c.text.slice(0, EXCERPT) })),
            foraDeOrdem: audit.moved.slice(0, MAX_LISTED).map((m) => ({ paginaPdf: m.page, linhas: m.lines, comeca: m.text.slice(0, EXCERPT) })),
            soNoLivroAConfirmar: audit.extra.slice(0, MAX_LISTED).map((e) => ({ capitulo: e.chapter, texto: e.text.slice(0, EXCERPT) })),
            textosComLetrasDiferentes: audit.reworded.slice(0, MAX_LISTED).map((r) => ({ paginaPdf: r.page, livro: r.text, pdf: r.pdf })),
            paragrafosColados: audit.joined.slice(0, MAX_LISTED).map((r) => ({ paginaPdf: r.page, sitio: r.text })),
            pontuacaoDiferente: audit.punctuation.slice(0, MAX_LISTED).map((r) => ({ paginaPdf: r.page, livro: r.text, pdf: r.pdf })),
            faltaNoLivro: [...porPagina].slice(0, MAX_PAGES).map(([paginaPdf, linhas]) => ({ paginaPdf, linhas: linhas.length, exemplos: linhas.slice(0, PER_PAGE) })),
            paginasComFaltas: porPagina.size,
            nota: 'sem operação que corrija: o texto repõe-se à mão (usa find_text e [[cap:N,bloco:M]] para levar o utilizador ao sítio). Texto de diagramas (imagens no livro), Índice, ficha técnica e cabeçalhos correntes não entram. Nas páginas com colunas ou tabelas só se vê se cada pedaço existe no livro (não a ordem). O que está só no livro e as notas de rodapé podem ser falsos positivos: di-lo. No máximo 200 achados por tipo.',
        }) };
    },
};

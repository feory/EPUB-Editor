// Ligações nas respostas do assistente: o modelo escreve [[cap:4]] ou [[cap:4,bloco:12]] (números do survey_book / find_text) e o
// painel desenha um botão que salta para lá. `bloco` = posição entre os blocos de topo do capítulo, como o `find_text` devolve.
// [[pdf:N]] = a página N do ficheiro PDF de impressão (1-based) e [[pag:N]] = a página com o número impresso N (folio): abrem o PDF nessa página.

// Os caminhos da app que o assistente indica ("resolve em Galeria → separador Texto alternativo") também viram botões, sem marca
// própria: reconhece-se o texto, tal como a lista de verificação (publicationChecklist.ts) e o prompt o escrevem.

export type AppPlace = 'alt' | 'metadata' | 'notes' | 'links' | 'epub' | 'ace' | 'grammar'
    | 'indice' | 'pagelist' | 'compress' | 'conversions' | 'stats' | 'toc' | 'css' | 'fonts' | 'comments' | 'compare' | 'history' | 'shortcuts'
    | 'preview' | 'export' | 'pdfPanel';
export type AiLink = { chapter: number; block?: number } | { pdf: number } | { folio: number } | { place: AppPlace; label: string };
export type AiPiece = string | AiLink;

const TO = String.raw`\s*(?:→|->|>|,)\s*`;
const TOOLS = `Ferramentas${TO}(?:(?:Auxílio|Estilos)${TO})?`;
const PLACES: [AppPlace, string][] = [
    ['alt', `Galeria${TO}(?:separador\\s+)?Texto alternativo`],
    ['metadata', `Home${TO}Editar Metadados`],
    ['notes', `Validações${TO}Validação de Notas`],
    ['links', `Validações${TO}Validação de Links`],
    ['epub', `Validações${TO}Validação Ebook`],
    ['ace', `Validações${TO}Validação Ace`],
    ['indice', `${TOOLS}Criação Links Índice`],
    ['pagelist', `${TOOLS}Atualização Pagelist`],
    ['compress', `${TOOLS}Compressão de Imagens`],
    ['conversions', `${TOOLS}Conversões`],
    ['stats', `${TOOLS}Estatísticas`],
    ['toc', `(?:${TOOLS})?Editor de TOC`], // nomes inconfundíveis: também sem o caminho
    ['css', `(?:${TOOLS})?Editor CSS`],
    ['fonts', `${TOOLS}Fontes`],
    ['comments', `${TOOLS}Comentários`],
    ['compare', `${TOOLS}Comparação`],
    ['history', `${TOOLS}Histórico`],
    ['shortcuts', `${TOOLS}Atalhos de Teclado`],
    ['grammar', `Validações${TO}Revisão Gramatical`],
    ['preview', `Exportar${TO}Pré-visualizar`],
    ['export', `Exportar${TO}Descarregar EPUB`],
    ['pdfPanel', 'painel do PDF'],
];
// um grupo por sítio (pela ordem de PLACES); o negrito à volta do caminho sai com ele
const PLACE = new RegExp(String.raw`(\*\*)?(?:${PLACES.map(([, p]) => `(${p})`).join('|')})\1`, 'gi');

function splitPlaces(text: string): AiPiece[] {
    const out: AiPiece[] = [];
    let last = 0;
    for (const m of text.matchAll(PLACE)) {
        const i = PLACES.findIndex((_, n) => m[n + 2] !== undefined);
        if (m.index > last) out.push(text.slice(last, m.index));
        out.push({ place: PLACES[i][0], label: m[i + 2] });
        last = m.index + m[0].length;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
}

const LINK = /\[\[(?:cap:(\d+)(?:,\s*bloco:(\d+))?|(pdf|pag):(\d+))\]\]/g;

/** Parte o texto em pedaços: texto corrido e ligações, por ordem. */
export function splitLinks(text: string): AiPiece[] {
    const out: AiPiece[] = [];
    let last = 0;
    for (const m of text.matchAll(LINK)) {
        if (m.index > last) out.push(...splitPlaces(text.slice(last, m.index)));
        out.push(m[3] ? (m[3] === 'pdf' ? { pdf: Number(m[4]) } : { folio: Number(m[4]) }) : { chapter: Number(m[1]), ...(m[2] !== undefined && { block: Number(m[2]) }) });
        last = m.index + m[0].length;
    }
    if (last < text.length) out.push(...splitPlaces(text.slice(last)));
    return out;
}

/** Quantos blocos de topo há nos capítulos antes de `chapter`: a posição do capítulo quando o editor mostra o livro todo. */
export const blockOffset = (parts: string[], chapter: number): number =>
    parts.slice(0, chapter).reduce((n, part) => n + new DOMParser().parseFromString(part, 'text/html').body.children.length, 0);

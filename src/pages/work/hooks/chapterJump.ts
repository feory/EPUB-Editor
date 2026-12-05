// Saltar no editor para algo que está num capítulo: o editor só mostra UM capítulo de cada vez (ou o livro todo), por isso um salto é
// sempre "descobrir que capítulo é o dono" + "trocar para ele, se for outro, e só depois saltar". Aqui vive a parte sem React nem editor:
// de que capítulo é o destino e o protocolo da troca, com as portas (editor, capítulo ativo) injetadas.

/** O capítulo (índice) cujo HTML contém `needle` (um marcador `data-*`, por exemplo); -1 se nenhum. */
export const chapterOwning = (parts: string[], needle: string): number => parts.findIndex((p) => p.includes(needle));

/**
 * O parágrafo N do livro inteiro (índice de `extractParagraphs` sobre o livro todo) como (capítulo, índice local); null se N não existe.
 * `countIn` conta os parágrafos de um capítulo (a mesma seleção do diff de versões, para os índices baterem).
 */
export function locateParagraph(parts: string[], globalIndex: number, countIn: (part: string) => number): { chapter: number; local: number } | null {
    let rest = globalIndex;
    for (let chapter = 0; chapter < parts.length; chapter++) {
        const count = countIn(parts[chapter]);
        if (rest < count) return { chapter, local: rest };
        rest -= count;
    }
    return null;
}

/** O que o protocolo precisa do editor e do estado dos capítulos. `active` = capítulo aberto (-1 = o livro todo). */
export interface ChapterPorts {
    active: number;
    /** Corre `then` quando o editor acaba de trocar de capítulo. */
    afterChapterChange(then: () => void): void;
    setActive(chapter: number): void;
}

/**
 * Corre `scroll` com o capítulo `chapter` aberto: já, se o editor mostra o livro todo ou esse capítulo; senão regista o salto para
 * quando a troca acabar (ANTES de a pedir, para não o perder) e troca.
 */
export function scrollInChapter(ports: ChapterPorts, chapter: number, scroll: () => void): void {
    if (ports.active === -1 || chapter === ports.active) { scroll(); return; }
    ports.afterChapterChange(scroll);
    ports.setActive(chapter);
}

/** Tudo o que o navegador precisa do editor e dos capítulos; lido na hora de cada salto (nunca um valor antigo). */
export interface NavigatorPorts extends ChapterPorts {
    /** Os capítulos (split do livro): para achar o dono de um marcador e a posição de um capítulo no livro todo. */
    parts(): string[];
    scrollToParagraph(index: number, placeCursor?: boolean): void;
    scrollToBlock(index: number): void;
}

type Unit = 'paragraph' | 'block';
/** Quantas unidades há nos capítulos antes de `chapter`: a sua posição quando o editor mostra o livro todo. */
const offsetOf = (parts: string[], chapter: number, countIn: (part: string) => number) =>
    parts.slice(0, chapter).reduce((n, part) => n + countIn(part), 0);

/**
 * Saltar no editor, de onde quer que se venha (diff, retomar, PDF, Galeria, comentários, validação, IA). Esconde: o capítulo dono,
 * a troca de capítulo antes do salto e a posição de um capítulo quando o editor mostra o livro todo (-1).
 * `count` conta parágrafos (`getNonEmptyBlocks`, os do diff e do cursor) e blocos de topo de um capítulo.
 */
export function createNavigator(ports: () => NavigatorPorts, count: Record<Unit, (part: string) => number>) {
    const scroll = (unit: Unit, index: number, placeCursor?: boolean) =>
        unit === 'paragraph' ? ports().scrollToParagraph(index, placeCursor) : ports().scrollToBlock(index);
    const switchThen = (chapter: number, go: () => void) => { const p = ports(); p.afterChapterChange(go); p.setActive(chapter); };

    /** A posição `index` do capítulo `chapter` (-1 = contada desde o início do livro). */
    function at(unit: Unit, chapter: number, index: number, placeCursor?: boolean) {
        const { active } = ports();
        if (chapter === active) scroll(unit, index, placeCursor);
        else if (chapter === -1) switchThen(-1, () => scroll(unit, index, placeCursor));
        else if (active === -1) scroll(unit, offsetOf(ports().parts(), chapter, count[unit]) + index, placeCursor);
        else switchThen(chapter, () => scroll(unit, index, placeCursor));
    }

    return {
        /** Parágrafo `index` do capítulo (-1 = do livro todo): retomar a leitura. */
        paragraph: (chapter: number, index: number, placeCursor?: boolean) => at('paragraph', chapter, index, placeCursor),
        /** Bloco de topo `index` do capítulo: botões da IA. */
        block: (chapter: number, index: number) => at('block', chapter, index),
        /** Parágrafo N do LIVRO INTEIRO (o índice do diff de versões): no livro todo salta já; num capítulo, vai ao capítulo dono. */
        bookParagraph(globalIndex: number) {
            if (ports().active === -1) { scroll('paragraph', globalIndex); return; }
            const where = locateParagraph(ports().parts(), globalIndex, count.paragraph);
            if (where) at('paragraph', where.chapter, where.local);
        },
        /**
         * Um marcador (`needle`, ex. `data-page="12"`) que só existe no DOM do capítulo aberto: tenta `scroll` já; senão troca para o
         * capítulo dono e tenta lá. false se nenhum capítulo o tem.
         */
        marker(needle: string, scrollTo: () => boolean): boolean {
            if (scrollTo()) return true;
            const chapter = chapterOwning(ports().parts(), needle);
            if (chapter === -1) return false;
            switchThen(chapter, () => { scrollTo(); });
            return true;
        },
        /** Corre `go` (um salto por conteúdo) com o capítulo aberto: a validação ACE. */
        inChapter: (chapter: number, go: () => void) => scrollInChapter(ports(), chapter, go),
    };
}

export type Navigator = ReturnType<typeof createNavigator>;

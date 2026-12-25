/**
 * Edição do livro — operações de livro inteiro (capítulos, capitulares, Índice, links, page-list,
 * substituir), sem React nem reducer. Cada operação recebe o livro como está e devolve o que
 * mudar: HTML novo, COMO o commitar e o aviso ao utilizador (ou `null` = nada a fazer, em silêncio).
 *
 * Os dois commits existem por uma razão, e fica escrita aqui (antes estava num comentário do hook):
 *  - 'keep'  — transformação que não muda a estrutura de capítulos (título, nível, capitulares,
 *    ligações…): o capítulo ativo mantém-se e o editor sincroniza-se sem perder o undo.
 *  - 'reset' — reorder/eliminar/criar: o índice do capítulo ativo deixa de valer depois de
 *    mover/eliminar, restaurá-lo seria a posição errada → o ebook recarrega sem capítulo ativo.
 */
import { renameChapterPart, changeChapterLevel, hideChapterPart, showChapterPart, moveChapters, deleteChapterPart, duplicateChapterPart, insertChapterPart } from '../../utils/toc';
import type { ChapterLevel } from '../../utils/chapters';
import { applyDropCapToFirstParagraph, countOccurrences, replaceOccurrences } from '../../utils/html-cleaner';
import { linkIndiceEntries, linkOneIndiceEntry, unlinkOneIndiceEntry, listSubtitles } from '../../utils/indice-links';
import { renameImageIn, removeImagesIn } from '../../utils/book-image';
import { unwrapCommentAnchor } from '../../utils/comment-anchor';
import type { UserStyleKind } from '../../utils/user-styles';
import { fixLinks, validateLinks } from '../../services/validation/link-validator';
import { insertPageBreaks } from '../../services/page-list/alignment';
import type { PageAnchor } from '../../services/page-list/pdf-text';
import type { PdfPageText } from '../../services/page-list/pdf-pages';
import { reviewIndex } from '../../services/page-list/index-levels';

export type Level = ChapterLevel;

/** O livro como o hook o vê: HTML mais recente, o split em capítulos e a sua classificação. */
export interface Book {
    html: string;
    parts: string[];
    chapters: { title: string; level: Level }[];
}

export interface Notice { type: 'success' | 'info' | 'error'; text: string }

export interface BookEdit {
    html?: string;
    commit: 'keep' | 'reset';
    notice?: Notice;
}

const levelsOf = (book: Book) => book.chapters.map(c => c.level);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const keep = (html: string, text: string): BookEdit => ({ html, commit: 'keep', notice: { type: 'success', text } });
const reset = (html: string, text: string): BookEdit => ({ html, commit: 'reset', notice: { type: 'success', text } });
const info = (text: string): BookEdit => ({ commit: 'keep', notice: { type: 'info', text } });
const fail = (text: string): BookEdit => ({ commit: 'keep', notice: { type: 'error', text } });

export function renameChapter(book: Book, index: number, newTitle: string): BookEdit | null {
    if (!book.chapters[index] || !book.parts[index]) return null;
    const part = renameChapterPart(book.parts[index], newTitle);
    if (part === book.parts[index]) return null; // marcador não encontrado
    const parts = [...book.parts];
    parts[index] = part;
    return keep(parts.join(''), 'Título do capítulo atualizado!');
}

export function changeLevel(book: Book, index: number, level: Level): BookEdit | null {
    const chapter = book.chapters[index];
    if (!chapter || chapter.level === level) return null;
    const part = changeChapterLevel(book.parts[index], level);
    if (part === book.parts[index]) return null;
    const parts = [...book.parts];
    parts[index] = part;
    return keep(parts.join(''), 'Nível do capítulo atualizado!');
}

/** Esconde um capítulo do Índice do EPUB (ver hideChapterPart) ou, se já está escondido (nível `break`), volta a mostrá-lo. */
export function toggleHidden(book: Book, index: number): BookEdit | null {
    const chapter = book.chapters[index];
    if (!chapter || !book.parts[index]) return null;
    const hidden = chapter.level === 'break';
    const part = hidden ? showChapterPart(book.parts[index]) : hideChapterPart(book.parts[index]);
    if (part === book.parts[index]) return null;
    const parts = [...book.parts];
    parts[index] = part;
    return keep(parts.join(''), hidden ? 'Capítulo visível no Índice!' : 'Capítulo escondido do Índice!');
}

export function moveChapter(book: Book, from: number, to: number): BookEdit | null {
    if (!book.chapters[from] || from === to) return null;
    const html = moveChapters(book.parts, levelsOf(book), from, to);
    if (html === book.parts.join('')) return null; // soltar dentro da própria subárvore
    return reset(html, `Capítulo ${book.chapters[from].title} movido!`);
}

export function deleteChapter(book: Book, index: number): BookEdit | null {
    if (!book.chapters[index]) return null;
    const html = deleteChapterPart(book.parts, levelsOf(book), index);
    return reset(html, `Capítulo ${book.chapters[index].title} eliminado!`);
}

export function duplicateChapter(book: Book, index: number): BookEdit | null {
    if (!book.chapters[index]) return null;
    return reset(duplicateChapterPart(book.parts, levelsOf(book), index), `Capítulo ${book.chapters[index].title} duplicado!`);
}

export function addChapter(book: Book): BookEdit {
    return reset(insertChapterPart(book.parts, 'Novo Capítulo'), 'Capítulo criado!');
}

/** Apagar um estilo de utilizador: retira-o do HTML do livro (o CSS apaga-se à parte). null se ninguém o usa. */
export function removeStyle(book: Book, kind: UserStyleKind, cls: string): BookEdit | null {
    const html = kind.removeFromHtml(book.html, cls);
    return html === book.html ? null : keep(html, `Estilo "${kind.label(cls)}" retirado ${kind.where}.`);
}

/** Mudar o nome de um estilo de utilizador: troca a classe no HTML do livro (o CSS muda à parte). null se ninguém o usa. */
export function renameStyle(book: Book, kind: UserStyleKind, from: string, to: string): BookEdit | null {
    const html = kind.renameInHtml(book.html, from, to);
    return html === book.html ? null : keep(html, `Estilo "${kind.label(from)}" renomeado para "${kind.label(to)}".`);
}

export function applyDropCaps(book: Book): BookEdit {
    let applied = 0, already = 0;
    const parts = book.parts.map((p) => {
        const r = applyDropCapToFirstParagraph(p);
        if (r.status === 'applied') applied++;
        else if (r.status === 'already') already++;
        return r.part;
    });
    const html = parts.join('');
    if (html === book.html) {
        return info(already > 0
            ? `Todos os capítulos já tinham capitular (${already}).`
            : 'Nenhum capítulo elegível para capitular.');
    }
    return keep(html, `${plural(applied, 'capitular aplicada', 'capitulares aplicadas')}${already > 0 ? `, ${already} já ${already === 1 ? 'tinha' : 'tinham'}` : ''}.`);
}

/** Ligar as entradas do Índice aos capítulos, em lote. */
export function linkIndice(book: Book, subtitleStyles?: readonly string[]): BookEdit {
    const { parts, linked, anchored } = linkIndiceEntries(book.parts, subtitleStyles);
    const html = parts.join('');
    if (html === book.html) return info('Nenhum Índice encontrado, ou nenhuma entrada correspondeu a um capítulo.');
    return keep(html, `${plural(linked, 'entrada ligada', 'entradas ligadas')} a ${plural(anchored, 'capítulo', 'capítulos')}.`);
}

/** Índice Remissivo: liga os nº de página aos marcadores de página e (com o PDF de impressão) marca principal / subentrada (p-indice / p-indice-sub). */
export function formatIndex(book: Book, pages: PdfPageText[] | null): BookEdit {
    const r = reviewIndex(book.html, pages);
    if (!r.found) return fail('Não encontrei o capítulo "Índice Remissivo".');
    // Os trechos que o PDF estragou (hífen partido, palavras coladas) não se corrigem sozinhos: vão no relatório para rever à mão.
    const review = r.suspects.length ? ` A rever à mão (${r.suspects.length}): ${r.suspects.slice(0, 5).map((s) => `«${s.text}»`).join(', ')}${r.suspects.length > 5 ? '…' : ''}.` : '';
    if (r.html === book.html) return info(`${r.linked + r.main + r.sub ? 'O Índice Remissivo já está ligado e com os recuos certos.' : 'Nada a fazer no Índice Remissivo.'}${review}`);
    const parts = [plural(r.linked, 'entrada com páginas ligadas', 'entradas com páginas ligadas')];
    if (r.dashes) parts.push(plural(r.dashes, 'travessão duplo corrigido', 'travessões duplos corrigidos'));
    if (r.levels) parts.push(`${plural(r.main, 'entrada', 'entradas')} e ${plural(r.sub, 'subentrada', 'subentradas')} com recuo${r.unmatched ? ` (${plural(r.unmatched, 'sem correspondência no PDF', 'sem correspondência no PDF')})` : ''}`);
    else parts.push(pages ? 'recuos por fazer: o título do capítulo não está no PDF' : 'recuos por fazer: o livro não tem PDF de impressão');
    return keep(r.html, `Índice Remissivo: ${parts.join('; ')}.${review}`);
}

const LINK_FAIL: Record<string, string> = {
    'entry-paragraph-not-found': 'não encontrei o parágrafo do Índice onde tinhas o cursor.',
    'target-marker-missing': 'o capítulo escolhido não tem marcador de capítulo válido.',
    'target-subtitle-missing': 'o subtítulo escolhido já não existe.',
};

/** Ligar UMA entrada do Índice (ou, com `targetChapterIndex === null`, remover a ligação). */
export function linkIndiceEntry(
    book: Book, pIndex: number, indiceChapterIndex: number, targetChapterIndex: number | null, subIndex?: number, styles?: readonly string[],
): BookEdit {
    if (targetChapterIndex === null) {
        const res = unlinkOneIndiceEntry(book.parts, indiceChapterIndex, pIndex);
        if (!res.ok) return fail('Não foi possível remover a ligação desta entrada.');
        return keep(res.parts.join(''), 'Ligação removida.');
    }
    const { parts, ok, reason } = linkOneIndiceEntry(book.parts, indiceChapterIndex, pIndex, targetChapterIndex, subIndex, styles);
    if (!ok) return fail('Não foi possível ligar esta entrada: ' + (LINK_FAIL[reason ?? ''] ?? 'tenta de novo.'));
    const title = subIndex !== undefined
        ? listSubtitles(book.parts, styles).find(s => s.chapterIndex === targetChapterIndex && s.index === subIndex)?.text
        : book.chapters[targetChapterIndex]?.title;
    return keep(parts.join(''), title ? `Entrada ligada a "${title}".` : 'Entrada ligada.');
}

export type LinkReport = ReturnType<typeof validateLinks>;

/**
 * Corrigir o espaçamento de links no livro inteiro. Reanalisa sempre (mesmo sem nada corrigido):
 * um falso positivo da validação (heurística de texto) pode não ter contrapartida real no fixLinks
 * (DOM), e o painel ficava com os problemas antigos presos. O relatório novo vai ao lado do edit.
 */
export function fixBookLinks(book: Book): { edit: BookEdit; report: LinkReport | null } {
    const { html: fixedHtml, fixed } = fixLinks(book.html);
    const changed = fixed > 0 && fixedHtml !== book.html;
    const report = validateLinks(fixed > 0 ? fixedHtml : book.html);
    const rest = report.issues.length > 0 ? report : null;
    return {
        report: rest,
        edit: changed ? keep(fixedHtml, `${plural(fixed, 'link corrigido', 'links corrigidos')}.`) : info('Nenhum link para corrigir.'),
    };
}

export function generatePageList(book: Book, anchors: PageAnchor[]): BookEdit {
    const { html, inserted, total } = insertPageBreaks(book.html, anchors);
    if (inserted === 0) return info('Nenhuma página do PDF foi encontrada no texto do livro.');
    return keep(html, `Page-list: ${inserted} de ${total} páginas marcadas.`);
}

export const countInBook = (book: Book, find: string): number => countOccurrences(book.html, find);

/** Substitui em todo o livro; `count` é o nº de ocorrências (0 = nada a fazer). */
export function replaceInBook(book: Book, find: string, replaceWith: string): { edit: BookEdit | null; count: number } {
    const { html, count } = replaceOccurrences(book.html, find, replaceWith);
    if (count === 0) return { edit: null, count: 0 };
    return { edit: { html, commit: 'keep' }, count };
}

/** Tira a âncora de um Comment do livro inteiro (o capítulo pode não estar montado no editor). */
export function removeCommentAnchor(book: Book, anchorId: string): BookEdit | null {
    const html = unwrapCommentAnchor(book.html, anchorId);
    return html === book.html ? null : { html, commit: 'keep' };
}

/** Imagem renomeada no servidor: troca a referência no livro inteiro (o ficheiro com o id antigo já não existe). */
export function renameImage(book: Book, oldId: string, newId: string): BookEdit | null {
    const html = renameImageIn(book.html, oldId, newId);
    return html === book.html ? null : { html, commit: 'keep' };
}

/** Imagens a apagar do servidor: tira-as do livro inteiro. */
export function removeImages(book: Book, ids: readonly string[]): BookEdit | null {
    const html = removeImagesIn(book.html, ids);
    return html === book.html ? null : { html, commit: 'keep' };
}

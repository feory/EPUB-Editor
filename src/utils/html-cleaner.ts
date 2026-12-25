/**
 * Centralized HTML cleaning utilities with pre-compiled regex patterns
 * for optimal performance across the application
 */

import { insertChapterMarkers, refreshChapterMarkers, chapterMarkerHtml } from './chapters';
import { isColumnPlaceholder } from './containers';
import { isBreakClass } from './chapter-filler';
import { unwrapSpans } from './unwrap-spans';
import { INDENT_CONTROLLED_CLASSES, SPECIAL_INDENT_CLASSES, TITLE_LIKE_CLASSES, ALINEA_PROTECTED_CLASSES, NO_DROP_CAP_CLASSES } from './editor-classes';

// Procurar/substituir: texto literal, mas as tags de abertura comparam-se pelo que dizem e não por como se escrevem. A caixa de HTML mostra
// `style="text-indent: 1.18em;"` e o livro pode ter `style="text-indent:1.18em"` (ou os atributos noutra ordem): literal dava "sem ocorrências".
const START_TAG = /<[a-z][\w-]*(?:\s+[^\s"'<>/=]+(?:\s*=\s*"[^"]*")?)*\s*\/?>/gi;
const canonicalTag = (tag: string) => {
    const attrs = Array.from(tag.matchAll(/\s([^\s"'<>/=]+)(?:\s*=\s*"([^"]*)")?/g), ([, name, value = '']) =>
        `${name.toLowerCase()}=${name.toLowerCase() === 'style' ? value.split(';').map((d) => d.replace(/\s*:\s*/, ':').trim()).filter(Boolean).join(';') : value}`);
    return `${/^<([\w-]+)/.exec(tag)![1].toLowerCase()} ${attrs.sort().join(' ')}`;
};
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Substitui todas as ocorrências de `find` e diz quantas eram. */
export function replaceOccurrences(haystack: string, find: string, replaceWith: string): { html: string; count: number } {
    if (!find) return { html: haystack, count: 0 };
    const wanted = (find.match(START_TAG) ?? []).map(canonicalTag);
    // o texto entre as tags é literal; cada tag aceita qualquer escrita da mesma tag e confirma-se depois
    const pattern = find.split(START_TAG).map(escapeRegExp).reduce((acc, literal, i) => `${acc}(<${wanted[i - 1].split(' ')[0]}(?=[\\s/>])[^<>]*>)${literal}`);
    let count = 0;
    const html = haystack.replace(new RegExp(pattern, 'g'), (match: string, ...groups: unknown[]) => {
        if (wanted.some((tag, i) => canonicalTag(groups[i] as string) !== tag)) return match;
        count++;
        return replaceWith;
    });
    return { html, count };
}

/**
 * Substitui só no que se lê: o texto e o nome dos capítulos (data-title). O resto das tags (classes, endereços de imagens, nº de página),
 * as entidades (&amp;) e o `[hidden]` ficam — em HTML cru, trocar "legendas" mudava também a classe p-legendas.
 */
export function replaceVisibleText(html: string, find: string, replaceWith: string): { html: string; count: number } {
    let count = 0;
    const swap = (text: string, value: string) => text.split(/(&#?\w+;|\[hidden\])/i).map((piece, i) => {
        if (i % 2) return piece;
        const res = replaceOccurrences(piece, find, value);
        count += res.count;
        return res.html;
    }).join('');
    const out = html.split(/(<(?:"[^"]*"|'[^']*'|[^"'>])*>)/).map((piece, i) => (i % 2
        ? piece.replace(/(\sdata-title=")([^"]*)/, (_m, open: string, title: string) => open + swap(title, replaceWith.replace(/"/g, '&quot;')))
        : swap(piece, replaceWith))).join('');
    return { html: out, count };
}
export const countOccurrences = (haystack: string, needle: string): number => replaceOccurrences(haystack, needle, '').count;

const EMPTY_HEADING_PATTERN = /<h[1-6][^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/h[1-6]>/gi;
const DUPLICATE_HEADING_PATTERN = /<(h[12])[^>]*>([^<]+)<\/\1>\s*<\1[^>]*>\2<\/\1>/gi;

/**
 * Removes empty and duplicate consecutive headings (idempotent).
 * Só ao abrir, importar e exportar: a cada sincronização apagava o título acabado de inserir, ainda por escrever.
 */
function cleanHeadings(html: string): string {
    let cleaned = html;
    for (let i = 0; i < 3; i++) {
        const before = cleaned;
        cleaned = cleaned.replace(EMPTY_HEADING_PATTERN, '');
        cleaned = cleaned.replace(DUPLICATE_HEADING_PATTERN, '<$1>$2</$1>');
        if (before === cleaned) break;
    }
    return cleaned;
}

// Pre-compiled regex patterns (compiled once, reused many times)
const PATTERNS = {
  // Empty content
  emptyParagraphNbsp: /<p(?![^>]*class=)[^>]*>(&nbsp;|\s|&#160;|&#xa0;)+<\/p>/gi,
  emptyParagraph: /<p(?![^>]*class=)[^>]*>\s*<\/p>/gi,
  // Remove bare span tags (no attributes) but keep content: <span>...</span> → ...
  // Does NOT match: <span class="...">, <span style="...">, etc.
  bareSpanTag: /^<span\s*>$/i,

  // Links and spans
  links: /<a\b[^>]*>([\s\S]*?)<\/a>/gi,
  // Matches paragraphs containing red font elements (handles nested spans)
  redFontInParagraph: /<p[^>]*>(?:<span[^>]*>)*<font\s+color=["']?#ff0000["']?[^>]*>((?:(?!<\/p>)[\s\S])*?)<\/font>(?:<\/span>)*<\/p>/gi,
  // Matches paragraphs containing red span elements (handles nested spans)
  // Uses greedy matching for outer spans and lazy for content capture
  redSpanInParagraph: /<p[^>]*>(?:<span[^>]*>)*<span[^>]*style="[^"]*color:\s*(?:#ff0000|rgb\(255,\s*0,\s*0\))[^"]*"[^>]*>((?:(?!<\/p>)[\s\S])*?)<\/span>(?:<\/span>)*<\/p>/gi,
  grayFont: /<font\s+color=["']?#231f20["']?[^>]*>([\s\S]*?)<\/font>/gi,
  graySpan: /^<span\s+style="[^"]*color:\s*(?:#231f20|rgb\(35,\s*31,\s*32\))[^"]*">$/i,

  // Superscript spacing
  supLeadingSpace: /<sup>\s+/gi,
  supTrailingSpace: /\s+<\/sup>/gi,

  // Grammar highlights (for editor)
  grammarHighlight: /^<span[^>]*class=["']grammar-error-highlight["'][^>]*>$/i,

  // Comment anchors (editor-only, ver comments.js) — nunca exportados para o EPUB
  commentAnchor: /^<span[^>]*class=["'][^"']*\bcomment-anchor\b[^"']*["'][^>]*>$/i,

  // List items formatted as paragraphs (alíneas)
  // Matches: <p>a) text</p>, <p>1) text</p>, <p>i) text</p>, e também o marcador envolvido
  // numa tag inline (ex. <p><strong>a) </strong>… do IDML quando o estilo do parágrafo é Bold).
  alineaParagraph: /<p>(\s*)(<(?:strong|b|em|i)>\s*)?([a-z]|[0-9]+|[ivxlcdm]+)\)/gi,
  // First items of list groups (need extra spacing)
  alineaFirst: /<p>(\s*)(<(?:strong|b|em|i)>\s*)?(a|1|i)\)/gi,
} as const;

/**
 * Main HTML cleaning function - applies all transformations in optimized order
 * @param html - Raw HTML string to clean
 * @param options - Optional configuration for specific cleaners
 * @returns Cleaned HTML string
 */
export function cleanHtml(html: string, options: CleanHtmlOptions = {}): string {
  const {
    removeEmptyParagraphs = true,
    removeEmptySpans = true,
    removeLinks = true,
    convertRedSpansToFootnotes = true,
    removeGraySpans = true,
    fixSupSpacing = true,
    removeGrammarHighlights = false, // Only for editor
    removeCommentAnchors = false, // Only for EPUB export
    addAlineaClass = true,
  } = options;

  let cleaned = html;

  // Single pass for all replacements (order matters for some transformations)
  if (removeGrammarHighlights) {
    cleaned = unwrapSpans(cleaned, (tag) => PATTERNS.grammarHighlight.test(tag));
  }

  if (removeCommentAnchors) {
    cleaned = unwrapSpans(cleaned, (tag) => PATTERNS.commentAnchor.test(tag));
  }

  if (removeEmptyParagraphs) {
    cleaned = cleaned.replace(PATTERNS.emptyParagraphNbsp, '');
    cleaned = cleaned.replace(PATTERNS.emptyParagraph, '');
  }

  if (removeEmptySpans) {
    // Remove bare span tags (no attributes) but keep their content
    cleaned = unwrapSpans(cleaned, (tag) => PATTERNS.bareSpanTag.test(tag));
  }

  if (removeLinks) {
    cleaned = cleaned.replace(PATTERNS.links, '$1');
  }

  if (convertRedSpansToFootnotes) {
    cleaned = cleaned.replace(PATTERNS.redFontInParagraph, '<p class="footnote">$1</p>');
    cleaned = cleaned.replace(PATTERNS.redSpanInParagraph, (_m, inner: string) => {
      // o último </span> pode ser de um span de dentro (versaletes no fim da nota): repõe-se
      const missing = (inner.match(/<span\b/gi)?.length ?? 0) - (inner.match(/<\/span>/gi)?.length ?? 0);
      return `<p class="footnote">${inner}${'</span>'.repeat(Math.max(0, missing))}</p>`;
    });
  }

  if (removeGraySpans) {
    cleaned = cleaned.replace(PATTERNS.grayFont, '$1');
    cleaned = unwrapSpans(cleaned, (tag) => PATTERNS.graySpan.test(tag));
  }

  if (fixSupSpacing) {
    cleaned = cleaned.replace(PATTERNS.supLeadingSpace, '<sup>');
    cleaned = cleaned.replace(PATTERNS.supTrailingSpace, '</sup>');
  }

  if (addAlineaClass) {
    // First, add p-top to first items (a, 1, i)
    cleaned = cleaned.replace(PATTERNS.alineaFirst, '<p class="alinea p-non-indent p-top">$1$2$3)');
    // Then add alinea class to remaining list items
    cleaned = cleaned.replace(PATTERNS.alineaParagraph, '<p class="alinea p-non-indent">$1$2$3)');
  }

  // Remove ALL bare spans (no attributes) inside footnote paragraphs.
  // Uses a callback to process each paragraph independently so nested spans
  // and spans mixed with other content are all handled correctly.
  cleaned = cleaned.replace(
    /<p([^>]*class="[^"]*footnote[^"]*"[^>]*)>([\s\S]*?)<\/p>/gi,
    (_match, attrs: string, content: string) => `<p${attrs}>${unwrapSpans(content, (tag) => PATTERNS.bareSpanTag.test(tag))}</p>`
  );

  return cleaned;
}

/**
 * Options for HTML cleaning
 */
export interface CleanHtmlOptions {
  removeEmptyParagraphs?: boolean;
  removeEmptySpans?: boolean;
  removeLinks?: boolean;
  convertRedSpansToFootnotes?: boolean;
  removeGraySpans?: boolean;
  fixSupSpacing?: boolean;
  removeGrammarHighlights?: boolean;
  removeCommentAnchors?: boolean;
  addAlineaClass?: boolean;
}

/**
 * Clean HTML for EPUB export (includes all transformations)
 */
export function cleanEpubHtml(html: string): string {
  return cleanHtml(cleanHeadings(html), {
    removeEmptyParagraphs: true,
    removeEmptySpans: true,
    removeLinks: true,
    convertRedSpansToFootnotes: true,
    removeGraySpans: true,
    fixSupSpacing: true,
    removeCommentAnchors: true,
    addAlineaClass: true,
  });
}

// Normaliza recuo pendente inline (IDML): `<p style="margin-left:M;text-indent:-T">`.
//  - net (M + text-indent) == 0  → remove o recuo (ex.: 0.71/-0.71 → sem estilo);
//  - net != 0 (recuo pendente real, ex.: 1.42/-0.71) → `margin-left:2.15em` (sem text-indent).
// Só toca em text-indent NEGATIVO em `em` (o que o importador IDML emite). Preserva outras
// props; idempotente (após normalizar não há text-indent negativo).
const HANGING_MARGIN = 'margin-left:2.15em';
export function collapseHangingIndents(html: string): string {
  if (!/text-indent\s*:\s*-/.test(html)) return html; // nada a normalizar
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.body.querySelectorAll('[style*="text-indent"]').forEach((el) => {
    const st = el.getAttribute('style') || '';
    const ti = /text-indent\s*:\s*(-[\d.]+)em/i.exec(st);
    if (!ti) return; // só hanging (text-indent negativo em em)
    const ml = /margin-left\s*:\s*(-?[\d.]+)em/i.exec(st);
    const eff = (ml ? parseFloat(ml[1]) : 0) + parseFloat(ti[1]); // ti negativo → posição da 1ª linha
    let rest = st.replace(/margin-left\s*:[^;]*;?/i, '').replace(/text-indent\s*:[^;]*;?/i, '');
    rest = rest.replace(/\s*;\s*;\s*/g, ';').replace(/^\s*;|;\s*$/g, '').trim();
    const parts: string[] = [];
    if (Math.abs(eff) > 0.005) parts.push(HANGING_MARGIN); // net != 0 → recuo fixo 1.55em
    if (rest) parts.push(rest);
    if (parts.length) el.setAttribute('style', parts.join(';'));
    else el.removeAttribute('style');
  });
  return doc.body.innerHTML;
}

// Livros gravados com o destaque temporário preso (`highlight-pulse`, antes de passar a `data-mce-pulse`).
const stripStalePulse = (html: string): string =>
  html.replace(/\sclass="\s*highlight-pulse\s*"/g, '').replace(/(class="[^"]*?)\s*\bhighlight-pulse\b/g, '$1');

/**
 * Clean HTML from editor (includes grammar highlight removal)
 */
export function cleanEditorHtml(html: string): string {
  return insertChapterMarkers(convertFullyStyledParas(cleanHtml(refreshChapterMarkers(cleanHeadings(collapseHangingIndents(stripStalePulse(html)))), {
    removeEmptyParagraphs: true,
    removeEmptySpans: true,
    removeLinks: true,
    convertRedSpansToFootnotes: true,
    removeGraySpans: true,
    fixSupSpacing: true,
    removeGrammarHighlights: true,
    addAlineaClass: true,
  })));
}

export interface ImportOptions {
  indentAllParagraphs: boolean;
  topOnBoldParagraphs: boolean;
  noIndentAfterBold: boolean;
  topAfterBoldTop?: boolean;
  wrapBoldWithNext: boolean;
  convertListsToDialogue: boolean;
  detectParagraphSpacing?: boolean; // IDML: SpaceBefore/SpaceAfter → p-top/p-bottom
}

// INDENT_CONTROLLED / SPECIAL_INDENT / TITLE_LIKE / ALINEA_PROTECTED: traços em editor-classes.ts.

// True when every non-whitespace text node sits inside one of `tags` (ex. STRONG/B).
function isFullyWrapped(p: HTMLParagraphElement, tags: string[]): boolean {
  const doc = p.ownerDocument;
  const walker = doc.createTreeWalker(p, NodeFilter.SHOW_TEXT);
  let hasText = false;
  let node: Node | null;
  while ((node = walker.nextNode())) {
    if (!(node.textContent || '').trim()) continue;
    hasText = true;
    let el = node.parentElement;
    let wrapped = false;
    while (el && el !== p) {
      if (tags.includes(el.tagName)) { wrapped = true; break; }
      el = el.parentElement;
    }
    if (!wrapped) return false;
  }
  return hasText;
}

// True when every non-whitespace text node sits inside <strong>/<b>
function isFullyBoldParagraph(p: HTMLParagraphElement): boolean {
  return isFullyWrapped(p, ['STRONG', 'B']);
}

// True when every non-whitespace text node sits inside <em>/<i>
function isFullyItalicParagraph(p: HTMLParagraphElement): boolean {
  return isFullyWrapped(p, ['EM', 'I']);
}

// Parágrafo TODO a negrito/itálico → estilo de parágrafo (p-bold/p-italic/p-bold-italic),
// removendo as tags inline <strong>/<em> (mantém <sup> e restante). Sem mudança visual,
// só markup mais limpo e editável como estilo. Corre em todos os imports (cleanEditorHtml).
function convertFullyStyledParas(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const SKIP = ['p-bold', 'p-italic', 'p-bold-italic', 'footnote'];
  const unwrap = (p: HTMLElement, tags: string[]) => {
    for (const el of Array.from(p.querySelectorAll(tags.join(',')))) {
      while (el.firstChild) el.parentNode!.insertBefore(el.firstChild, el);
      el.remove();
    }
  };
  for (const p of Array.from(doc.body.querySelectorAll('p')) as HTMLParagraphElement[]) {
    if (SKIP.some(c => p.classList.contains(c))) continue;
    const bold = isFullyBoldParagraph(p);
    const italic = isFullyItalicParagraph(p);
    if (bold && italic) { p.classList.add('p-bold-italic'); unwrap(p, ['strong', 'b', 'em', 'i']); }
    else if (bold) { p.classList.add('p-bold'); unwrap(p, ['strong', 'b']); }
    else if (italic) { p.classList.add('p-italic'); unwrap(p, ['em', 'i']); }
    // Negrito = título/rótulo → nunca recolhido de 1ª linha (sem p.p-indent.p-bold)
    if (bold) p.classList.remove('p-indent');
  }
  return doc.body.innerHTML;
}

/**
 * Apply user-selected import options to imported HTML
 */
export function applyImportOptions(html: string, options: ImportOptions): string {
  if (!options.indentAllParagraphs && !options.topOnBoldParagraphs && !options.noIndentAfterBold && !options.topAfterBoldTop && !options.wrapBoldWithNext) return html;

  const doc = new DOMParser().parseFromString(html, 'text/html');
  const paragraphs = Array.from(doc.body.querySelectorAll('p'));
  const needsBold = options.topOnBoldParagraphs || options.noIndentAfterBold || options.wrapBoldWithNext;
  const boldParagraphs = needsBold ? new Set(paragraphs.filter(isFullyBoldParagraph)) : new Set<HTMLParagraphElement>();
  const italicParagraphs = options.noIndentAfterBold ? new Set(paragraphs.filter(isFullyItalicParagraph)) : new Set<HTMLParagraphElement>();

  // Negrito = negrito inline (isFullyBoldParagraph) OU estilo de parágrafo p-bold
  // (negrito via classe, vindo do mapeamento de estilos Word — sem <strong> inline).
  const isBoldPara = (el: Element) =>
    boldParagraphs.has(el as HTMLParagraphElement) || el.classList.contains('p-bold');

  paragraphs.forEach((p) => {
    if (isBreakClass(p.className)) return; // structural marker — never indented
    const prev = p.previousElementSibling;
    // Itálico (inline ou classe p-italic) conta como título/rótulo tal como o negrito.
    const isItalicPara = (el: Element) => italicParagraphs.has(el as HTMLParagraphElement) || el.classList.contains('p-italic') || el.classList.contains('p-bold-italic');
    const afterBold = options.noIndentAfterBold && prev?.tagName === 'P' && (isBoldPara(prev) || isItalicPara(prev));
    // isBoldPara (não só o set) → apanha também os já convertidos em classe p-bold pelo cleanEditorHtml
    const boldTop = options.topOnBoldParagraphs && !p.classList.contains('footnote') && isBoldPara(p);

    if (boldTop) {
      p.classList.add('p-top');
    }
    const hasSpecialIndent = SPECIAL_INDENT_CLASSES.some((cls) => p.classList.contains(cls));
    if ((afterBold || boldTop) && !hasSpecialIndent) {
      // Força sem indentação, sobrepondo-se a um p-indent já aplicado (ex. do firstLine no import docx)
      p.classList.remove('p-indent');
      p.classList.add('p-non-indent');
    } else if (options.indentAllParagraphs && !INDENT_CONTROLLED_CLASSES.some((cls) => p.classList.contains(cls))) {
      p.classList.add('p-indent');
    }

    // "p-bold/p-uppercase/p-italic p-top" (título/rótulo com espaço acima) → o parágrafo
    // seguinte herda o mesmo espaço, se ainda não tiver — evita o corpo colar-se logo a
    // seguir ao título, seja negrito, maiúsculas ou itálico.
    const isTitleLikePara = TITLE_LIKE_CLASSES.some((cls) => p.classList.contains(cls));
    if (options.topAfterBoldTop && isTitleLikePara && p.classList.contains('p-top')) {
      const next = p.nextElementSibling;
      if (next?.tagName === 'P' && !isBreakClass(next.className) && !next.classList.contains('footnote') && !next.classList.contains('p-top')) {
        next.classList.add('p-top');
      }
    }
  });

  // Agrupar elementos consecutivos num <div class="noBreak"> (evita quebra de página no meio)
  if (options.wrapBoldWithNext) {
    const inNoBreak = (el: Element | null) => !!el?.parentElement?.classList.contains('noBreak');
    const hasImage = (el: Element | null) => !!el && (el.tagName === 'IMG' || !!el.querySelector('img'));
    const wrapGroup = (els: Element[]) => {
      if (els.some((e) => inNoBreak(e))) return;
      const wrapper = doc.createElement('div');
      wrapper.className = 'noBreak';
      els[0].before(wrapper);
      wrapper.append(...els);
    };

    // (a) Legenda (Gráfico/Tabela/Figura) + imagem seguinte [+ parágrafo "Fonte:"]
    //     reusa o snapshot `paragraphs` (sem <p> novos desde a recolha; guard inNoBreak trata o reparenting)
    for (const p of paragraphs) {
      if (inNoBreak(p)) continue;
      if (!/^\s*(gr[áa]fico|tabela|figura)\b/i.test(p.textContent || '')) continue;
      const img = p.nextElementSibling;
      if (!hasImage(img)) continue;
      const group = [p, img as Element];
      const src = (img as Element).nextElementSibling;
      if (src && /^\s*fonte\s*:/i.test(src.textContent || '')) group.push(src);
      wrapGroup(group);
    }

    // (b) Título h3/h4 + elemento seguinte (evita título órfão no fim da página)
    for (const h of Array.from(doc.body.querySelectorAll('h3, h4'))) {
      if (inNoBreak(h)) continue;
      const next = h.nextElementSibling;
      if (next?.tagName !== 'P') continue;
      wrapGroup([h, next]);
    }

    // (c) Corrida de parágrafos negrito/itálico (inline OU classe p-bold/p-italic/p-bold-italic,
    //     ex. "p-bold p-top") + o parágrafo normal a seguir → todos no mesmo noBreak.
    const isBoldP = (el: Element | null) =>
      el?.tagName === 'P' && (isBoldPara(el) || el.classList.contains('p-italic') || el.classList.contains('p-bold-italic')) && !el.classList.contains('footnote');
    for (const p of paragraphs) {
      if (!isBoldP(p) || inNoBreak(p)) continue;
      const group: Element[] = [p];
      let sib = p.nextElementSibling;
      while (isBoldP(sib)) {
        group.push(sib as Element);
        sib = (sib as Element).nextElementSibling;
      }
      // Marcadores vazios entre o negrito/itálico e o corpo (ex. <p class="chapter-anchor"> da
      // ligação de Índice) não contam como "parágrafo seguinte" — saltar até ao 1º com texto.
      while (sib?.tagName === 'P' && !(sib.textContent ?? '').trim()) {
        group.push(sib);
        sib = sib.nextElementSibling;
      }
      if (sib?.tagName === 'P') group.push(sib); // parágrafo normal a seguir
      if (group.length < 2) continue;
      wrapGroup(group);
    }
  }
  return doc.body.innerHTML;
}

/**
 * Convert top-level bullet lists into dialogue paragraphs (— text).
 * Same rule as the docx import pass, runnable on editor content at any time.
 */
export function convertListsToDialogue(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  Array.from(doc.querySelectorAll('ul'))
    .filter((ul) => !ul.parentElement?.closest('ul'))
    .forEach((topUl) => {
      const parent = topUl.parentNode;
      if (!parent) { topUl.remove(); return; }
      topUl.querySelectorAll('li').forEach((li) => {
        const clone = li.cloneNode(true) as Element;
        clone.querySelectorAll('ul, ol').forEach((n) => n.remove());
        const trimmed = clone.innerHTML.trim();
        if (!trimmed) return;
        const p = doc.createElement('p');
        p.innerHTML = '— ' + trimmed;
        parent.insertBefore(p, topUl);
      });
      parent.removeChild(topUl);
    });
  return doc.body.innerHTML;
}

/**
 * Prepend a "Ficha Técnica" untitled chapter to imported content.
 * Everything before the first heading belongs to it and gets small text (p-small) without indentation.
 */
export function prependFichaTecnica(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const styleFichaParagraph = (p: Element) => {
    p.classList.add('p-small');
    p.classList.remove('p-indent');
    p.classList.add('p-non-indent');
  };
  for (const el of Array.from(doc.body.children)) {
    if (el.tagName === 'H1' || el.tagName === 'H2') break;
    if (el.tagName === 'P') styleFichaParagraph(el);
    else if (el.tagName === 'DIV') el.querySelectorAll('p').forEach(styleFichaParagraph);
  }
  // Já abre com uma quebra de capítulo (ex. IDML: Frontespício + Ficha Técnica próprios) → não duplicar.
  if (doc.body.firstElementChild?.classList.contains('chapter-break')) return doc.body.innerHTML;
  return chapterMarkerHtml(null, 'Ficha Técnica') + doc.body.innerHTML;
}

// Fala de diálogo ("— texto…", ver convertListsToDialogue): CSS ::first-letter não funde
// travessão (Unicode Pd) com a letra seguinte, por isso este caso usa span.drop-cap explícito
// a envolver "— L" em vez de p.drop-cap::first-letter.
const DIALOGUE_DASH_PATTERN = /^(—\s*)([^\s—])/;

/**
 * Aplica 'drop-cap' ao primeiro parágrafo real do corpo de um capítulo (part do split),
 * saltando footnote/alinea/epígrafe(p-quote,p-center)/Ficha Técnica/vazios.
 * Idempotente: se já tem, devolve status 'already' sem alterar o HTML.
 */
export function applyDropCapToFirstParagraph(part: string): { part: string; status: 'applied' | 'already' | 'none' } {
  const doc = new DOMParser().parseFromString(part, 'text/html');
  const heading = doc.body.querySelector(':scope > h1, :scope > h2');
  if (!heading) return { part, status: 'none' }; // quebra sem título (Ficha Técnica etc.)

  for (let el = heading.nextElementSibling; el; el = el.nextElementSibling) {
    if (el.tagName !== 'P') continue;
    const cls = el.classList;
    if (NO_DROP_CAP_CLASSES.some((c) => cls.contains(c))) continue;
    if (cls.contains('p-small') && cls.contains('p-non-indent')) continue;
    if ((el.textContent || '').trim() === '') continue;

    const firstEl = el.firstElementChild;
    if (cls.contains('drop-cap') || (firstEl?.tagName === 'SPAN' && firstEl.classList.contains('drop-cap'))) {
      return { part, status: 'already' };
    }

    const firstChild = el.firstChild;
    if (firstChild?.nodeType === Node.TEXT_NODE) {
      const text = firstChild.textContent || '';
      const m = text.match(DIALOGUE_DASH_PATTERN);
      if (m) {
        const span = doc.createElement('span');
        span.className = 'drop-cap';
        span.textContent = '—' + m[2]; // sem o espaço de m[1] — ao tamanho 2.5em ficava um vão enorme
        firstChild.textContent = text.slice(m[0].length);
        el.insertBefore(span, firstChild);
        return { part: doc.body.innerHTML, status: 'applied' };
      }
    }

    cls.add('drop-cap');
    return { part: doc.body.innerHTML, status: 'applied' };
  }
  return { part, status: 'none' };
}

/**
 * DOM-based cleaning for TinyMCE SetContent event
 * More efficient than regex for DOM manipulation
 */
export function cleanEditorDOM(body: HTMLElement): void {
  // Remove empty paragraphs with nbsp, but preserve paragraphs containing media elements
  const emptyParas = body.querySelectorAll('p');
  emptyParas.forEach((p: HTMLParagraphElement) => {
    if (p.className.trim() !== '') return;
    if (p.querySelector('img, hr, figure, table, video, audio, iframe')) return;
    // Placeholder logo a seguir a um capítulo sem título (marcador chapter-break plano,
    // sem heading a seguir) — mantém, é onde o utilizador vai escrever o conteúdo.
    const prev = p.previousElementSibling;
    if (prev && isBreakClass(prev.className)) return;
    // Único parágrafo de uma coluna (bloco .grid): sem ele a coluna deixa de ser editável.
    if (isColumnPlaceholder(p)) return;
    const text = p.textContent || '';
    const html = p.innerHTML || '';
    if (text.trim() === '' || /^(&nbsp;|\s|&#160;|&#xa0;)+$/.test(html.trim())) {
      p.remove();
    }
  });

  // Remove bare span tags (no attributes or only empty attributes) but keep their content
  const allSpans = body.querySelectorAll('span');
  allSpans.forEach((span: HTMLSpanElement) => {
    // Check if span has no attributes or only empty attributes (class="", style="", etc.)
    const hasOnlyEmptyAttrs = Array.from(span.attributes).every(attr => 
      attr.value.trim() === ''
    );
    // Only remove spans without any attributes or with only empty attributes
    if (span.attributes.length === 0 || hasOnlyEmptyAttrs) {
      const parent = span.parentNode;
      if (parent) {
        while (span.firstChild) {
          parent.insertBefore(span.firstChild, span);
        }
        parent.removeChild(span);
      }
    }
  });

  // Remove all links but keep content
  const links = body.querySelectorAll('a');
  links.forEach((link: HTMLAnchorElement) => {
    const parent = link.parentNode;
    if (parent) {
      while (link.firstChild) {
        parent.insertBefore(link.firstChild, link);
      }
      parent.removeChild(link);
    }
  });

  // Convert red spans to footnotes
  const paragraphs = body.querySelectorAll('p');
  paragraphs.forEach((p: HTMLParagraphElement) => {
    const redSpan = p.querySelector('span[style*="color"][style*="#ff0000"], span[style*="color"][style*="rgb(255, 0, 0)"]');
    if (!redSpan) return;

    // Check if paragraph contains only the red content (directly or nested in spans)
    // Get all text content to verify it's all from the red span
    const allText = p.textContent || '';
    const redText = redSpan.textContent || '';
    
    // Check if all paragraph content comes from the red span
    const hasOnlyRedContent = allText.trim() === redText.trim();
    
    // Also check if the red span's parent chain within the paragraph is only spans
    let parent = redSpan.parentElement;
    let onlySpansInPath = true;
    while (parent && parent !== p) {
      if (parent.tagName !== 'SPAN') {
        onlySpansInPath = false;
        break;
      }
      parent = parent.parentElement;
    }

    if (hasOnlyRedContent && onlySpansInPath) {
      p.classList.add('footnote');
      // Move red span's content before the red span itself
      while (redSpan.firstChild) {
        redSpan.parentElement!.insertBefore(redSpan.firstChild, redSpan);
      }
      redSpan.remove();
      // Remove any now-empty wrapper spans
      const emptySpans = p.querySelectorAll('span:empty');
      emptySpans.forEach((span: Element) => span.remove());
    }
  });

  // Remove dark gray spans but keep content
  const graySpans = body.querySelectorAll('span[style*="color"][style*="#231f20"], span[style*="color"][style*="rgb(35, 31, 32)"]');
  graySpans.forEach((span: Element) => {
    const parent = span.parentNode;
    if (parent) {
      while (span.firstChild) {
        parent.insertBefore(span.firstChild, span);
      }
      parent.removeChild(span);
    }
  });

  // Remove spaces inside <sup> tags
  const supTags = body.querySelectorAll('sup');
  supTags.forEach((sup: HTMLElement) => {
    if (sup.firstChild && sup.firstChild.nodeType === Node.TEXT_NODE) {
      sup.firstChild.textContent = (sup.firstChild.textContent || '').trim();
    }
  });

  // Add alinea class to list-like paragraphs
  // Estilos de parágrafo explícitos (vindos do mapeamento de estilos no import) ganham
  // prioridade: se o <p> já tem um destes, NÃO se auto-deteta alínea (a escolha do utilizador vence).
  const allParagraphs = body.querySelectorAll('p');
  allParagraphs.forEach((p: HTMLParagraphElement) => {
    const text = (p.textContent || '').trim();
    // Match patterns like: a), b), 1), 2), i), ii), etc.
    const alineaPattern = /^([a-z]|[0-9]+|[ivxlcdm]+)\)/i;
    const firstItemPattern = /^(a|1|i)\)/i;

    if (ALINEA_PROTECTED_CLASSES.some(c => p.classList.contains(c))) return; // estilo mapeado vence
    if (alineaPattern.test(text) && !p.classList.contains('alinea')) {
      p.classList.add('alinea');
      p.classList.add('p-non-indent');
      // Add p-top to first items (a, 1, i)
      if (firstItemPattern.test(text)) {
        p.classList.add('p-top');
      }
    }
  });

  // Remove ALL bare spans (no attributes) inside footnote paragraphs.
  // Processes deepest spans first so nested unwrapping is correct in one pass.
  const footnoteParagraphs = body.querySelectorAll('p.footnote');
  footnoteParagraphs.forEach((p: Element) => {
    // querySelectorAll returns in document order (shallowest first).
    // Reversing ensures inner spans are removed before outer ones.
    const bareSpans = Array.from(p.querySelectorAll('span'))
      .filter(s => s.attributes.length === 0)
      .reverse();
    bareSpans.forEach(span => {
      const parent = span.parentNode;
      if (!parent) return;
      while (span.firstChild) parent.insertBefore(span.firstChild, span);
      parent.removeChild(span);
    });
  });
}

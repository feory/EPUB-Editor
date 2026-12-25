/**
 * Notas de rodapé: modelo da app ↔ EPUB semântico.
 *
 * Modelo do editor (o que todos os importadores produzem e o cleanEditorHtml deixa passar):
 *   ref no corpo:  <sup>N</sup>            definição:  <p id="footnote-N" class="footnote"><sup>N</sup> texto</p>
 * Export (linkFootnotes): ref → <sup><a epub:type="noteref" role="doc-noteref">, definição → <aside epub:type="footnote"
 * role="doc-footnote"> com backlink. É a operação inversa de reverseFootnotes (import/epub-importer.ts).
 */

import { isExponent } from './read-notes';

// Aceita classe combinada (ex. "p-small footnote"), não só class="footnote" exato.
const FOOTNOTE_P_RE = /^<p\b[^>]*\bclass="[^"]*\bfootnote\b[^"]*"/;

/** `offset` está dentro do parágrafo de uma nota? Vê o parágrafo ABERTO nesse ponto: uma nota já fechada mesmo antes não conta. */
function insideNote(html: string, offset: number): boolean {
  // Só o texto desde o último </p>: um lastIndexOf('<p>') no livro inteiro ia até ao início (quase todos os <p> têm classe).
  const tail = html.slice(html.lastIndexOf('</p>', offset) + 1, offset);
  const open = Math.max(tail.lastIndexOf('<p '), tail.lastIndexOf('<p>'));
  return open >= 0 && FOOTNOTE_P_RE.test(tail.slice(open));
}

export function linkFootnotes(html: string, idPrefix: string = ''): string {
  // id antes OU depois da classe (o TinyMCE normaliza a ordem, os importadores não).
  const footnoteDefPattern = /<p(?: id="[^"]*")? class="[^"]*\bfootnote\b[^"]*"(?: id="[^"]*")?>(\s*(?:<a[^>]*>)?\s*\(?\s*<sup>(\d+|\*+)<\/sup>\)?(?:<\/a>)?.*?)\s*<\/p>/gs;
  const matches = Array.from(html.matchAll(footnoteDefPattern));
  if (matches.length === 0) return html;

  const footnoteDefs = matches.map((match, idx) => ({
    innerContent: match[1],
    marker: match[2],
    fnId: `fn-${idPrefix}${idx + 1}`,
    refId: `fnref-${idPrefix}${idx + 1}`,
    refFound: false,
  }));

  // Group by marker, maintaining insertion order within each group
  const byMarker = new Map<string, typeof footnoteDefs>();
  footnoteDefs.forEach(fn => {
    if (!byMarker.has(fn.marker)) byMarker.set(fn.marker, []);
    byMarker.get(fn.marker)!.push(fn);
  });

  // Nth bare <sup>marker</sup> → Nth def with that marker. Uma só passagem: uma por nota bloqueava a página em livros com centenas.
  const linked = html.replace(/<sup>(\d+|\*+)<\/sup>(?!<\/a>)/g, (match, marker: string, offset: number) => {
    const fn = byMarker.get(marker)?.[0];
    if (!fn) return match;
    if (insideNote(html, offset) || isExponent(html.slice(Math.max(0, offset - 120), offset), marker)) return match; // dentro de uma nota, ou um expoente (10<sup>12</sup>)
    byMarker.get(marker)!.shift();
    fn.refFound = true;
    return `<sup id="${fn.refId}"><a epub:type="noteref" role="doc-noteref" href="#${fn.fnId}">${marker}</a></sup>`;
  });

  // Convert <p class="footnote"> → <aside>; backlink only when body ref was matched. As definições não mudaram acima: vêm pela mesma ordem.
  let next = 0;
  return linked.replace(footnoteDefPattern, () => {
    const fn = footnoteDefs[next++];
    const contentWithoutMarker = fn.innerContent
      .replace(/^\s*(?:<a[^>]*>)?\s*\(?\s*<sup>(?:\d+|\*+)<\/sup>\)?\s*(?:<\/a>)?\s*/, '')
      .trim();
    const backlinkHtml = fn.refFound
      ? `<sup><a href="#${fn.refId}" role="doc-backlink">${fn.marker}</a></sup> `
      : `<sup>${fn.marker}</sup> `;
    const asideContent = `<p>${backlinkHtml}${contentWithoutMarker}</p>`;
    return `<aside id="${fn.fnId}" epub:type="footnote" role="doc-footnote" class="footnote">${asideContent}</aside>`;
  });
}

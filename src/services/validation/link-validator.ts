export interface LinkIssue {
  type: 'broken-url' | 'spaced-href';
  message: string;
  url: string;
  context: string;
}

export interface LinkReport {
  issues: LinkIssue[];
  totalLinks: number;
}

function decodeSpaces(s: string): string {
  // Espaços não-quebráveis (entidade ou carácter cru) contam como espaço — a
  // extração PDF mete frequentemente NBSP entre os caracteres do URL.
  return s.replace(/&nbsp;|&#160;|&#xa0;|\u00a0/gi, ' ').replace(/&amp;/gi, '&');
}

const URL_CHAR = /[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]/;
// Espaço "partidor" de URL: normal OU não-quebrável (a extração PDF usa ambos).
const isUrlSpace = (c: string) => c === ' ' || c === '\u00a0';
// Caracteres estruturais de URL: um espaço junto a um destes pode ser uma quebra INTERNA do URL ("ab_ channel", "http :").
const STRUCT = new Set([':', '/', '?', '=', '&', '#', '_', '@', '%', '-']);

// Palavras que seguem um URL numa citação ("… consultado em"): nunca são a continuação dele.
const AFTER_URL = /^(?:e|ou|e\/ou|de|do|da|em|no|na|ver|vd|cf|visto|acess\w*|acedid\w*|consult\w*|dispon\w*|[úu]ltim\w*)$/i;
const DATE = /^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/;
const CLITIC = /^[a-z]+-(?:se|me|te|o|a|os|as|lo|la|los|las|no|na|lhe|lhes)$/i;
// Domínios e extensões: o que pode vir sozinho depois de "www.a." ou "doc.".
const DOT_PART = /^(?:com|org|net|gov|edu|jus|leg|mil|int|info|pt|br|eu|uk|es|fr|it|us|html?|pdf|php|aspx?|jspx?|docx?|xlsx?|cfm)$/i;
const HAS_URL_SIGN = /[/?=&#_%:@]|-|\.[a-z0-9]/i;

/** O texto a seguir ao espaço (`rest`) continua o URL lido até aqui (`url`)? Em dúvida, não: colar uma palavra ao endereço estraga-o. */
function continuesUrl(url: string, rest: string): boolean {
  const token = rest.match(/^[A-Za-z0-9\-._~:/?#@!$&'*+,;=%]+/)?.[0].replace(/[.,;:!'*]+$/, '') ?? '';
  const word = token.replace(/^[^A-Za-z0-9]+/, ''); // sem o sinal da frente ("?path", ".com", "//www")
  if (/^https?:?\/{0,2}$/i.test(url)) return /^:?\/*(?:www$|(?:[\w-]+\.)+\w)/i.test(token) || /^:?\/\/?$/.test(token); // "http:// www.a.pt", "https: //…"
  if (!word || AFTER_URL.test(word) || DATE.test(word) || CLITIC.test(word) || /^(?:https?:|www\.)/i.test(word)) return false;
  if (STRUCT.has(token[0]) || token[0] === '.') return true;
  switch (url[url.length - 1]) {
    case '.': return /^[\w-]+\. ?(?:com|org|net|gov|pt|br|eu)\b/.test(rest) || /^www\.$/i.test(url.replace(/^https?:\/\//i, '')) || DOT_PART.test(token) || HAS_URL_SIGN.test(token);
    case '/': return HAS_URL_SIGN.test(token);
    case ':': return /\d{4}|:/.test(token);
    default: return STRUCT.has(url[url.length - 1]); // "_", "-", "=", "&", "?", "%", "#": um URL não costuma acabar aqui
  }
}

/**
 * Varre um URL a partir de `start` (que aponta para "http"/"www"), consumindo
 * caracteres de URL e tolerando espaços INTERNOS (quebras de extração PDF, ver
 * `continuesUrl`). Devolve o fim e se houve espaço interno.
 */
function scanUrl(text: string, start: number): { end: number; hadSpace: boolean } {
  let i = start;
  let hadSpace = false;
  while (i < text.length) {
    while (i < text.length && URL_CHAR.test(text[i])) i++;
    if (!isUrlSpace(text[i]) || isUrlSpace(text[i + 1])) break; // fim, ou 2+ espaços = fronteira real
    if (!continuesUrl(text.slice(start, i).replace(/\s+/g, ''), text.slice(i + 1, i + 200))) break;
    hadSpace = true;
    i += 1; // saltar o espaço interno
  }
  return { end: i, hadSpace };
}

// Regiões de URL partido (com espaço interno) num texto plano. [start, end).
function brokenUrlRanges(text: string): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = [];
  const startRe = /\b(?:https?|www)/gi;
  let s: RegExpExecArray | null;
  while ((s = startRe.exec(text)) !== null) {
    const { end, hadSpace } = scanUrl(text, s.index);
    startRe.lastIndex = Math.max(end, s.index + 1);
    if (hadSpace) ranges.push({ start: s.index, end });
  }
  return ranges;
}

/**
 * Valida os links do miolo. Deteta:
 * - <a href="..."> cujo endereço contém espaços (link partido)
 * - URLs no texto visível partidos por espaços (esquema, host OU query/path)
 * O `context` é uma fatia VERBATIM do texto para o scrollToContent do editor
 * localizar e assinalar o local.
 */
export function validateLinks(html: string): LinkReport {
  const issues: LinkIssue[] = [];

  // (1) href com espaços (link já formado mas com endereço partido)
  let totalAnchors = 0;
  const hrefRe = /<a[^>]*\shref="([^"]*)"[^>]*>(.*?)<\/a>/gis;
  let m: RegExpExecArray | null;
  while ((m = hrefRe.exec(html)) !== null) {
    totalAnchors++;
    const href = decodeSpaces(m[1]).trim();
    if (/\s/.test(href)) {
      const text = m[2].replace(/<[^>]+>/g, '').trim();
      issues.push({
        type: 'spaced-href',
        message: 'Link com espaços no endereço (href).',
        url: href,
        context: text || href,
      });
    }
  }

  // (2) URLs partidos no texto visível — manter o texto dos <a>, restantes tags viram espaço.
  // Tags de BLOCO (fronteira de parágrafo real, ex. </p><p> entre uma nota e a seguinte) viram
  // 2 espaços — scanUrl já trata "2+ espaços" como fronteira real (nunca interna), ao contrário
  // de tags inline (1 espaço, ainda tolerado como quebra de extração a meio do URL). Sem isto,
  // um URL de nota a terminar em "/" (STRUCT) antes da quebra de parágrafo "engolia" a 1ª
  // palavra do parágrafo seguinte — falso positivo que o fixLinks (DOM real) nunca encontrava.
  const BLOCK_TAG_RE = /<\/?(p|h[1-6]|li|ul|ol|div|br|table|tr|td|th|blockquote)\b[^>]*>/gi;
  const text = decodeSpaces(
    html
      .replace(/<a[^>]*>|<\/a>/gi, '')
      .replace(BLOCK_TAG_RE, '  ')
      .replace(/<[^>]+>/g, ' ')
  );
  const totalPlain = (text.match(/https?:|www\./gi) || []).length;

  for (const { start, end } of brokenUrlRanges(text)) {
    issues.push({
      type: 'broken-url',
      message: 'URL com espaços no endereço.',
      url: text.slice(start, end).replace(/\s+/g, ' ').trim(),
      context: text.slice(Math.max(0, start - 15), Math.min(text.length, end + 15)).trim(),
    });
  }

  return { issues, totalLinks: totalAnchors + totalPlain };
}

// Remove os espaços internos dos URLs partidos de um texto plano (sem tags).
function despaceUrls(text: string): { text: string; fixed: number } {
  const ranges = brokenUrlRanges(text);
  if (ranges.length === 0) return { text, fixed: 0 };
  let out = '';
  let cursor = 0;
  for (const { start, end } of ranges) {
    out += text.slice(cursor, start) + text.slice(start, end).replace(/\s+/g, '');
    cursor = end;
  }
  out += text.slice(cursor);
  return { text: out, fixed: ranges.length };
}

/**
 * Corrige os espaçamentos dos links: remove os espaços internos dos URLs
 * partidos. Atua nos text nodes (seguro quanto a tags/posições) e nos href
 * dos <a>. Devolve o HTML corrigido e o nº de correções.
 */
export function fixLinks(html: string): { html: string; fixed: number } {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  let fixed = 0;

  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const original = node.textContent || '';
    if (!/https?|www/i.test(original)) continue;
    const res = despaceUrls(original);
    if (res.fixed > 0 && res.text !== original) {
      node.textContent = res.text;
      fixed += res.fixed;
    }
  }

  doc.body.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href') || '';
    if (/\s/.test(href.trim())) {
      a.setAttribute('href', href.replace(/\s+/g, ''));
      fixed++;
    }
  });

  return { html: doc.body.innerHTML, fixed };
}

import { cleanEpubHtml } from '../../../utils/html-cleaner';

const decodeHtmlEntities = (text: string): string => {
    const doc = new DOMParser().parseFromString(`<div>${text}</div>`, 'text/html');
    return doc.body.textContent || text;
};

// Caracteres que o XML não aceita (vêm colados do Word ou de PDF): um só deixava a página ilegível. A tabulação vertical do Word é uma quebra: fica espaço.
// eslint-disable-next-line no-control-regex
const ILLEGAL_XML = /[\x00-\x08\x0E-\x1F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]|&#(?:0*(?:[0-8]|1[124-9]|2\d|3[01])|x0*(?:[0-8bcef]|1[\da-f]));/gi;
const stripIllegalXml = (text: string): string => text.replace(/[\v\f]/g, ' ').replace(ILLEGAL_XML, '');

export const escapeXml = (unsafe: string): string =>
    stripIllegalXml(unsafe).replace(/[<>&'"]/g, (c) => {
        switch (c) {
            case '<': return '&lt;';
            case '>': return '&gt;';
            case '&': return '&amp;';
            case '\'': return '&apos;';
            case '"': return '&quot;';
            default: return c;
        }
    });

export const prepareTextForXml = (text: string): string =>
    escapeXml(decodeHtmlEntities(text));

export { decodeHtmlEntities };

const ENTITY_MAP = new Map<string, string>();
for (const [entity, char] of Object.entries({
    '&nbsp;': '&#160;',
    '&ordm;': 'º', '&ordf;': 'ª',
    '&laquo;': '«', '&raquo;': '»',
    '&aacute;': 'á', '&Aacute;': 'Á',
    '&eacute;': 'é', '&Eacute;': 'É',
    '&iacute;': 'í', '&Iacute;': 'Í',
    '&oacute;': 'ó', '&Oacute;': 'Ó',
    '&uacute;': 'ú', '&Uacute;': 'Ú',
    '&agrave;': 'à', '&Agrave;': 'À',
    '&atilde;': 'ã', '&Atilde;': 'Ã',
    '&otilde;': 'õ', '&Otilde;': 'Õ',
    '&ccedil;': 'ç', '&Ccedil;': 'Ç',
    '&acirc;': 'â', '&Acirc;': 'Â',
    '&ecirc;': 'ê', '&Ecirc;': 'Ê',
    '&ocirc;': 'ô', '&Ocirc;': 'Ô',
    '&auml;': 'ä', '&Auml;': 'Ä',
    '&euml;': 'ë', '&Euml;': 'Ë',
    '&iuml;': 'ï', '&Iuml;': 'Ï',
    '&ouml;': 'ö', '&Ouml;': 'Ö',
    '&uuml;': 'ü', '&Uuml;': 'Ü',
    '&ndash;': '–', '&mdash;': '—',
    '&lsquo;': '‘', '&rsquo;': '’',
    '&ldquo;': '“', '&rdquo;': '”',
    '&bull;': '•', '&hellip;': '…',
    '&minus;': '−', '&plus;': '+', '&times;': '×', '&divide;': '÷', '&plusmn;': '±',
    '&copy;': '©', '&reg;': '®', '&trade;': '™',
    '&euro;': '€', '&pound;': '£', '&yen;': '¥', '&cent;': '¢',
    '&sect;': '§', '&para;': '¶', '&dagger;': '†', '&Dagger;': '‡',
    '&prime;': '′', '&Prime;': '″', '&infin;': '∞',
    '&middot;': '·', '&iquest;': '¿', '&iexcl;': '¡',
    '&frac12;': '½', '&frac14;': '¼', '&frac34;': '¾',
    '&sup1;': '¹', '&sup2;': '²', '&sup3;': '³',
    '&ensp;': ' ', '&emsp;': ' ', '&thinsp;': ' ',
    '&shy;': '­', '&zwj;': '‍', '&zwnj;': '‌',
})) {
    ENTITY_MAP.set(entity, char);            // &nbsp;
    ENTITY_MAP.set(entity.slice(0, -1), char); // &nbsp (sem ;)
}
// One tokenizing pass instead of 60+ full-document scans. Greedy [a-zA-Z0-9]* on the
// no-semicolon variant reproduces the old `(?![a-zA-Z0-9])` guard (&nbspX → token not in map).
const ENTITY_TOKEN = /&[a-zA-Z][a-zA-Z0-9]*;?/g;

// Variantes de caixa (editor: div.box.box--X) → semântica EPUB; o resto da caixa não muda.
const BOX_EPUB_TYPE: Record<string, string> = { aviso: 'warning', nota: 'notice', destaque: 'sidebar' };
// O ACE exige o papel ARIA que corresponde ao epub:type (epub-type-has-matching-role): "notice" → doc-notice; os outros ficam "note".
const BOX_ROLE: Record<string, string> = { nota: 'doc-notice' };
const BOX_VARIANT_DIV = /<div\b([^>]*\bclass="[^"]*\bbox--(aviso|nota|destaque)\b[^"]*"[^>]*)>/g;
const addBoxSemantics = (html: string): string =>
    html.replace(BOX_VARIANT_DIV, (tag, attrs: string, variant: string) =>
        /\bepub:type=/.test(attrs) ? tag : `<div${attrs} epub:type="${BOX_EPUB_TYPE[variant]}" role="${BOX_ROLE[variant] ?? 'note'}">`);

// Entidades HTML fora do mapa (&ntilde; &egrave; &deg; &oelig;…): o XHTML não as conhece e o escape final fazia delas
// "&amp;ntilde;" — o leitor mostrava "Ni&ntilde;o". O browser descodifica qualquer uma; as 5 do XML ficam (são válidas).
const XML_ENTITY = /^&(?:amp|lt|gt|quot|apos);$/;
const decodedEntities = new Map<string, string>();
const decodeEntity = (tok: string): string => {
    if (XML_ENTITY.test(tok)) return tok;
    let char = decodedEntities.get(tok);
    if (char === undefined) {
        const text = decodeHtmlEntities(tok);
        char = text === tok ? tok : escapeXml(text); // desconhecida: fica como texto (o escape final trata o &)
        decodedEntities.set(tok, char);
    }
    return char;
};

export const cleanHtmlForXhtml = (html: string): string => {
    let cleaned = stripIllegalXml(html).replace(ENTITY_TOKEN, (tok) => ENTITY_MAP.get(tok) ?? decodeEntity(tok));

    cleaned = addBoxSemantics(cleanEpubHtml(cleaned));

    return cleaned
        .replace(/<(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)\b([^>]*)>/gi, (_match, tag, attrs) => {
            const cleanAttrs = attrs.trim().replace(/\/$/, '').trim();
            const result = `<${tag.toLowerCase()}${cleanAttrs ? ' ' + cleanAttrs : ''} />`;
            return result.replace(/\s+\/>$/, ' />');
        })
        .replace(/\s+>/g, '>')
        .replace(/&(?!(?:amp|lt|gt|quot|apos|#[0-9]+|#x[a-f0-9]+);)/gi, '&amp;');
};

// URLs soltas no texto → <a href> clicável. O editor apaga todo o <a> (cleanHtml), por isso os links só
// nascem aqui, no export. Ignora o que já está dentro de <a>; a pontuação final não entra no link.
// Reconhece http(s):// e endereços que começam por "www." (o href leva https://; o texto fica como foi escrito). O "www." não conta no meio
// de uma palavra nem de um email/endereço (precedido de letra, dígito, @, . ou /), e tem de ter um domínio (www.exemplo.pt).
export const linkUrls = (html: string): string => {
    let inLink = 0;
    return html.split(/(<[^>]+>)/).map(part => {
        if (part.startsWith('<')) {
            if (/^<a[\s>]/i.test(part)) inLink++;
            else if (/^<\/a>/i.test(part)) inLink--;
            return part;
        }
        if (inLink > 0) return part;
        return part.replace(/(?:https?:\/\/|(?<![\w@./-])www\.(?=[\w-]+\.[\w-]))(?:(?!&(?:nbsp|lt|gt|quot);)[^\s<>"])+/g, (raw) => {
            let url = raw;
            for (;;) {
                const last = url.slice(-1);
                const entity = url.match(/&#?\w+;$/)?.[0]; // "…?id=453&amp;" — tirar só o ";" partia a entidade (EPUB ilegível)
                if (entity) url = url.slice(0, -entity.length);
                else if (/[.,;:!?»]/.test(last) || (last === ')' && url.split(')').length > url.split('(').length) || (last === ']' && url.split(']').length > url.split('[').length)) url = url.slice(0, -1);
                else break;
            }
            const href = (/^www\./i.test(url) ? `https://${url}` : url).replace(/[[\]{}|\\^`]/g, encodeURIComponent);
            if (!URL.canParse(href.replace(/&amp;/g, '&')) || /%(?![\da-f]{2})/i.test(href)) return raw; // endereço inválido (ex. "%C3%" cortado) é erro no EPUBCheck
            return `<a href="${href}">${url}</a>${raw.slice(url.length)}`;
        });
    }).join('');
};

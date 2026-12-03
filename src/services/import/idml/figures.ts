import JSZip from 'jszip';
import { sanitizeImageFilename, toRasterName } from '../../../utils/format';
import type { PrintPdf } from '../../page-list/print-pdf';
import { reviewFigures } from '../../page-list/figure-audit';
import { buildPdfLines, folioToPdfPage, normalize as normalizeForMatch, MIN_ANCHOR, anchorBefore, anchorAfter, biggestGap } from '../../page-list/pdf-text';

/**
 * Reconstrução de figuras no import IDML+PDF: cada imagem da Links/ é colocada no editor como
 * bloco [imagem][legenda], na posição EXATA onde o corpo a referencia (ex. "(gráfico 1)"). As
 * legendas (estilo LEGENDAS) são DROPADAS pelo filtro narrativo — aqui são recuperadas e usadas
 * tanto como conteúdo do bloco como para casar imagem↔rótulo (via spread) e rótulo↔referência.
 * Tabelas (Quadros) não têm raster → ignoradas (backlog). Figuras sem referência no corpo ficam
 * só na galeria.
 */

export type FigureKind = 'gráfico' | 'fig' | 'quadro' | 'tabela' | 'mapa';

/** Formatação da 1.ª linha da legenda: o rótulo ("figura 1.1", até ao delimitador do estilo aninhado) em negrito/maiúsculas + alinhamento. */
export interface CaptionFmt { labelLen: number; bold: boolean; upper: boolean; cls: string }

/** Trecho da legenda com formatação local no InDesign (itálico e/ou negrito), p. ex. estrangeirismos. */
export interface CaptionRun { text: string; italic: boolean; bold: boolean }

export interface Figure {
    imageId?: string;                      // imagem da galeria (sanitizeImageFilename) — figuras raster
    tableHtml?: string;                    // <table> reconstruída — Quadros (sem raster)
    storyId?: string;                      // story de onde veio a tableHtml (se o corpo já a tem inline, não se repete)
    blockHtml?: string;                    // caixa de figura solta (imagem + legenda já renderizadas, story à parte): vai para a referência
    label?: { kind: FigureKind; num: string }; // string: "2.1" não cabe em number sem colidir com "2.10"
    captionLines: string[];                // legenda + fonte + notas (cada uma um <p>); [0] = legenda
    captionSpacing?: string;               // classe p-top/p-bottom para captionLines[0] (DETECT_SPACING)
    captionRuns?: CaptionRun[];            // trechos a itálico/negrito na legenda [0], por ordem
    captionFmt?: CaptionFmt;               // formatação da legenda no InDesign (estilo aninhado + alinhamento) → classes do editor
    pageHint?: number[];                   // folio(s) (Page/Name) do spread onde a imagem vive — só
                                            // usado por placeFiguresByPosition (vinhetas sem legenda/nº)
}

// separadores de linha do InDesign → espaço
const clean = (s: string) => s.replace(/[\u2028\u2029\t]+/g, ' ').replace(/\s+/g, ' ').trim();

// Blocos-alvo para colocação de figuras (insertFigures/placeNumberedFigures): parágrafos e
// títulos, exceto entradas de Índice de Figuras/Tabelas (data-indice — ver markIndiceBlocks
// em idml/importer.ts).
const targetBlocksOf = (doc: Document): Element[] =>
    Array.from(doc.body.querySelectorAll('p, h1, h2, h3, h4, h5, h6')).filter(b => !b.hasAttribute('data-indice'));

// Nº simples ("5") ou decimal capítulo.figura ("11.4"). "figuras?" antes de "fig" — alguns
// livros escrevem a palavra completa ("Figura 2:"), não só a abreviatura.
// Também de anexo: letra maiúscula + ponto antes do número ("FIGURA A.3").
const NUM = '(?:[A-Z]\\.)?\\d+(?:\\.\\d+)?';
const LABEL_RE = /^(gr[áa]fico|figuras?|fig|quadro|tabela|mapa)\.?\s*((?:[A-Z]\.)?\d+(?:\.\d+)?)/i;
const NOTE_RE = /^\s*([*†‡]|nota\s*:)/i; // marcador de nota de tabela

// Nomes de estilo de legenda/nota variam por livro (ex. "LEGENDAS" vs "Figura titulo").
const CAPTION_STYLE_RE = /^(legendas|figura\s*t[íi]tulo)$/i;
const NOTE_STYLE_RE = /^txt$/i;

function toLabel(lab: RegExpMatchArray): Figure['label'] {
    const kr = lab[1].toLowerCase();
    const kind: FigureKind = kr.startsWith('gr') ? 'gráfico' : kr.startsWith('fig') ? 'fig' : (kr as FigureKind);
    return { kind, num: lab[2] };
}

// Padrão de correspondência do número: cada parte (maior.menor) tem os zeros à esquerda
// removidos (nomes de ficheiro tipo "001" → 1) e o resultado tolera zeros à esquerda no texto
// procurado; funciona para nº simples ("5"/"005" → "0*5") e decimal ("11.4" → "0*11\.0*4") sem
// colisão entre partes (ex. "2.1" vs "2.10").
const numPattern = (num: string) => num.split('.').map(p => /^[a-z]$/i.test(p) ? p.toUpperCase() : `0*${parseInt(p, 10)}`).join('\\.');

// Normaliza um nº (zeros à esquerda por parte removidos) para comparar valores extraídos de
// sítios diferentes (nome de ficheiro "001" vs texto "1") por igualdade, não por regex.
const normalizeNum = (num: string) => num.split('.').map(p => /^[a-z]$/i.test(p) ? p.toUpperCase() : parseInt(p, 10)).join('.');

// Espaço antes/depois (pt) por estilo de parágrafo (Resources/Styles.xml) — mesmo sinal que
// spacingClasses em idml/importer.ts, mas independente (idml/figures.ts é regex-only, sem
// DOMParser). Chave = nome do estilo SEM o prefixo "ParagraphStyle/".
function scanSpacingStyles(stylesXml: string): Map<string, { before: number; after: number }> {
    const map = new Map<string, { before: number; after: number }>();
    for (const m of stylesXml.matchAll(/<ParagraphStyle\b([^>]*)>/g)) {
        const self = /\bSelf="ParagraphStyle\/([^"]*)"/.exec(m[1])?.[1];
        if (!self) continue;
        const before = parseFloat(/\bSpaceBefore="([^"]*)"/.exec(m[1])?.[1] || '0') || 0;
        const after = parseFloat(/\bSpaceAfter="([^"]*)"/.exec(m[1])?.[1] || '0') || 0;
        if (before || after) map.set(self, { before, after });
    }
    return map;
}

// Parágrafos de legenda de uma story: legenda (legenda/fonte) + notas TXT (começadas por *,
// fora das células da tabela). Remove os PI <?ACE?> (auto-número) que partiriam o texto.
// spacingStyles/detectSpacing: mesmo mecanismo do corpo principal (SpaceBefore/SpaceAfter,
// estilo + override do parágrafo) → p-top/p-bottom em spacingCls, só na 1ª linha da legenda.
// Estilos de legenda (Resources/Styles.xml): alinhamento do estilo + estilo de carácter aninhado ("até ao 1.º espaço-em →
// negrito/maiúsculas") — é assim que o InDesign faz o "FIGURA 1.1" a negrito sem formatação local no texto.
interface CaptionStyle { align?: string; nested?: { delim: string; bold: boolean; upper: boolean } }
const NESTED_DELIMS: Record<string, string> = { EmSpace: '\u2003', EnSpace: '\u2002', Tab: '\t' };
const ALIGN_CLS: Record<string, string> = { CenterAlign: 'p-center' }; // direita no editor é estilo inline, não classe
// Estilos de carácter com itálico/negrito no próprio estilo — a formatação pode vir do estilo e não só do FontStyle local.
const ITALIC_FS = /italic|oblique/i, BOLD_FS = /bold|semibold|demi|black|heavy/i;
function scanFontCharStyles(stylesXml: string): Map<string, { italic: boolean; bold: boolean }> {
    const out = new Map<string, { italic: boolean; bold: boolean }>();
    for (const m of stylesXml.matchAll(/<CharacterStyle\b([^>]*)>/g)) {
        const name = /\bSelf="CharacterStyle\/([^"]+)"/.exec(m[1])?.[1];
        const fs = /\bFontStyle="([^"]*)"/.exec(m[1])?.[1] ?? '';
        if (name && (ITALIC_FS.test(fs) || BOLD_FS.test(fs))) out.set(name, { italic: ITALIC_FS.test(fs), bold: BOLD_FS.test(fs) });
    }
    return out;
}

// Trechos de um segmento do parágrafo com itálico/negrito (FontStyle local ou do estilo de carácter): o <Content> de cada <CharacterStyleRange>, já limpo.
function fontRunsOf(seg: string, fontStyles: Map<string, { italic: boolean; bold: boolean }>): CaptionRun[] {
    const out: CaptionRun[] = [];
    for (const piece of seg.split(/<CharacterStyleRange\b/).slice(1)) {
        const tag = piece.slice(0, piece.indexOf('>'));
        const fs = /\bFontStyle="([^"]*)"/.exec(tag)?.[1] ?? '';
        const st = fontStyles.get(/\bAppliedCharacterStyle="CharacterStyle\/([^"]+)"/.exec(tag)?.[1] ?? '');
        const italic = ITALIC_FS.test(fs) || !!st?.italic, bold = BOLD_FS.test(fs) || !!st?.bold;
        if (!italic && !bold) continue;
        const t = clean((piece.match(/<Content>([^<]*)<\/Content>/g) || []).map(c => c.replace(/<[^>]+>/g, '')).join(''));
        if (t) out.push({ text: t, italic, bold });
    }
    return out;
}

function scanCaptionStyles(stylesXml: string): Map<string, CaptionStyle> {
    const charStyles = new Map<string, { bold: boolean; upper: boolean }>();
    for (const m of stylesXml.matchAll(/<CharacterStyle\b([^>]*)>/g)) {
        const name = /\bSelf="CharacterStyle\/([^"]+)"/.exec(m[1])?.[1];
        if (name) charStyles.set(name, { bold: /\bFontStyle="[^"]*bold/i.test(m[1]), upper: /\bCapitalization="AllCaps"/.test(m[1]) });
    }
    const out = new Map<string, CaptionStyle>();
    for (const m of stylesXml.matchAll(/<ParagraphStyle\b([^>]*)>([\s\S]*?)<\/ParagraphStyle>/g)) {
        const name = /\bSelf="ParagraphStyle\/([^"]+)"/.exec(m[1])?.[1];
        if (!name) continue;
        const nest = /<AllNestedStyles[\s\S]*?<AppliedCharacterStyle[^>]*>CharacterStyle\/([^<]+)<\/AppliedCharacterStyle>\s*<Delimiter[^>]*>([^<]+)<\/Delimiter>/.exec(m[2]);
        const cs = nest && charStyles.get(nest[1]);
        const delim = nest && NESTED_DELIMS[nest[2]];
        out.set(name, { align: /\bJustification="([^"]+)"/.exec(m[1])?.[1], nested: cs && delim ? { delim, ...cs } : undefined });
    }
    return out;
}

function captionParasOf(
    storyXml: string,
    spacingStyles: Map<string, { before: number; after: number }>,
    detectSpacing: boolean,
    captionStyles: Map<string, CaptionStyle> = new Map(),
    fontStyles: Map<string, { italic: boolean; bold: boolean }> = new Map(),
): { text: string; label?: Figure['label']; spacingCls?: string; fmt?: CaptionFmt; runs?: CaptionRun[] }[] {
    const xml = storyXml.replace(/<\?ACE[^>]*\?>/g, '').replace(/<Table\b[\s\S]*?<\/Table>/g, '');
    const out: { text: string; label?: Figure['label']; spacingCls?: string; fmt?: CaptionFmt; runs?: CaptionRun[] }[] = [];
    const re = /<ParagraphStyleRange([^>]*)>([\s\S]*?)<\/ParagraphStyleRange>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(xml)) !== null) {
        const attrs = m[1];
        const style = /AppliedParagraphStyle="ParagraphStyle\/([^"]+)"/.exec(attrs)?.[1] || '';
        let spacingCls = '';
        if (detectSpacing) {
            const def = spacingStyles.get(style);
            const before = parseFloat(/\bSpaceBefore="([^"]*)"/.exec(attrs)?.[1] || '') || def?.before || 0;
            const after = parseFloat(/\bSpaceAfter="([^"]*)"/.exec(attrs)?.[1] || '') || def?.after || 0;
            spacingCls = [before > 0 ? 'p-top' : '', after > 0 ? 'p-bottom' : ''].filter(Boolean).join(' ');
        }
        for (const seg of m[2].split(/<Br\s*\/>/)) {
            const raw = (seg.match(/<Content>([^<]*)<\/Content>/g) || []).map(c => c.replace(/<[^>]+>/g, '')).join('');
            const t = clean(raw);
            if (!t) continue;
            const cs = captionStyles.get(style);
            const cut = cs?.nested ? raw.indexOf(cs.nested.delim) : -1;
            const cls = ALIGN_CLS[/\bJustification="([^"]+)"/.exec(attrs)?.[1] ?? cs?.align ?? ''] ?? '';
            const fmt: CaptionFmt | undefined = (cut > 0 && cs?.nested && (cs.nested.bold || cs.nested.upper)) || cls
                ? { labelLen: cut > 0 ? clean(raw.slice(0, cut)).length : 0, bold: !!(cut > 0 && cs?.nested?.bold), upper: !!(cut > 0 && cs?.nested?.upper), cls }
                : undefined;
            const lab = t.match(LABEL_RE);
            const runs = fontRunsOf(seg, fontStyles);
            // Estilo de legenda reconhecido (LEGENDAS/Figura titulo) OU, independentemente do
            // estilo, texto que começa mesmo por um rótulo de figura ("Figura 2:", "Gráfico 1")
            // — alguns livros centram a legenda num parágrafo TXT normal, sem estilo dedicado.
            if (CAPTION_STYLE_RE.test(style) || lab) out.push({ text: t, label: lab ? toLabel(lab) : undefined, spacingCls, fmt, runs: runs.length ? runs : undefined });
            else if (NOTE_STYLE_RE.test(style) && NOTE_RE.test(t)) out.push({ text: t }); // nota de tabela
        }
    }
    return out;
}

// IDML <Table> → <table> HTML. Cells endereçadas por Name="col:row"; linha 0 = cabeçalho (<th>).
function parseTables(storyXml: string): string[] {
    const tables: string[] = [];
    const re = /<Table\b([^>]*)>([\s\S]*?)<\/Table>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(storyXml)) !== null) {
        const cols = parseInt(m[1].match(/ColumnCount="(\d+)"/)?.[1] || '0');
        const rows = parseInt(m[1].match(/BodyRowCount="(\d+)"/)?.[1] || '0');
        if (!cols || !rows) continue;
        const grid: string[][] = Array.from({ length: rows }, () => Array(cols).fill(''));
        for (const c of m[2].matchAll(/<Cell\b[^>]*\bName="(\d+):(\d+)"[^>]*>([\s\S]*?)<\/Cell>/g)) {
            const col = parseInt(c[1]), row = parseInt(c[2]);
            if (row >= rows || col >= cols) continue;
            grid[row][col] = clean((c[3].match(/<Content>([^<]*)<\/Content>/g) || []).map(x => x.replace(/<[^>]+>/g, '')).join(' '));
        }
        const body = grid.map((r, ri) => '<tr>' + r.map((cell, ci) => {
            // linha 0 = cabeçalho de coluna; coluna 0 (linhas seguintes) = cabeçalho de linha
            if (ri === 0) return `<th scope="col">${escapeHtml(cell)}</th>`;
            if (ci === 0) return `<th scope="row">${escapeHtml(cell)}</th>`;
            return `<td>${escapeHtml(cell)}</td>`;
        }).join('') + '</tr>').join('');
        tables.push(`<table>${body}</table>`);
    }
    return tables;
}

const RASTER = /\.(jpe?g|png|gif|tiff?|webp)$/i;
// loadIdmlPackage converte estas para raster antes de as pôr na galeria (PDF→JPEG via
// Ghostscript/pdfToJpeg, EPS/PSD→PNG rasterizado com Ghostscript/ImageMagick) — mesma renomeação
// aqui, para o imageId calculado bater com a chave real da galeria (sanitizeImageFilename não
// reconhece .pdf/.eps/.psd).
const CONVERTIBLE = /\.(pdf|eps|psd)$/i;
export { toRasterName };

export async function buildFigures(idmlZip: JSZip, detectSpacing = false): Promise<Figure[]> {
    const storyCache = new Map<string, string>();
    const story = async (id: string) => {
        if (!storyCache.has(id)) storyCache.set(id, await idmlZip.file(`Stories/Story_${id}.xml`)?.async('string') ?? '');
        return storyCache.get(id)!;
    };
    const spacingStyles = detectSpacing
        ? scanSpacingStyles(await idmlZip.file('Resources/Styles.xml')?.async('string') ?? '')
        : new Map<string, { before: number; after: number }>();

    const stylesXml = await idmlZip.file('Resources/Styles.xml')?.async('string') ?? '';
    const captionStyles = scanCaptionStyles(stylesXml);
    const fontStyles = scanFontCharStyles(stylesXml);
    const figures: Figure[] = [];
    const usedImages = new Set<string>();
    const usedTables = new Set<string>();
    for (const f of idmlZip.file(/Spreads\/.*\.xml$/)) {
        const sx = await f.async('string');
        const imgs = [...sx.matchAll(/LinkResourceURI="([^"]*)"/g)]
            .map(mm => decodeURIComponent(mm[1].split('/').pop() || ''))
            .filter(n => RASTER.test(n) || CONVERTIBLE.test(n));
        // folio(s) das páginas deste spread (Page/Name) — âncora de posição para
        // placeFiguresByPosition, quando a imagem não tem legenda/nº reconhecível.
        const pageHint = [...sx.matchAll(/<Page\b[^>]*\bName="(\d+)"/g)].map(mm => parseInt(mm[1], 10));
        // legendas (legenda/fonte/notas) das stories nesta spread — para casar com as IMAGENS
        // (imagem e legenda vivem em frames/stories DIFERENTES na mesma spread).
        const storyIds = [...new Set([...sx.matchAll(/ParentStory="([^"]+)"/g)].map(mm => mm[1]))];
        const caps: ReturnType<typeof captionParasOf> = [];
        for (const sid of storyIds) { const stx = await story(sid); caps.push(...captionParasOf(stx, spacingStyles, detectSpacing, captionStyles, fontStyles)); }
        // linhas sem rótulo (fonte/notas) — anexadas à legenda da figura desta spread
        const extras = [...new Set(caps.filter(c => !c.label).map(c => c.text))];

        // figuras RASTER (imagem) → legenda gráfico/fig/mapa (não quadro/tabela)
        const figCaps = caps.filter(c => c.label && c.label.kind !== 'quadro' && c.label.kind !== 'tabela');
        for (const img of imgs) {
            const imageId = sanitizeImageFilename(toRasterName(img)).imageId;
            if (usedImages.has(imageId)) continue;
            usedImages.add(imageId);
            // Nº extraído do NOME do ficheiro ("Figura 2.pdf" → "2") casado com o label.num certo
            // — necessário quando a story partilhada pelas spreads (corpo principal, referenciado
            // por TODAS) tem várias legendas embutidas: sem isto, a 1ª do livro inteiro "ganhava"
            // sempre, em vez da legenda da imagem desta spread especificamente.
            const fileNum = img.match(new RegExp(`(${NUM})`))?.[1];
            const imgCap = (fileNum && figCaps.find(c => normalizeNum(c.label!.num) === normalizeNum(fileNum))) || figCaps[0];
            figures.push({ imageId, label: imgCap?.label, captionLines: imgCap ? [imgCap.text, ...extras] : [], captionSpacing: imgCap?.spacingCls, captionFmt: imgCap?.fmt, captionRuns: imgCap?.runs, pageHint });
        }
        // figuras TABELA (Quadro): tabela e legenda vivem na MESMA story (confirmado na prática —
        // duas tabelas de stories diferentes podem partilhar uma spread, e casar pela spread
        // inteira atribuía a legenda de uma à outra). Casar por STORY, não por spread.
        for (const sid of storyIds) {
            const stx = await story(sid);
            const stTables = parseTables(stx);
            if (stTables.length === 0) continue;
            const stCaps = captionParasOf(stx, spacingStyles, detectSpacing, captionStyles, fontStyles);
            const tblCap = stCaps.find(c => c.label && (c.label.kind === 'quadro' || c.label.kind === 'tabela'));
            const stExtras = [...new Set(stCaps.filter(c => !c.label).map(c => c.text))];
            for (const tbl of stTables) {
                if (usedTables.has(tbl)) continue; // story threaded por vários frames/spreads → mesma tabela repetida
                usedTables.add(tbl);
                figures.push({ tableHtml: tbl, storyId: sid, label: tblCap?.label, captionLines: tblCap ? [tblCap.text, ...stExtras] : [], captionSpacing: tblCap?.spacingCls, captionFmt: tblCap?.fmt, captionRuns: tblCap?.runs });
            }
        }
    }
    return figures;
}

// Rótulo ("figura 1.1") em negrito/maiúsculas conforme o estilo aninhado do InDesign; trechos a itálico/negrito (estrangeirismos…)
// em <em>/<strong>; o resto do texto fica como está.
const captionHtml = (line: string, fmt?: CaptionFmt, runs: CaptionRun[] = []): string => {
    const labelLen = fmt && (fmt.bold || fmt.upper) ? fmt.labelLen : 0;
    let rest = '', pos = labelLen;
    for (const r of runs) {
        const at = line.indexOf(r.text, pos);
        if (at < 0) continue;
        let h = escapeHtml(r.text);
        if (r.italic) h = `<em>${h}</em>`;
        if (r.bold) h = `<strong>${h}</strong>`;
        rest += escapeHtml(line.slice(pos, at)) + h;
        pos = at + r.text.length;
    }
    rest += escapeHtml(line.slice(pos));
    if (!labelLen) return rest;
    const label = escapeHtml(fmt!.upper ? line.slice(0, labelLen).toUpperCase() : line.slice(0, labelLen));
    return (fmt!.bold ? `<strong>${label}</strong>` : label) + rest;
};

// Referência a uma figura no corpo ("(Figura 10)", "fig. 2.1").
function refRe({ kind, num }: NonNullable<Figure['label']>): RegExp {
    const k = kind === 'gráfico' ? 'gr[áa]fico' : kind === 'fig' ? 'figuras?|fig' : kind; // quadro/tabela/mapa literais; "Figura 1.1" tem de casar
    return new RegExp(`[\\(\\[]?\\s*(?:${k})\\.?\\s*${numPattern(num)}\\b`, 'i');
}

// Rótulo da legenda de uma story curta com imagem (caixa de figura solta, não ancorada no texto); null se não é uma.
export function floatingFigureLabel(html: string): Figure['label'] | null {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const ps = Array.from(doc.body.querySelectorAll('p'));
    if (!doc.querySelector('img') || ps.length > 6) return null;
    for (const p of ps) { const lab = clean(p.textContent || '').match(LABEL_RE); if (lab) return toLabel(lab); }
    return null;
}

/** Caixas de figura soltas: cada uma vai para depois do 1.º parágrafo que a refere ("(Figura 10)"); sem referência, para o fim. */
function placeFloatingFigures(html: string, blocks: Figure[]): string {
    if (blocks.length === 0) return html;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    for (const b of blocks) {
        const re = refRe(b.label!);
        const target = targetBlocksOf(doc).find(p => { const t = clean(p.textContent || ''); return re.test(t) && !LABEL_RE.test(t); });
        const frag = doc.createElement('div');
        frag.innerHTML = b.blockHtml!;
        let ref: Node | null = target ?? null;
        while (frag.firstChild) {
            const node = frag.firstChild;
            if (ref) { ref.parentNode!.insertBefore(node, ref.nextSibling); ref = node; } else doc.body.appendChild(node);
        }
    }
    return doc.body.innerHTML;
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Insere o visual (imagem/tabela) junto à legenda no corpo. Duas estratégias, por ordem:
 *  1) a PRÓPRIA legenda já existe como parágrafo no corpo (estilo "Figura titulo": caption
 *     não é dropada do fluxo, ver isFigurasTituloStory em idml/importer.ts) — é o alvo mais
 *     fiável (evita casar com uma menção textual incidental tipo "conforme a Tabela 4.1.");
 *     o visual fica DEPOIS da legenda (convenção destes livros).
 *  2) legenda clássica LEGENDAS (dropada do fluxo): procura a referência textual
 *     "(gráfico N)"/"(fig N)" no corpo e fabrica-se o bloco [imagem][legenda] a seguir,
 *     imagem ANTES da legenda (regra do livro).
 * Figuras sem rótulo ou sem alvo são ignoradas (ficam na galeria). Devolve o nº colocado.
 */
export function insertFigures(html: string, figures: Figure[]): { html: string; placed: number } {
    const withRef = figures.filter(f => f.label);
    if (withRef.length === 0) return { html, placed: 0 };
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const blocks = targetBlocksOf(doc);
    let placed = 0;
    const placedVisual = new Map<string, Node>(); // legenda (tipo+nº) → última imagem já colocada
    for (const fig of withRef) {
        const caption = fig.captionLines[0];
        const visual = fig.tableHtml
            ? fig.tableHtml
            : `<img data-image-id="${fig.imageId}" src="placeholder" alt="${escapeHtml(caption || '')}" />`;

        const captionTarget = caption && blocks.find(b => (b.textContent || '').trim() === caption.trim());
        if (captionTarget) {
            captionTarget.classList.add('p-legendas');
            const frag = doc.createElement('div');
            frag.innerHTML = visual;
            let ref: Node = captionTarget;
            while (frag.firstChild) { const node = frag.firstChild; captionTarget.parentNode!.insertBefore(node, ref.nextSibling); ref = node; }
            placed++;
            continue;
        }

        const { kind, num } = fig.label!;
        const re = refRe(fig.label!);
        // Mesma legenda para 2+ imagens (painéis de uma figura): as seguintes entram a seguir à última imagem, sob UMA legenda.
        const key = `${kind}${num}`;
        const lastVisual = placedVisual.get(key);
        if (lastVisual) {
            const extra = doc.createElement('div');
            extra.innerHTML = visual;
            let ref: Node = lastVisual;
            while (extra.firstChild) { const node = extra.firstChild; lastVisual.parentNode!.insertBefore(node, ref.nextSibling); ref = node; }
            placedVisual.set(key, ref);
            placed++;
            continue;
        }
        const target = blocks.find(b => re.test(b.textContent || ''));
        if (!target) continue;
        const frag = doc.createElement('div');
        frag.innerHTML = visual + fig.captionLines.map((l, i) =>
            `<p class="${['p-legendas', i === 0 ? fig.captionSpacing : '', i === 0 ? fig.captionFmt?.cls : ''].filter(Boolean).join(' ')}">${i === 0 ? captionHtml(l, fig.captionFmt, fig.captionRuns) : escapeHtml(l)}</p>`
        ).join('');
        placedVisual.set(key, frag.firstChild!);
        // inserir os filhos do frag a seguir ao bloco-alvo, por ordem
        let ref: Node = target;
        while (frag.firstChild) { const node = frag.firstChild; target.parentNode!.insertBefore(node, ref.nextSibling); ref = node; }
        placed++;
    }
    return { html: doc.body.innerHTML, placed };
}

// Legenda já presente no texto (estilo do corpo), ex. "Figura 1: Ábaco" / "Tabela 11.1: …".
const INLINE_CAPTION_RE = /^\s*(figuras?|gr[áa]ficos?|tabelas?|quadros?|fig|imagens?|mapas?)\.?\s*[\d.]+\s*[:.—–-]/i;
const SOURCE_RE = /^\s*fonte\s*:/i;

/**
 * Para livros cujas legendas estão INLINE no corpo (não em stories LEGENDAS separadas):
 * insere cada imagem da galeria DEPOIS do parágrafo-legenda "Figura N:" (+ "Fonte:" seguinte,
 * se houver), marcando-os p-legendas. Casa por NÚMERO extraído da legenda vs do nome do
 * ficheiro (mais fiável); sobras sem nº reconhecível casam por ORDEM. Imagens a mais ficam
 * na galeria.
 */
// Palavras de referência de figura no corpo (PT). \b + nº evita "figurar-se".
const FIG_REF_WORDS = 'figuras?|gr[áa]ficos?|quadros?|tabelas?|imagens?|mapas?';

/**
 * Figuras SEM legenda em texto (a legenda+fonte está desenhada DENTRO da imagem, ex. EPS de
 * Illustrator): coloca cada imagem da galeria no ponto onde o corpo a refere por NÚMERO
 * ("Figura 1 mostra…"). O número vem do nome do ficheiro ("001" → 1). Só coloca imagens
 * ainda não inseridas; sem referência no corpo → fica na galeria.
 */
export function placeNumberedFigures(html: string, imageIds: string[]): { html: string; placed: number } {
    if (imageIds.length === 0) return { html, placed: 0 };
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const blocks = targetBlocksOf(doc);
    let placed = 0;
    for (const id of [...imageIds].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
        const num = id.match(new RegExp(NUM))?.[0];
        if (!num) continue;
        const re = new RegExp(`(?:${FIG_REF_WORDS})\\.?\\s*${numPattern(num)}\\b`, 'i');
        const target = blocks.find(b => re.test(b.textContent || ''));
        if (!target) continue;
        const img = doc.createElement('img');
        img.setAttribute('data-image-id', id);
        img.setAttribute('src', 'placeholder');
        img.setAttribute('alt', `Figura ${num.split('.').map(p => parseInt(p, 10)).join('.')}`);
        target.parentNode!.insertBefore(img, target.nextSibling); // imagem a seguir à referência
        placed++;
    }
    return { html: doc.body.innerHTML, placed };
}

export function placeInlineFigures(html: string, imageIds: string[]): { html: string; placed: number } {
    if (imageIds.length === 0) return { html, placed: 0 };
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const captions = Array.from(doc.body.querySelectorAll('p')).filter(p => {
        if (!INLINE_CAPTION_RE.test(p.textContent || '')) return false;
        if (p.hasAttribute('data-indice')) return false; // entrada de Índice de Figuras/Tabelas
        if (p.classList.contains('p-legendas')) return false; // já colocada por insertFigures
        const next = p.nextElementSibling;
        if (next && (next.tagName === 'IMG' || next.tagName === 'TABLE')) return false; // já tem visual
        const prev = p.previousElementSibling;
        if (prev && (prev.tagName === 'IMG' || (prev.tagName === 'P' && prev.querySelector('img') && !prev.textContent?.trim()))) return false; // figura ancorada antes da legenda
        // legenda de quadro/tabela partida em 2 parágrafos, com a tabela logo a seguir
        if (/^\s*(quadros?|tabelas?)\b/i.test(p.textContent || '') && next?.nextElementSibling?.tagName === 'TABLE') return false;
        return true;
    });
    if (captions.length === 0) return { html, placed: 0 };
    const ids = [...imageIds].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    let placed = 0;
    const used = new Set<string>();
    const place = (cap: Element, id: string) => {
        const img = doc.createElement('img');
        img.setAttribute('data-image-id', id);
        img.setAttribute('src', 'placeholder');
        img.setAttribute('alt', cap.textContent || '');
        cap.classList.add('p-legendas'); // preserva classes já presentes (ex. p-top do corpo)
        // imagem DEPOIS da legenda (+ "Fonte:" seguinte, se existir) — convenção destes livros.
        let insertAfter: Element = cap;
        const next = cap.nextElementSibling;
        if (next && next.tagName === 'P' && SOURCE_RE.test(next.textContent || '')) {
            next.classList.add('p-legendas');
            insertAfter = next;
        }
        insertAfter.parentNode!.insertBefore(img, insertAfter.nextElementSibling);
        used.add(id);
        placed++;
    };

    // 1º: casar por NÚMERO (legenda "Figura 2.3: ..." vs nome do ficheiro) — mais fiável que a
    // ordem, evita desalinhar toda a lista se faltar uma imagem/legenda a meio.
    const unmatched: Element[] = [];
    for (const cap of captions) {
        const cn = (cap.textContent || '').match(new RegExp(`(${NUM})`))?.[1];
        const id = cn && ids.find(i => {
            if (used.has(i)) return false;
            const idn = i.match(new RegExp(NUM))?.[0];
            return !!idn && normalizeNum(idn) === normalizeNum(cn);
        });
        if (id) place(cap, id); else unmatched.push(cap);
    }
    // 2º: sobras — parear por ORDEM (comportamento antigo, para legendas/nomes sem nº claro).
    const remainingIds = ids.filter(id => !used.has(id));
    for (let i = 0; i < unmatched.length && i < remainingIds.length; i++) place(unmatched[i], remainingIds[i]);

    return { html: doc.body.innerHTML, placed };
}

/**
 * Última tentativa para figuras SEM legenda nem nº reconhecível — vinhetas puramente decorativas
 * (ex. "Scribble3.eps" em "Cai neve no Diabo": um desenho embutido a meio de um poema, sem
 * legenda nem referência textual, só identificável pela posição na página impressa). Usa
 * `pageHint` (folio do spread, ver buildFigures) para localizar a página no PDF de impressão e
 * a MAIOR quebra vertical entre linhas nessa página (biggestGap) — o ponto onde a imagem empurra
 * o texto — como âncora de posição: concatena as linhas imediatamente antes/depois da quebra
 * (anchorBefore/anchorAfter) até atingir um tamanho fiável e localiza esse texto no corpo já
 * exportado para inserir a imagem exatamente ali.
 * Só apanha imagens que criam uma quebra CLARAMENTE maior que a entrelinha normal — uma vinheta
 * pequena ao lado de uma linha de texto (sem empurrar linhas) não é detetada e fica só na galeria.
 */
export async function placeFiguresByPosition(html: string, figures: Figure[], pdf: PrintPdf): Promise<{ html: string; placed: number }> {
    const candidates = figures.filter(f => f.imageId && f.pageHint && f.pageHint.length > 0);
    if (candidates.length === 0) return { html, placed: 0 };

    const pdfPages = await pdf.pages();
    const folioToPage = folioToPdfPage(pdfPages);
    const pdfLines = buildPdfLines(pdfPages);

    const doc = new DOMParser().parseFromString(html, 'text/html');
    let placed = 0;
    for (const fig of candidates) {
        let anchor: { before: string; after: string } | null = null;
        for (const folio of fig.pageHint!) {
            const pdfPageIndex = folioToPage.get(folio);
            if (!pdfPageIndex) continue;
            const lines = pdfLines[pdfPageIndex - 1];
            const gapIdx = biggestGap(lines);
            if (gapIdx === null) continue;
            const before = anchorBefore(lines, gapIdx - 1, MIN_ANCHOR);
            const after = anchorAfter(lines, gapIdx, MIN_ANCHOR);
            if (before.length >= MIN_ANCHOR || after.length >= MIN_ANCHOR) { anchor = { before, after }; break; }
        }
        if (!anchor) continue;

        // achatar texto do corpo (mesma técnica de insertPageBreaksInSegment/insertChapterHeadings
        // em page-list.ts) — refeito a cada figura colocada, pois a inserção anterior mudou o DOM.
        const nodes: Text[] = [];
        const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
        let flat = '';
        const map: { node: Text; offset: number }[] = [];
        for (const node of nodes) {
            const raw = node.textContent ?? '';
            for (let k = 0; k < raw.length; k++) {
                const nc = normalizeForMatch(raw[k]);
                if (!nc) continue;
                flat += nc;
                map.push({ node, offset: k });
            }
        }

        let insertPos = -1;
        if (anchor.before.length >= MIN_ANCHOR) {
            const pos = flat.indexOf(anchor.before);
            if (pos >= 0) insertPos = pos + anchor.before.length;
        }
        if (insertPos < 0 && anchor.after.length >= MIN_ANCHOR) {
            const pos = flat.indexOf(anchor.after);
            if (pos >= 0) insertPos = pos;
        }
        if (insertPos < 0 || insertPos >= map.length) continue;

        const { node, offset } = map[insertPos];
        const after = node.splitText(offset);
        const img = doc.createElement('img');
        img.setAttribute('data-image-id', fig.imageId!);
        img.setAttribute('src', 'placeholder');
        img.setAttribute('alt', '');
        after.parentNode!.insertBefore(img, after);
        placed++;
    }
    return { html: doc.body.innerHTML, placed };
}

/** Ids das imagens já colocadas no HTML (`data-image-id`). */
/** Marca temporária da story de origem numa <table> renderizada inline (story.ts); placeFigures lê-a e tira-a. */
export const STORY_MARK = 'data-idml-story';
const STORY_MARK_RE = new RegExp(` ${STORY_MARK}="([^"]*)"`, 'g');

const placedImageIds = (html: string): Set<string> => new Set([...html.matchAll(/data-image-id="([^"]+)"/g)].map(m => m[1]));

/**
 * Coloca as figuras do livro no corpo: UMA interface sobre as 4 estratégias, na ordem e com as regras de "já colocada" que as ligam.
 *  1. insertFigures — figuras com legenda (rótulo): ao pé da referência/legenda no corpo;
 *  2. placeInlineFigures — legenda INLINE no corpo ("Figura N:"), por número;
 *  3. placeNumberedFigures — legenda desenhada DENTRO da imagem (EPS): pela referência "Figura N" do corpo. Só se NENHUMA figura do
 *     livro tem legenda em texto: com legendas em texto, as imagens que sobram (anexos, vinhetas, figura sem referência) não são
 *     "Figura N" — o nº do nome do ficheiro ("flast01uf001") colava-as a referências que não são suas;
 *  4. placeFiguresByPosition — vinhetas sem legenda nem nº, pela maior quebra vertical da página impressa; só com PDF.
 * Cada passo só vê as imagens que os anteriores não colocaram. `imageIds` = as imagens da galeria do livro.
 */
export async function placeFigures(html: string, figures: Figure[], imageIds: string[], pdf?: PrintPdf): Promise<{ html: string; placed: number }> {
    // Cada visual entra UMA vez: o que o corpo já tem (tabelas e imagens ancoradas na story, ver story.ts) não se volta a colocar.
    const hasTextCaptions = figures.some(f => f.imageId && f.label);
    const inlineStories = new Set([...html.matchAll(STORY_MARK_RE)].map(m => m[1]));
    html = html.replace(STORY_MARK_RE, '');
    const floating = figures.filter(f => f.blockHtml);
    html = placeFloatingFigures(html, floating);
    const anchored = placedImageIds(html);
    figures = figures.filter(f => !f.blockHtml && !(f.imageId && anchored.has(f.imageId)) && !(f.storyId && inlineStories.has(f.storyId)));
    imageIds = imageIds.filter(id => !anchored.has(id));
    const byRef = insertFigures(html, figures);
    const inline = placeInlineFigures(byRef.html, imageIds);
    const used = placedImageIds(inline.html);
    const numbered = placeNumberedFigures(inline.html, hasTextCaptions ? [] : imageIds.filter(id => !used.has(id)));
    let out = numbered.html;
    let byPosition = 0;
    if (pdf) {
        const placedNow = placedImageIds(out);
        const unplaced = figures.filter(f => f.imageId && !f.label && f.pageHint?.length && !placedNow.has(f.imageId));
        if (unplaced.length > 0) {
            const r = await placeFiguresByPosition(out, unplaced, pdf);
            out = r.html;
            byPosition = r.placed;
        }
    }
    if (pdf) { // a ordem de leitura do PDF acerta o sítio de cada figura com legenda (a 1.ª referência no corpo nem sempre é onde o impresso a põe)
        try {
            out = reviewFigures(out, await pdf.styles(), { strict: true }).html;
        } catch { /* sem PDF legível mantém-se a colocação por texto */ }
    }
    return { html: out, placed: floating.length + byRef.placed + inline.placed + numbered.placed + byPosition };
}

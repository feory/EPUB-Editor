import type JSZip from 'jszip';

// Estilos lidos de UM pacote IDML (Resources/Styles.xml + Graphic.xml): o que as histórias precisam para
// traduzir negrito/itálico/versaletes (estilos de carácter), recuos e espaçamento (estilos de parágrafo) e
// cores de preenchimento das células de tabela. Lido por idmlZip — antes eram variáveis globais do módulo.
export type CharStyle = { fontStyle?: string; cap?: string; position?: string; pointSize?: number; fill?: string };
// `shading` = sombreado de parágrafo do estilo (caixa de fundo, ex. o destaque cinzento claro): ligado, cor (ref. do swatch) e tom (%).
export type ParaShading = { on: boolean; color?: string; tint?: string };
export type ParaStyle = { left: number; first: number; fontStyle?: string; cap?: string; spaceBefore: number; spaceAfter: number; fill?: string; shading?: ParaShading };
export type FillColor = { space: 'CMYK' | 'RGB'; values: number[] };

export interface IdmlStyles {
    charStyles: Map<string, CharStyle>;
    paraIndents: Map<string, ParaStyle>;
    colors: Map<string, FillColor>;
    panelFill?: string; // cor dos retângulos vazios com preenchimento (caixa desenhada por trás do texto), ver scanPanelFill
    asteriskNotes?: boolean; // notas do documento numeradas com asterisco (Resources/Preferences.xml → FootnoteOption)
}

export const NO_STYLES: IdmlStyles = { charStyles: new Map(), paraIndents: new Map(), colors: new Map() };

export async function readIdmlStyles(zip: JSZip): Promise<IdmlStyles> {
    const colors = await scanColors(zip);
    const prefs = await zip.file('Resources/Preferences.xml')?.async('string') ?? '';
    // shortcut: todas saem como "*" (no InDesign a 2.ª nota da mesma página seria "**"); contar por página se aparecer um livro assim.
    const asteriskNotes = /<FootnoteNumberingStyle\b[^>]*>Asterisks</.test(prefs);
    return { asteriskNotes, charStyles: await scanCharStyles(zip), paraIndents: await scanParaIndents(zip), colors, panelFill: await scanPanelFill(zip, colors) };
}

// Caixa cinzenta desenhada como retângulo vazio por trás do texto (não é sombreado do parágrafo): a cor mais usada nesses
// retângulos, já resolvida. Os parágrafos que lá ficam não se sabem pelo IDML (posição calculada pelo InDesign) — ver paragraphShade.
async function scanPanelFill(zip: JSZip, colors: Map<string, FillColor>): Promise<string | undefined> {
    const count = new Map<string, number>();
    for (const f of zip.file(/^Spreads\/.*\.xml$/)) {
        for (const m of (await f.async('string')).matchAll(/<Rectangle\b([^>]*)>([\s\S]*?)<\/Rectangle>/g)) {
            if (/<(Image|PDF|EPS|PICT|WMF|ImportedPage)\b/.test(m[2])) continue;
            const fill = resolveFillColor({ ...NO_STYLES, colors }, /\bFillColor="([^"]*)"/.exec(m[1])?.[1] ?? null, /\bFillTint="([^"]*)"/.exec(m[1])?.[1] ?? null);
            if (fill && fill !== 'rgb(255,255,255)') count.set(fill, (count.get(fill) ?? 0) + 1);
        }
    }
    return [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
}

// FontStyle/Capitalization definidos no ESTILO DE CARÁCER (Resources/Styles.xml), aplicados
// via AppliedCharacterStyle sem atributo no run (ex. CharacterStyle/Bold -> FontStyle="Bold",
// versaletes -> Capitalization="SmallCaps"). Sem isto, negrito/itálico/versaletes perdiam-se.
// ponytail: estado por idmlZip (extractIdml é sequencial e repõe-no antes de renderizar cada um).

async function scanCharStyles(zip: JSZip): Promise<Map<string, CharStyle>> {
    const xml = await zip.file('Resources/Styles.xml')?.async('string') ?? '';
    const map = new Map<string, CharStyle>();
    for (const m of xml.matchAll(/<CharacterStyle\b([^>]*)>/g)) {
        const self = /\bSelf="([^"]*)"/.exec(m[1])?.[1];
        if (!self) continue;
        const fontStyle = /\bFontStyle="([^"]*)"/.exec(m[1])?.[1];
        const cap = /\bCapitalization="([^"]*)"/.exec(m[1])?.[1];
        const position = /\bPosition="([^"]*)"/.exec(m[1])?.[1];
        // Tamanho e cor: só para o aspeto mostrado na importação (estilo novo c-…); o render não os usa.
        const pointSize = Number(/\bPointSize="([^"]*)"/.exec(m[1])?.[1]) || undefined;
        const fill = /\bFillColor="([^"]*)"/.exec(m[1])?.[1];
        if (fontStyle || cap || position || pointSize || fill) map.set(self, { fontStyle, cap, position, pointSize, fill });
    }
    return map;
}

// Cor de preenchimento das células de tabela (Resources/Graphic.xml) — CMYK ou RGB.
// ponytail: estado por idmlZip, mesmo padrão de CHAR_STYLES/PARA_INDENTS.

async function scanColors(zip: JSZip): Promise<Map<string, { space: 'CMYK' | 'RGB'; values: number[] }>> {
    const xml = await zip.file('Resources/Graphic.xml')?.async('string') ?? '';
    const map = new Map<string, { space: 'CMYK' | 'RGB'; values: number[] }>();
    for (const m of xml.matchAll(/<Color\b([^>]*)\/>/g)) {
        const self = /\bSelf="([^"]*)"/.exec(m[1])?.[1];
        const space = /\bSpace="([^"]*)"/.exec(m[1])?.[1];
        const colorValue = /\bColorValue="([^"]*)"/.exec(m[1])?.[1];
        if (!self || !colorValue || (space !== 'CMYK' && space !== 'RGB')) continue;
        map.set(self, { space, values: colorValue.split(' ').map(Number) });
    }
    return map;
}

// FillColor/FillTint de uma célula de tabela → "rgb(r,g,b)" CSS, ou '' sem preenchimento
// ("Swatch/None", cor desconhecida, ou tint 0). Tint = mistura com o papel (branco): reduz cada
// componente proporcionalmente antes de converter CMYK→RGB (fórmula standard: R=255(1-C)(1-K)).
export function resolveFillColor(styles: IdmlStyles, colorRef: string | null, tintAttr: string | null): string {
    if (!colorRef || colorRef === 'Swatch/None' || colorRef === 'Color/None') return '';
    const raw = parseFloat(tintAttr ?? '100') || 0;
    const tint = (raw < 0 ? 100 : raw) / 100; // -1 = tom não definido no InDesign = 100%
    if (tint <= 0) return '';
    const def = styles.colors.get(colorRef);
    if (!def) return '';
    if (def.space === 'RGB') {
        const [r, g, b] = def.values;
        const mix = (c: number) => Math.round(255 - (255 - c) * tint);
        return `rgb(${mix(r)},${mix(g)},${mix(b)})`;
    }
    const [c, m, y, k] = def.values.map(v => (v / 100) * tint);
    const rgb = (a: number) => Math.round(255 * (1 - a) * (1 - k));
    return `rgb(${rgb(c)},${rgb(m)},${rgb(y)})`;
}

// Recuo de parágrafo (LeftIndent/FirstLineIndent, em PONTOS) definido no estilo de parágrafo
// (Resources/Styles.xml). Honrado como margin-left + text-indent (hanging quando First<0).
// ponytail: pt→em com divisor fixo 12 (corpo não tem PointSize fiável nos runs); afinar se preciso.


async function scanParaIndents(zip: JSZip): Promise<Map<string, ParaStyle>> {
    const xml = await zip.file('Resources/Styles.xml')?.async('string') ?? '';
    const map = new Map<string, ParaStyle>();
    for (const m of xml.matchAll(/<ParagraphStyle\b([^>]*)>/g)) {
        const self = /\bSelf="([^"]*)"/.exec(m[1])?.[1];
        if (!self) continue;
        const left = parseFloat(/\bLeftIndent="([^"]*)"/.exec(m[1])?.[1] || '0') || 0;
        const first = parseFloat(/\bFirstLineIndent="([^"]*)"/.exec(m[1])?.[1] || '0') || 0;
        // FontStyle no estilo de PARÁGRAFO (ex. Num2 Bold) → herdado pelos runs sem override
        // próprio (o marcador "a)"/"i)" das alíneas; o corpo tem FontStyle="Roman" explícito).
        const fontStyle = /\bFontStyle="([^"]*)"/.exec(m[1])?.[1];
        // Capitalization também pode vir definida no ESTILO DE PARÁGRAFO (não só no run/estilo de
        // carácter, ver CHAR_STYLES) — ex. um título "CAD AUT_TIT" com Capitalization="SmallCaps"
        // na própria definição do ParagraphStyle; sem este fallback saía em minúsculas.
        const cap = /\bCapitalization="([^"]*)"/.exec(m[1])?.[1];
        // Espaço antes/depois do parágrafo, em pontos (SpaceBefore/SpaceAfter do InDesign).
        const spaceBefore = parseFloat(/\bSpaceBefore="([^"]*)"/.exec(m[1])?.[1] || '0') || 0;
        const spaceAfter = parseFloat(/\bSpaceAfter="([^"]*)"/.exec(m[1])?.[1] || '0') || 0;
        // Cor de texto do estilo de parágrafo (ex. estilo "numeros" a Color/Paper, numeral sobre caixa preta).
        const fill = /\bFillColor="([^"]*)"/.exec(m[1])?.[1];
        // Sombreado do parágrafo: a cor pode vir como atributo ou como <ParagraphShadingColor> filho do estilo.
        const shadingOn = /\bParagraphShadingOn="([^"]*)"/.exec(m[1])?.[1];
        const block = xml.slice(m.index, xml.indexOf('</ParagraphStyle>', m.index));
        const shading: ParaShading | undefined = shadingOn === undefined ? undefined : {
            on: shadingOn === 'true',
            tint: /\bParagraphShadingTint="([^"]*)"/.exec(m[1])?.[1],
            color: /\bParagraphShadingColor="([^"]*)"/.exec(m[1])?.[1] ?? /<ParagraphShadingColor[^>]*>([^<]*)</.exec(block)?.[1],
        };
        if (left || first || fontStyle || cap || spaceBefore || spaceAfter || fill || shading) map.set(self, { left, first, fontStyle, cap, spaceBefore, spaceAfter, fill, shading });
    }
    return map;
}

// Aspeto de cada estilo de parágrafo (Resources/Styles.xml), com a herança BasedOn resolvida — para a sugestão de
// estilos da IA na importação (o render usa scanParaIndents, que lê só o próprio estilo). Medidas em pontos.
export type ParaLook = {
    pointSize?: number; justification?: string; fontStyle?: string; cap?: string;
    left?: number; first?: number; spaceBefore?: number; spaceAfter?: number; fill?: string;
};
const LOOK_ATTRS: [keyof ParaLook, string, boolean][] = [
    ['pointSize', 'PointSize', true], ['justification', 'Justification', false], ['fontStyle', 'FontStyle', false],
    ['cap', 'Capitalization', false], ['left', 'LeftIndent', true], ['first', 'FirstLineIndent', true],
    ['spaceBefore', 'SpaceBefore', true], ['spaceAfter', 'SpaceAfter', true], ['fill', 'FillColor', false],
];

/** Nome do estilo (o que `styleName` dá ao AppliedParagraphStyle) → aspeto, já com o que herda dos estilos-base. */
export async function readParaLooks(zip: JSZip): Promise<Map<string, ParaLook>> {
    const xml = await zip.file('Resources/Styles.xml')?.async('string') ?? '';
    const own = new Map<string, { look: ParaLook; basedOn?: string }>();
    for (const m of xml.matchAll(/<ParagraphStyle\b([^>]*?)(\/>|>([\s\S]*?)<\/ParagraphStyle>)/g)) {
        const self = /\bSelf="([^"]*)"/.exec(m[1])?.[1];
        if (!self) continue;
        const look: ParaLook = {};
        for (const [key, attr, num] of LOOK_ATTRS) {
            const v = new RegExp(`\\b${attr}="([^"]*)"`).exec(m[1])?.[1];
            if (v === undefined) continue;
            (look as Record<string, unknown>)[key] = num ? parseFloat(v) || 0 : v;
        }
        // <BasedOn type="object">ParagraphStyle/X</BasedOn> ou type="string" com o id sem o prefixo
        const base = /<BasedOn[^>]*>([^<]*)<\/BasedOn>/.exec(m[3] ?? '')?.[1];
        own.set(self, { look, basedOn: base ? (base.startsWith('ParagraphStyle/') ? base : `ParagraphStyle/${base}`) : undefined });
    }
    const resolved = new Map<string, ParaLook>();
    const resolve = (self: string, seen: Set<string>): ParaLook => {
        const hit = resolved.get(self);
        if (hit) return hit;
        const s = own.get(self);
        if (!s) return {};
        seen.add(self);
        const inherited = s.basedOn && !seen.has(s.basedOn) ? resolve(s.basedOn, seen) : {};
        const look = { ...inherited, ...s.look };
        resolved.set(self, look);
        return look;
    };
    const out = new Map<string, ParaLook>();
    for (const self of own.keys()) out.set(self.split('/').pop() || '', resolve(self, new Set()));
    return out;
}

const round = (n: number) => String(Math.round(n * 100) / 100);
const hex = (rgb: string) => '#' + (rgb.match(/\d+/g) ?? []).map((c) => Number(c).toString(16).padStart(2, '0')).join('');

/**
 * Aspeto → declarações CSS (só propriedades de STYLE_PROPS e valores sem parênteses, o que planStyles aceita). Medidas em em
 * relativas ao corpo (`bodyPt`, o tamanho do estilo mais usado). O que é igual ao corpo (tamanho, preto, justificado) não sai.
 */
export function paraLookToCss(look: ParaLook, bodyPt: number, styles: IdmlStyles): Record<string, string> {
    const css: Record<string, string> = {};
    const em = (pt?: number) => (pt && Math.abs(pt) >= 0.5 ? `${round(pt / bodyPt)}em` : '');
    if (look.pointSize && Math.abs(look.pointSize / bodyPt - 1) > 0.04) css['font-size'] = `${round(look.pointSize / bodyPt)}em`;
    const align = { CenterAlign: 'center', RightAlign: 'right', LeftAlign: 'left', CenterJustified: 'center' }[look.justification ?? ''];
    if (align) css['text-align'] = align;
    if (/bold|black|heavy|semibold/i.test(look.fontStyle ?? '')) css['font-weight'] = 'bold';
    if (/italic|oblique/i.test(look.fontStyle ?? '')) css['font-style'] = 'italic';
    if (look.cap === 'AllCaps') css['text-transform'] = 'uppercase';
    if (look.cap === 'SmallCaps' || look.cap === 'CapToSmallCap') css['font-variant'] = 'small-caps';
    const left = em(look.left), first = em(look.first), top = em(look.spaceBefore), bottom = em(look.spaceAfter);
    if (left) css['margin-left'] = left;
    if (first) css['text-indent'] = first;
    if (top) css['margin-top'] = top;
    if (bottom) css['margin-bottom'] = bottom;
    const color = look.fill ? resolveFillColor(styles, look.fill, null) : '';
    if (color && color !== 'rgb(0,0,0)') css['color'] = hex(color);
    return css;
}

import type JSZip from 'jszip';

// Estilos lidos de UM pacote IDML (Resources/Styles.xml + Graphic.xml): o que as histórias precisam para
// traduzir negrito/itálico/versaletes (estilos de carácter), recuos e espaçamento (estilos de parágrafo) e
// cores de preenchimento das células de tabela. Lido por idmlZip — antes eram variáveis globais do módulo.
export type CharStyle = { fontStyle?: string; cap?: string; position?: string };
// `shading` = sombreado de parágrafo do estilo (caixa de fundo, ex. o destaque cinzento claro): ligado, cor (ref. do swatch) e tom (%).
export type ParaShading = { on: boolean; color?: string; tint?: string };
export type ParaStyle = { left: number; first: number; fontStyle?: string; cap?: string; spaceBefore: number; spaceAfter: number; fill?: string; shading?: ParaShading };
export type FillColor = { space: 'CMYK' | 'RGB'; values: number[] };

export interface IdmlStyles {
    charStyles: Map<string, CharStyle>;
    paraIndents: Map<string, ParaStyle>;
    colors: Map<string, FillColor>;
    panelFill?: string; // cor dos retângulos vazios com preenchimento (caixa desenhada por trás do texto), ver scanPanelFill
}

export const NO_STYLES: IdmlStyles = { charStyles: new Map(), paraIndents: new Map(), colors: new Map() };

export async function readIdmlStyles(zip: JSZip): Promise<IdmlStyles> {
    const colors = await scanColors(zip);
    return { charStyles: await scanCharStyles(zip), paraIndents: await scanParaIndents(zip), colors, panelFill: await scanPanelFill(zip, colors) };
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

async function scanCharStyles(zip: JSZip): Promise<Map<string, { fontStyle?: string; cap?: string; position?: string }>> {
    const xml = await zip.file('Resources/Styles.xml')?.async('string') ?? '';
    const map = new Map<string, { fontStyle?: string; cap?: string; position?: string }>();
    for (const m of xml.matchAll(/<CharacterStyle\b([^>]*)>/g)) {
        const self = /\bSelf="([^"]*)"/.exec(m[1])?.[1];
        if (!self) continue;
        const fontStyle = /\bFontStyle="([^"]*)"/.exec(m[1])?.[1];
        const cap = /\bCapitalization="([^"]*)"/.exec(m[1])?.[1];
        const position = /\bPosition="([^"]*)"/.exec(m[1])?.[1];
        if (fontStyle || cap || position) map.set(self, { fontStyle, cap, position });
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

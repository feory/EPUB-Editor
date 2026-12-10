// Estilos de CARÁCTER do IDML na importação: o utilizador escolhe, por estilo, o que ele passa a ser no editor. Vivem no mesmo
// mapeamento dos estilos de parágrafo (DocxStyleMapping), com a chave completa "CharacterStyle/…" (a dos parágrafos é o nome
// sem prefixo, nunca colidem); o destino vai em `char` e um estilo novo em `custom` (classe c-…, criada no CSS do livro).
import type { DocxStyleMapEntry } from '../document-importer';
import { charStyles } from '../../../utils/user-styles';
import { paraLookToCss, type CharStyle, type IdmlStyles } from './styles';
import { snapFontSize } from './suggestions';

export const CHAR_KEY = 'CharacterStyle/';
export const isCharKey = (key: string) => key.startsWith(CHAR_KEY);

/** Formatação que substitui a do run (FontStyle/Capitalization/Position do story.ts) e a classe a juntar; null = como hoje. */
export interface CharOverride { fs: string; cap: string; pos: string; cls: string }

export function charOverride(entry: DocxStyleMapEntry | undefined): CharOverride | null {
    if (!entry) return null;
    const none = { fs: '', cap: '', pos: '', cls: '' };
    if (entry.custom) return { ...none, cls: entry.custom.cls };
    switch (entry.char) {
        case 'plain': return none;
        case 'em': return { ...none, fs: 'Italic' };
        case 'strong': return { ...none, fs: 'Bold' };
        case 'small-caps': return { ...none, cap: 'SmallCaps' };
        case 'sup': return { ...none, pos: 'Superscript' };
        case 'sub': return { ...none, pos: 'Subscript' };
        default: return null;
    }
}

/** Estilo de carácter novo (c-…) com o aspeto do estilo do InDesign; null se o aspeto não tem nada que se mantenha. */
export function customCharStyle(key: string, css: Record<string, string>): { cls: string; body: string } | null {
    const body = Object.entries(css).map(([k, v]) => `${k}: ${v};`).join(' ');
    const cls = charStyles.classOf(key.slice(key.lastIndexOf('/') + 1));
    return body && cls ? { cls, body } : null;
}

/** Aspeto de um estilo de carácter em CSS (tamanho arredondado aos do editor; expoente/índice ficam de fora: são destinos). */
export function charLookCss(def: CharStyle, bodyPt: number, styles: IdmlStyles): Record<string, string> {
    return snapFontSize(paraLookToCss({ fontStyle: def.fontStyle, cap: def.cap, pointSize: def.pointSize, fill: def.fill }, bodyPt, styles));
}

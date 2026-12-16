// Aspeto de um elemento (caixa, grelha, tabela, bloco de texto): a tradução entre o valor de um controlo e o CSS.
// Lê-se pela mesma tabela de campos com que se escreve; o que é próprio de cada alvo fica no módulo dele.

/** 'text' = tal como está; 'color' = #rrggbb para o <input type="color">; 'px' | 'em' | '%' = número com essa unidade. */
export type Kind = 'text' | 'color' | 'px' | 'em' | '%';
export type Fields<T> = { [K in keyof T]?: readonly [css: string, kind: Kind] };

export interface StyleDom { setStyle(el: HTMLElement, name: string, value: string | null): void }

/** "rgb(255, 224, 102)" | "#ffe066" | "#abc" → "#rrggbb"; o resto (nomes, transparent) → ''. */
export function toHex(v: string): string {
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v.trim());
    if (hex) return `#${hex[1].length === 3 ? hex[1].replace(/./g, '$&$&') : hex[1]}`.toLowerCase();
    const m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(v.trim());
    return m ? `#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('')}` : '';
}

/** Cor para mostrar num controlo. O que o seletor não representa (nome, transparência) fica como está, para não se perder. */
export const hexColor = (v: string): string => (/^rgba/i.test(v) ? v : toHex(v) || v);

export function readStyles<T>(get: (css: string) => string, fields: Fields<T>): T {
    return Object.fromEntries(Object.entries(fields).map(([key, field]) => {
        const [css, kind] = field as [string, Kind];
        const v = get(css);
        return [key, kind === 'text' ? v : kind === 'color' ? hexColor(v) : v ? parseFloat(v) : null];
    })) as T;
}

export const styleOf = (el: HTMLElement) => (css: string) => el.style.getPropertyValue(css);

/** O valor CSS de um campo; null = remover. */
export const cssValue = (kind: Kind, v: unknown): string | null =>
    v === null || v === undefined || v === '' ? null : kind === 'text' || kind === 'color' ? String(v) : `${v}${kind}`;

/** Escreve só os campos presentes em `patch`. */
export function writeStyles<T>(dom: StyleDom, el: HTMLElement, fields: Fields<T>, patch: Partial<T>): void {
    for (const key of Object.keys(patch) as Array<keyof T>) {
        const field = fields[key];
        if (field) dom.setStyle(el, field[0], cssValue(field[1], patch[key]));
    }
}

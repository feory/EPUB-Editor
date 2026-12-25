// O CSS das classes de um EPUB antigo: que classes têm o MESMO aspeto (nomes diferentes, regras iguais) e que estilo do
// editor se parece com ele. Só regras simples ("p.p5", ".indent"): as compostas não são o estilo de uma classe por si.

export interface ClassStyle {
    signature: string; // igual em duas classes = mesmo aspeto ('' = sem CSS)
    target: string;    // estilo(s) do editor mais parecido(s); '' = nenhum
}

const NO_STYLE: ClassStyle = { signature: '', target: '' };
const BLOCK_TAG = /^(?:p|h[1-6]|li|blockquote)?$/; // '' = ".classe", sem tag

/** Medida em em (px/pt → 16px/12pt por em); sem medida reconhecível → undefined. */
function toEm(value: string | undefined): number | undefined {
    const m = value?.match(/^(-?[\d.]+)(em|rem|px|pt|%)?$/);
    if (!m) return undefined;
    const n = parseFloat(m[1]);
    if (!m[2]) return n === 0 ? 0 : undefined;
    return n / ({ px: 16, pt: 12, '%': 100 }[m[2]] ?? 1);
}

/** Um lado de margin/padding: a propriedade própria ou a abreviada ("0px 0px 12px 0px"). */
function side(decl: Map<string, string>, prop: 'margin' | 'padding', name: 'top' | 'left'): number {
    const parts = decl.get(prop)?.split(' ') ?? [];
    const short = name === 'top' ? parts[0] : parts[3] ?? parts[1] ?? parts[0];
    return toEm(decl.get(`${prop}-${name}`) ?? short) ?? 0;
}

function closestTarget(tags: Set<string>, decl: Map<string, string>): string {
    const size = toEm(decl.get('font-size')) ?? 1;
    const small = size < 1;
    // <div> que não se parte entre páginas (ex. "naoQuebra") = a "União" do editor.
    if (tags.has('div') && [decl.get('page-break-inside'), decl.get('break-inside')].includes('avoid')) return 'noBreak';
    if (![...tags].every(t => BLOCK_TAG.test(t))) {
        // Em linha (span): capitular ou texto pequeno; o resto são estilos de parágrafo.
        if (tags.has('span') && decl.get('float') === 'left' && size >= 2) return 'drop-cap';
        return small ? 'p-small' : '';
    }
    if (side(decl, 'margin', 'left') >= 1.5) return 'p-quote'; // bloco recolhido; já traz a letra mais pequena
    const out: string[] = [];
    const top = side(decl, 'margin', 'top') + side(decl, 'padding', 'top');
    if (top >= 1 && top <= 3) out.push('p-top'); // mais do que isso é a abertura do capítulo, não um espaço entre parágrafos
    const indent = toEm(decl.get('text-indent'));
    if (decl.get('text-align') === 'center') out.push('p-center');
    else if (indent !== undefined) out.push(indent > 0 ? 'p-indent' : 'p-non-indent');
    const bold = /^(?:bold|bolder|[6-9]00)$/.test(decl.get('font-weight') ?? '');
    const italic = /^(?:italic|oblique)$/.test(decl.get('font-style') ?? '');
    if (bold || italic) out.push(bold && italic ? 'p-bold-italic' : bold ? 'p-bold' : 'p-italic');
    if (small) out.push('p-small');
    return out.join(' ');
}

/** Estilo de cada classe do CSS. Classe que não venha no mapa não tem CSS (`styleOf`). */
export function parseClassStyles(css: string): Map<string, ClassStyle> {
    const rules = new Map<string, { tags: Set<string>; decl: Map<string, string> }>();
    for (const [, selectors, body] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        for (const selector of selectors.split(',')) {
            const m = selector.trim().match(/^([a-z][a-z0-9]*)?\.([^\s.:#>+~[\]()*]+)$/i);
            if (!m) continue;
            const rule = rules.get(m[2]) ?? { tags: new Set<string>(), decl: new Map<string, string>() };
            rules.set(m[2], rule);
            rule.tags.add((m[1] ?? '').toLowerCase());
            for (const d of body.split(';')) {
                const colon = d.indexOf(':');
                if (colon < 0) continue;
                // "1.0em" e "1em" são a mesma medida; o !important não muda o aspeto da classe
                const value = d.slice(colon + 1).toLowerCase().replace('!important', '').trim().replace(/\s+/g, ' ')
                    .replace(/(^|[\s(-])(\d*\.?\d+)(?=em|rem|px|pt|%|\s|$)/g, (_, before, n) => before + parseFloat(n));
                rule.decl.set(d.slice(0, colon).trim().toLowerCase(), value);
            }
        }
    }
    return new Map([...rules].map(([name, { tags, decl }]) => [name, decl.size ? {
        signature: `${[...tags].sort().join(',')}{${[...decl].map(([k, v]) => `${k}:${v}`).sort().join(';')}}`,
        target: closestTarget(tags, decl),
    } : NO_STYLE]));
}

export const styleOf = (styles: Map<string, ClassStyle>, name: string): ClassStyle => styles.get(name) ?? NO_STYLE;

/** Classes com o mesmo `group` juntas, os grupos mais usados primeiro; sem `group`, cada uma fica sozinha. */
export function groupClasses<T extends { name: string; count: number; group?: string }>(classes: T[]): { classes: T[]; count: number }[] {
    const groups = new Map<string, T[]>();
    for (const c of classes) {
        const key = c.group === undefined ? `=${c.name}` : `{${c.group}`;
        groups.set(key, [...(groups.get(key) ?? []), c]);
    }
    return [...groups.values()]
        .map(members => ({ classes: members, count: members.reduce((n, c) => n + c.count, 0) }))
        .sort((a, b) => b.count - a.count);
}

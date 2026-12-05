// Escolhas do utilizador sobre o mapa sugerido, validadas: a CLI do skill (args.ts) e o assistente da página inicial
// usam estas, por isso um alvo que a tradução ignoraria é erro nos dois lados.
import { OWN_STYLE, type BookMap } from './commands';

/** 13 algarismos (hífenes e espaços à parte) com o dígito de controlo certo. */
export function isIsbn13(value: string) {
    const digits = value.replace(/[\s-]/g, '');
    return /^97[89]\d{10}$/.test(digits) && [...digits].reduce((sum, d, i) => sum + Number(d) * (i % 2 ? 3 : 1), 0) % 10 === 0;
}

const SPAN_TARGETS = ['i', 'b', 'u', 'sup', 'sub', 'small-caps', 'drop-cap', '__remove__'];

/** Aplica os alvos pedidos ao mapa sugerido; um alvo que a tradução ignoraria é erro. */
export function applyTargets(map: BookMap, targets: [string, string][], vocabulary: Set<string>) {
    for (const [key, target] of targets) {
        const entry = map.classes[key];
        if (!entry) throw new Error(`o livro não tem ${key}`);
        const valid = (t: string) => key.startsWith('span.') ? SPAN_TARGETS.includes(t)
            : /^h[1-6]$/.test(t) || t === '__remove__' || t === OWN_STYLE || vocabulary.has(t);
        const bad = target.split(/\s+/).filter(Boolean).find(t => !valid(t));
        if (bad) throw new Error(`${key}: alvo desconhecido "${bad}"`);
        entry.target = target;
    }
}

// Opções da CLI: tudo o que não se reconhece é erro (uma opção mal escrita nunca é ignorada).
import { readFileSync } from 'node:fs';
import type { Alts } from '../../../src/services/indesign/alt-texts';
import { OWN_STYLE, type BookMap } from './commands';

export const USAGE = 'uso: bun optimize.ts analyze <livro.epub> | validate <livro.epub> | images <livro.epub> <pasta> '
    + '| alt <livro.epub> <sugestoes.json> | convert <livro.epub> '
    + '[--juntar-br] [--mover-notas] [--alvo=<tag.classe>=<alvo>] [--estilo=<classe>] [--altura-imagens=<1-100>] [--alt=<aprovados.json>] [--titulo=<título>] [--autor=<autor>] [--editora=<editora>] [--isbn=<ISBN-13>]';

// 13 algarismos (hífenes e espaços à parte) com o dígito de controlo certo
function isIsbn13(value: string) {
    const digits = value.replace(/[\s-]/g, '');
    return /^97[89]\d{10}$/.test(digits) && [...digits].reduce((sum, d, i) => sum + Number(d) * (i % 2 ? 3 : 1), 0) % 10 === 0;
}

export function parseArgs([cmd, file, ...flags]: string[]) {
    if (!file || !['analyze', 'convert', 'validate', 'images', 'alt'].includes(cmd)) throw new Error(USAGE);
    const args = { cmd, file, joinLineBreaks: false, moveEndnotes: false, targets: [] as [string, string][],
        imageHeight: undefined as number | undefined, altFile: undefined as string | undefined, extra: undefined as string | undefined,
        title: undefined as string | undefined, author: undefined as string | undefined,
        publisher: undefined as string | undefined, isbn: undefined as string | undefined };
    if (cmd === 'images' || cmd === 'alt') { // 2.º argumento: pasta das imagens / ficheiro das sugestões
        if (flags.length !== 1 || flags[0].startsWith('--')) throw new Error(USAGE);
        return { ...args, extra: flags[0] };
    }
    if (cmd !== 'convert' && flags.length) throw new Error(`${cmd} não tem opções: ${flags.join(' ')}`);
    for (const flag of flags) {
        const [, name, value] = flag.match(/^--([^=]+)(?:=(.*))?$/) ?? [];
        const target = name === 'alvo' ? value?.match(/^((?:p|h[1-6]|span)\.[^=]+)=(.*)$/) : null;
        if (flag === '--juntar-br') args.joinLineBreaks = true;
        else if (flag === '--mover-notas') args.moveEndnotes = true;
        else if (target) args.targets.push([target[1], target[2]]);
        else if (name === 'estilo' && value) args.targets.push([`p.${value}`, OWN_STYLE]);
        else if (name === 'alt' && value) args.altFile = value;
        else if (name === 'titulo' && value?.trim()) args.title = value.trim();
        else if (name === 'autor' && value?.trim()) args.author = value.trim();
        else if (name === 'editora' && value?.trim()) args.publisher = value.trim();
        else if (name === 'isbn' && isIsbn13(value ?? '')) args.isbn = value!.replace(/[\s-]/g, '');
        else if (name === 'altura-imagens' && Number(value) >= 1 && Number(value) <= 100) args.imageHeight = Number(value);
        else throw new Error(`opção inválida: ${flag}\n${USAGE}`);
    }
    return args;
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

/** Ficheiro de textos alternativos (sugestões ou aprovados); o erro diz numa frase o que está mal. */
export function readAlts(path: string): Alts {
    try {
        const data = JSON.parse(readFileSync(path, 'utf8'));
        const object = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v);
        if (!object(data) || !Object.values(data).every(object)) throw new Error('esperava { "<imagem>": { "alt": "…" } }');
        return data as Alts;
    } catch (e) {
        const missing = (e as { code?: string }).code === 'ENOENT';
        throw new Error(`${path}: ${missing ? 'o ficheiro não existe' : `não é um ficheiro de textos alternativos válido (${(e as Error).message})`}`, { cause: e });
    }
}

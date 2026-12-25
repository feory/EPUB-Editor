// Opções da CLI: tudo o que não se reconhece é erro (uma opção mal escrita nunca é ignorada).
import { readFileSync } from 'node:fs';
import type { Alts } from '../../../src/services/indesign/alt-texts';
import { OWN_STYLE } from '../../../src/services/indesign/commands';
import { applyTargets, isIsbn13 } from '../../../src/services/indesign/targets';

export { applyTargets };

export const USAGE = 'uso: bun optimize.ts analyze <livro.epub> | validate <livro.epub> | images <livro.epub> <pasta> '
    + '| alt <livro.epub> <sugestoes.json> | apply-alt <livro.epub> <aprovados.json> | fix <livro.epub> | notes <livro.epub> [--apagar-notas-sem-chamada] | clean <livro.epub> [--juntar-br] [--substituir=<de>=<para>] [--mover-notas] [--apagar-notas-sem-chamada] [--forcar] [--alt=…] [--titulo=…] [--autor=…] [--editora=…] [--isbn=…] [--lingua=…] | convert <livro.epub> '
    + '[--juntar-br] [--substituir=<de>=<para>] [--forcar] [--mover-notas] [--alvo=<tag.classe>=<alvo>] [--estilo=<classe>] [--altura-imagens=<1-100>] [--alt=<aprovados.json>] [--titulo=<título>] [--autor=<autor>] [--editora=<editora>] [--isbn=<ISBN-13>] [--lingua=<pt-PT>]';

export function parseArgs([cmd, file, ...flags]: string[]) {
    if (!file || !['analyze', 'convert', 'clean', 'validate', 'images', 'alt', 'apply-alt', 'fix', 'notes'].includes(cmd)) throw new Error(USAGE);
    const args = { cmd, file, joinLineBreaks: false, moveEndnotes: false, dropUnlinkedNotes: false, replacements: [] as [string, string][], force: false, targets: [] as [string, string][],
        imageHeight: undefined as number | undefined, altFile: undefined as string | undefined, extra: undefined as string | undefined,
        title: undefined as string | undefined, author: undefined as string | undefined,
        publisher: undefined as string | undefined, isbn: undefined as string | undefined, language: undefined as string | undefined };
    if (cmd === 'images' || cmd === 'alt' || cmd === 'apply-alt') { // 2.º argumento: pasta das imagens / ficheiro das sugestões
        if (flags.length !== 1 || flags[0].startsWith('--')) throw new Error(USAGE);
        return { ...args, extra: flags[0] };
    }
    if (!['convert', 'clean', 'notes'].includes(cmd) && flags.length) throw new Error(`${cmd} não tem opções: ${flags.join(' ')}`);
    for (const flag of flags) {
        const [, name, value] = flag.match(/^--([^=]+)(?:=(.*))?$/) ?? [];
        // clean só limpa: o que mexe nas classes ou no tamanho das imagens é da adaptação ao editor (convert)
        if ((cmd === 'clean' || cmd === 'notes') && ['alvo', 'estilo', 'altura-imagens'].includes(name)) throw new Error(`clean não tem a opção --${name} (é do convert)\n${USAGE}`);
        const target = name === 'alvo' ? value?.match(/^((?:p|h[1-6]|span)\.[^=]+)=(.*)$/) : null;
        if (flag === '--juntar-br') args.joinLineBreaks = true;
        else if (flag === '--forcar') args.force = true;
        else if (flag === '--mover-notas') args.moveEndnotes = true;
        else if (name === 'substituir' && value?.includes('=') && value.split('=')[0]) args.replacements.push([value.slice(0, value.indexOf('=')), value.slice(value.indexOf('=') + 1)]);
        else if (flag === '--apagar-notas-sem-chamada') { args.moveEndnotes = true; args.dropUnlinkedNotes = true; }
        else if (target) args.targets.push([target[1], target[2]]);
        else if (name === 'estilo' && value) args.targets.push([`p.${value}`, OWN_STYLE]);
        else if (name === 'alt' && value) args.altFile = value;
        else if (name === 'titulo' && value?.trim()) args.title = value.trim();
        else if (name === 'autor' && value?.trim()) args.author = value.trim();
        else if (name === 'editora' && value?.trim()) args.publisher = value.trim();
        else if (name === 'lingua' && /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(value ?? '')) args.language = value;
        else if (name === 'isbn' && isIsbn13(value ?? '')) args.isbn = value!.replace(/[\s-]/g, '');
        else if (name === 'altura-imagens' && Number(value) >= 1 && Number(value) <= 100) args.imageHeight = Number(value);
        else throw new Error(`opção inválida: ${flag}\n${USAGE}`);
    }
    return args;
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

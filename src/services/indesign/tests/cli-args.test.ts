// Opções da CLI do skill (.claude/skills/epub-indesign): erro antes de ler ou gravar, nunca ignorar.
import { test, expect } from 'bun:test';
import { parseArgs, applyTargets } from '../../../../.claude/skills/epub-indesign/args';
import { OWN_STYLE, type BookMap } from '../commands';

const map = (): BookMap => ({ classes: { 'p.subtitulo': { target: '' }, 'span.Italico': { target: '' } } });
const VOCAB = new Set(['p-center', 'p-bold']);

test('parseArgs: lê as opções do convert', () => {
    expect(parseArgs(['convert', 'a.epub', '--mover-notas', '--juntar-br', '--estilo=x', '--alvo=p.y=p-center p-bold', '--alvo=p.z=', '--altura-imagens=60', '--alt=a.json']))
        .toEqual({ cmd: 'convert', file: 'a.epub', moveEndnotes: true, joinLineBreaks: true, imageHeight: 60, altFile: 'a.json', extra: undefined,
            targets: [['p.x', OWN_STYLE], ['p.y', 'p-center p-bold'], ['p.z', '']] });
});

test('parseArgs: opção desconhecida, mal escrita ou fora do convert dá erro', () => {
    for (const argv of [['convert', 'a.epub', '--mover-nota'], ['convert', 'a.epub', '--juntar-br=1'], ['convert', 'a.epub', 'p.x=h3'],
        ['convert', 'a.epub', '--alvo=p.x'], ['convert', 'a.epub', '--estilo='], ['convert', 'a.epub', '--altura-imagens=0'],
        ['convert', 'a.epub', '--altura-imagens=abc'], ['analyze', 'a.epub', '--mover-notas'], ['convert'], ['apagar', 'a.epub'],
        ['convert', 'a.epub', '--alt='], ['images', 'a.epub'], ['alt', 'a.epub', '--x'], ['alt', 'a.epub', 's.json', 'x']]) {
        expect(() => parseArgs(argv)).toThrow();
    }
});

test('parseArgs: images e alt levam um 2.º argumento', () => {
    expect(parseArgs(['images', 'a.epub', 'pasta']).extra).toBe('pasta');
    expect(parseArgs(['alt', 'a.epub', 's.json']).extra).toBe('s.json');
});

test('applyTargets: aplica ao mapa; classe ou alvo inexistente dá erro', () => {
    const m = map();
    applyTargets(m, [['p.subtitulo', 'h3'], ['span.Italico', 'b i']], VOCAB);
    expect([m.classes['p.subtitulo'].target, m.classes['span.Italico'].target]).toEqual(['h3', 'b i']);
    applyTargets(m, [['p.subtitulo', 'p-center p-bold'], ['span.Italico', '__remove__']], VOCAB);
    for (const bad of [['p.nada', 'h3'], ['p.subtitulo', 'h7'], ['p.subtitulo', 'p-nada'], ['span.Italico', 'h3'], ['span.Italico', OWN_STYLE]] as [string, string][]) {
        expect(() => applyTargets(map(), [bad], VOCAB)).toThrow();
    }
});

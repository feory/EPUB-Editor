// Opções da CLI do skill (.claude/skills/epub-indesign): erro antes de ler ou gravar, nunca ignorar.
import { isbnReport } from '../targets';
import { test, expect } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs, applyTargets, readAlts } from '../../../../.claude/skills/epub-indesign/args';
import { OWN_STYLE, type BookMap } from '../commands';

const map = (): BookMap => ({ classes: { 'p.subtitulo': { target: '' }, 'span.Italico': { target: '' } } });
const VOCAB = new Set(['p-center', 'p-bold']);

test('parseArgs: lê as opções do convert', () => {
    expect(parseArgs(['convert', 'a.epub', '--mover-notas', '--juntar-br', '--forcar', '--estilo=x', '--alvo=p.y=p-center p-bold', '--alvo=p.z=', '--altura-imagens=60', '--alt=a.json', '--titulo=O Livro: a=b', '--autor=Ana', '--editora=Edições 70', '--isbn=978-972-44-2975-5']))
        .toEqual({ cmd: 'convert', file: 'a.epub', language: undefined, moveEndnotes: true, dropUnlinkedNotes: false, replacements: [], joinLineBreaks: true, force: true, imageHeight: 60, altFile: 'a.json', extra: undefined, title: 'O Livro: a=b', author: 'Ana', publisher: 'Edições 70', isbn: '9789724429755',
            targets: [['p.x', OWN_STYLE], ['p.y', 'p-center p-bold'], ['p.z', '']] });
});

test('parseArgs: opção desconhecida, mal escrita ou fora do convert dá erro', () => {
    for (const argv of [['convert', 'a.epub', '--mover-nota'], ['convert', 'a.epub', '--juntar-br=1'], ['convert', 'a.epub', 'p.x=h3'],
        ['convert', 'a.epub', '--alvo=p.x'], ['convert', 'a.epub', '--estilo='], ['convert', 'a.epub', '--altura-imagens=0'],
        ['convert', 'a.epub', '--altura-imagens=abc'], ['analyze', 'a.epub', '--mover-notas'], ['convert'], ['apagar', 'a.epub'],
        ['convert', 'a.epub', '--alt='], ['convert', 'a.epub', '--titulo='], ['convert', 'a.epub', '--autor= '], ['convert', 'a.epub', '--editora='], ['convert', 'a.epub', '--isbn=9789724429756'], ['convert', 'a.epub', '--isbn=123'], ['images', 'a.epub'], ['alt', 'a.epub', '--x'], ['alt', 'a.epub', 's.json', 'x']]) {
        expect(() => parseArgs(argv)).toThrow();
    }
});

test('parseArgs: clean aceita só as opções de limpeza; as da adaptação ao editor são erro', () => {
    expect(parseArgs(['clean', 'a.epub', '--juntar-br', '--mover-notas', '--titulo=O Livro'])).toMatchObject({ cmd: 'clean', joinLineBreaks: true, moveEndnotes: true, title: 'O Livro' });
    for (const flag of ['--alvo=p.x=h3', '--estilo=x', '--altura-imagens=60']) expect(() => parseArgs(['clean', 'a.epub', flag])).toThrow('é do convert');
});

test('parseArgs: images e alt levam um 2.º argumento', () => {
    expect(parseArgs(['images', 'a.epub', 'pasta']).extra).toBe('pasta');
    expect(parseArgs(['alt', 'a.epub', 's.json']).extra).toBe('s.json');
});

test('readAlts: ficheiro em falta ou inválido dá uma frase clara', () => {
    expect(() => readAlts('/nao/existe.alt.json')).toThrow('/nao/existe.alt.json: o ficheiro não existe');
    for (const bad of ['{', '[]', 'null', '{"a.png":"texto"}']) {
        const file = join(mkdtempSync(join(tmpdir(), 'alt-')), 'x.alt.json');
        writeFileSync(file, bad);
        expect(() => readAlts(file)).toThrow('não é um ficheiro de textos alternativos válido');
    }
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

test('parseArgs: --forcar existe no convert e no clean, não noutros comandos', () => {
    expect(parseArgs(['clean', 'a.epub', '--forcar']).force).toBe(true);
    expect(parseArgs(['convert', 'a.epub']).force).toBe(false);
    expect(() => parseArgs(['validate', 'a.epub', '--forcar'])).toThrow();
});

test('fix não tem opções; apply-alt leva o ficheiro dos textos', () => {
    expect(parseArgs(['fix', 'l.epub']).cmd).toBe('fix');
    expect(() => parseArgs(['fix', 'l.epub', '--juntar-br'])).toThrow();
    expect(parseArgs(['apply-alt', 'l.epub', 'a.json']).extra).toBe('a.json');
    expect(() => parseArgs(['apply-alt', 'l.epub'])).toThrow();
});

test('parseArgs: --substituir=de=para (o "para" pode ter =, o "de" não pode ser vazio) no convert e no clean', () => {
    expect(parseArgs(['clean', 'a.epub', '--substituir=978-972-44-2997-7=978-972-44-2998-4', '--substituir=a=b=c']).replacements)
        .toEqual([['978-972-44-2997-7', '978-972-44-2998-4'], ['a', 'b=c']]);
    expect(parseArgs(['convert', 'a.epub', '--substituir=x=']).replacements).toEqual([['x', '']]);
    for (const flag of ['--substituir', '--substituir=x', '--substituir==y']) expect(() => parseArgs(['clean', 'a.epub', flag])).toThrow('opção inválida');
    expect(() => parseArgs(['analyze', 'a.epub', '--substituir=a=b'])).toThrow('não tem opções');
});

test('isbnReport: o do nome do ficheiro é a referência; impresso, inválido e diferente aparecem', () => {
    const ok = isbnReport('9789724429557.epub', { isbn: '', isbnInText: '9789724429557', isbnPrintInText: '' });
    expect(ok).toMatchObject({ referencia: '9789724429557', divergem: [], invalidos: [] });
    const bad = isbnReport('9789724429557.epub', { isbn: '978-972-44-2999-9', isbnInText: '', isbnPrintInText: '9789724429977' });
    expect(bad.divergem).toEqual(['metadado', 'fichaImpresso']);
    expect(bad.invalidos).toContain('metadado');
});

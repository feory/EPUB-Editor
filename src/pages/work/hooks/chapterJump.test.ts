import { test, expect } from 'bun:test';
import { chapterOwning, createNavigator, locateParagraph, scrollInChapter, type ChapterPorts } from './chapterJump';

test('chapterOwning: o capítulo cujo HTML tem o marcador, ou -1', () => {
    const parts = ['<p>a</p>', '<span data-page="7"></span><p>b</p>', '<img data-image-id="c1">'];
    expect(chapterOwning(parts, 'data-page="7"')).toBe(1);
    expect(chapterOwning(parts, 'data-image-id="c1"')).toBe(2);
    expect(chapterOwning(parts, 'data-page="99"')).toBe(-1);
});

test('locateParagraph: o parágrafo do livro inteiro vira (capítulo, índice local)', () => {
    const count = (p: string) => p.length; // 2, 0, 3 parágrafos
    const parts = ['ab', '', 'cde'];
    expect([0, 1, 2, 3, 4].map((n) => locateParagraph(parts, n, count))).toEqual([
        { chapter: 0, local: 0 }, { chapter: 0, local: 1 },
        { chapter: 2, local: 0 }, { chapter: 2, local: 1 }, { chapter: 2, local: 2 },
    ]);
    expect(locateParagraph(parts, 5, count)).toBeNull();
    expect(locateParagraph([], 0, count)).toBeNull();
});

/** Um editor falso: guarda o que se pediu para depois da troca e deixa o teste dizer quando a troca acabou. */
function fakePorts(active: number) {
    const log: string[] = [];
    let pending: (() => void) | null = null;
    const ports: ChapterPorts = {
        active,
        afterChapterChange: (then) => { log.push('after'); pending = then; },
        setActive: (c) => log.push(`set:${c}`),
    };
    return { ports, log, finishSwitch: () => pending?.() };
}

test('scrollInChapter: no capítulo aberto salta já, sem trocar', () => {
    const { ports, log } = fakePorts(3);
    scrollInChapter(ports, 3, () => log.push('scroll'));
    expect(log).toEqual(['scroll']);
});

test('scrollInChapter: com o livro todo aberto salta já, de qualquer capítulo', () => {
    const { ports, log } = fakePorts(-1);
    scrollInChapter(ports, 5, () => log.push('scroll'));
    expect(log).toEqual(['scroll']);
});

test('scrollInChapter: noutro capítulo regista o salto ANTES de trocar e só salta quando a troca acaba', () => {
    const { ports, log, finishSwitch } = fakePorts(1);
    scrollInChapter(ports, 4, () => log.push('scroll'));
    expect(log).toEqual(['after', 'set:4']);
    finishSwitch();
    expect(log).toEqual(['after', 'set:4', 'scroll']);
});

/** Um editor falso para o navegador: capítulos com N parágrafos ("p" por parágrafo) e 2N blocos; regista saltos e trocas. */
function fakeEditor(active: number, parts = ['pp', 'ppp', 'p']) {
    const log: string[] = [];
    const state = { active, pending: null as (() => void) | null, dom: new Set<string>() };
    const nav = createNavigator(() => ({
        active: state.active,
        setActive: (c) => { log.push(`set:${c}`); },
        afterChapterChange: (then) => { state.pending = then; },
        parts: () => parts,
        scrollToParagraph: (i, cursor) => log.push(`p:${i}${cursor ? '+cursor' : ''}`),
        scrollToBlock: (i) => log.push(`b:${i}`),
    }), { paragraph: (part) => part.length, block: (part) => part.length * 2 });
    const finishSwitch = (to: number) => { state.active = to; const then = state.pending; state.pending = null; then?.(); };
    return { nav, log, state, finishSwitch };
}

test('navegador: com o livro todo aberto, a posição de um capítulo conta desde o início (sem trocar)', () => {
    const { nav, log } = fakeEditor(-1);
    nav.paragraph(1, 2);           // 2 parágrafos antes do capítulo 1
    nav.block(2, 1);               // (2+3)*2 = 10 blocos antes do capítulo 2
    nav.bookParagraph(4);          // o índice do diff já é do livro todo
    expect(log).toEqual(['p:4', 'b:11', 'p:4']);
});

test('navegador: o diff de versões num capítulo vai ao capítulo dono e salta para o índice local', () => {
    const { nav, log, finishSwitch } = fakeEditor(0);
    nav.bookParagraph(3);
    expect(log).toEqual(['set:1']);
    finishSwitch(1);
    expect(log).toEqual(['set:1', 'p:1']);
});

test('navegador: retomar uma posição do livro todo estando num capítulo abre o livro todo e só depois salta', () => {
    const { nav, log, finishSwitch } = fakeEditor(2);
    nav.paragraph(-1, 5, true);
    expect(log).toEqual(['set:-1']);
    finishSwitch(-1);
    expect(log).toEqual(['set:-1', 'p:5+cursor']);
});

test('navegador: marcador fora do capítulo aberto troca para o dono e tenta lá; sem dono, false', () => {
    const { nav, log, state, finishSwitch } = fakeEditor(0, ['<p>a</p>', '<span data-page="7"></span>']);
    const tryScroll = () => { const found = state.active === 1; log.push(found ? 'scroll' : 'miss'); return found; };
    expect(nav.marker('data-page="7"', tryScroll)).toBe(true);
    finishSwitch(1);
    expect(log).toEqual(['miss', 'set:1', 'scroll']);
    expect(nav.marker('data-page="99"', () => false)).toBe(false);
});

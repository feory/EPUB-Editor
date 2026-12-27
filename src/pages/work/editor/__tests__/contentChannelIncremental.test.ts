/**
 * Report incremental do canal de conteúdo: só os blocos de topo que mudaram são re-serializados;
 * corpo todo novo ou dúvida caem no getContent() completo. Corpo real
 * (happy-dom) e editor falso cujo getContent() separa os blocos com '\n', como o TinyMCE.
 */
import { test, expect, beforeEach } from 'bun:test';
import { Window } from 'happy-dom';
import { attachContentChannel } from '../contentChannel';
import type { TinyMCEEditor } from '../types';

let win: Window;
beforeEach(() => {
    win = new Window();
    (globalThis as Record<string, unknown>).MutationObserver = win.MutationObserver;
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function setup(serialize?: (el: Element) => string) {
    const body = win.document.createElement('body') as unknown as HTMLElement;
    const handlers: Record<string, Array<() => void>> = {};
    const calls = { getContent: 0, serialize: 0 };
    const full = () => Array.from(body.children).map((c) => c.outerHTML).join('\n');
    const editor = {
        on: (names: string, fn: () => void) => names.split(' ').forEach((n) => (handlers[n.toLowerCase()] ??= []).push(fn)),
        getContent: () => { calls.getContent++; return full(); },
        // body já preenchido pelo teste (ex. <pre> com '\n' dentro): o load não o reescreve
        setContent: (html: string) => { if (!body.children.length) body.innerHTML = html.split('\n').join(''); },
        getBody: () => body,
        serializer: { serialize: (el: Element) => { calls.serialize++; return serialize ? serialize(el) : el.outerHTML; } },
        dom: { setHTML: (b: HTMLElement, html: string) => { b.innerHTML = html.split('\n').join(''); } },
        undoManager: { clear() {}, add() {} },
        setDirty() {}, dispatch() {}, nodeChanged() {},
    } as unknown as TinyMCEEditor;
    const fire = (n: string) => (handlers[n.toLowerCase()] ?? []).forEach((fn) => fn());
    return { body, editor, calls, fire, full };
}

const WARM = 60; // a base faz-se nos tempos mortos, depois do load

async function attach(f: ReturnType<typeof setup>, verify = false) {
    const reports: string[] = [];
    const ch = attachContentChannel(f.editor, { onReport: (h) => reports.push(h), deferMs: 10, verify });
    ch.load('<p>a</p>\n<p>b</p>\n<p>c</p>', { undo: 'reset' });
    expect(f.calls).toEqual({ getContent: 0, serialize: 0 }); // carregar não serializa
    await wait(WARM);
    f.calls.serialize = 0;
    return { reports, ch };
}

test('escrever num bloco: re-serializa só esse, sem getContent, e o resultado é igual ao completo', async () => {
    const f = setup();
    const { reports } = await attach(f);
    const loadCalls = f.calls.getContent;
    f.body.children[1].textContent = 'bb';
    f.fire('input');
    await wait(30);
    expect(reports).toEqual(['<p>a</p>\n<p>bb</p>\n<p>c</p>']);
    expect(f.calls.getContent).toBe(loadCalls);
    expect(f.calls.serialize).toBe(1);
    expect(reports[0]).toBe(f.full());
});

test('dois reports seguidos acumulam: o 2.º só toca no bloco novo', async () => {
    const f = setup();
    const { reports } = await attach(f);
    f.body.children[0].textContent = 'x'; f.fire('input'); await wait(30);
    f.body.children[2].textContent = 'z'; f.fire('input'); await wait(30);
    expect(reports[1]).toBe('<p>x</p>\n<p>b</p>\n<p>z</p>');
    expect(f.calls.serialize).toBe(2);
});

test('bloco acrescentado, movido ou removido: só o que entrou é serializado', async () => {
    const f = setup();
    const { reports } = await attach(f);
    const base = f.calls.getContent;
    const p = win.document.createElement('p'); p.textContent = 'd';
    f.body.appendChild(p as unknown as Node);
    f.fire('input'); await wait(30);
    expect(reports[0]).toBe('<p>a</p>\n<p>b</p>\n<p>c</p>\n<p>d</p>');
    f.body.insertBefore(f.body.children[3], f.body.children[0]);
    f.fire('input'); await wait(30);
    expect(reports[1]).toBe('<p>d</p>\n<p>a</p>\n<p>b</p>\n<p>c</p>');
    f.body.removeChild(f.body.children[1]);
    f.fire('input'); await wait(30);
    expect(reports[2]).toBe(f.full());
    expect(f.calls.getContent).toBe(base);
    expect(f.calls.serialize).toBe(2);
});

test('bloco alterado enquanto esteve fora do corpo: conta o texto novo', async () => {
    const f = setup();
    const { reports } = await attach(f);
    const el = f.body.children[1];
    f.body.removeChild(el); await wait(5);
    el.textContent = 'fora'; await wait(5);
    f.body.appendChild(el);
    f.fire('input'); await wait(30);
    expect(reports[0]).toBe('<p>a</p>\n<p>c</p>\n<p>fora</p>');
});

test('corpo todo novo (undo) usa o completo uma vez e volta ao incremental', async () => {
    const f = setup();
    const { reports } = await attach(f);
    const base = f.calls.getContent;
    f.body.innerHTML = '<p>x</p><p>y</p><p>z</p>';
    f.fire('SetContent'); f.fire('Undo');
    expect(f.calls.getContent).toBe(base + 1);
    f.body.children[0].textContent = 'X'; f.fire('input'); await wait(30);
    expect(f.calls.getContent).toBe(base + 1);
    expect(reports).toEqual(['<p>x</p>\n<p>y</p>\n<p>z</p>', '<p>X</p>\n<p>y</p>\n<p>z</p>']);
});

test('caixa, lista ou tabela em várias linhas não desliga o incremental', async () => {
    const f = setup();
    f.body.innerHTML = '<p>a</p><div class="box">\n<p>1</p>\n<p>2</p>\n</div><p>b</p><ul>\n<li>x</li>\n</ul>';
    const reports: string[] = [];
    const ch = attachContentChannel(f.editor, { onReport: (h) => reports.push(h), deferMs: 10 });
    ch.load(f.full(), { undo: 'reset' });
    await wait(WARM);
    const base = { ...f.calls };
    f.body.children[2].textContent = 'bb'; f.fire('input'); await wait(30);
    expect(reports[0]).toBe(f.full());
    f.body.querySelector('.box p')!.textContent = 'dentro'; f.fire('input'); await wait(30);
    expect(reports[1]).toBe(f.full());
    expect(f.calls).toEqual({ getContent: base.getContent, serialize: base.serialize + 2 });
});

test('elemento do TinyMCE no corpo, bloco que sai vazio ou bloco único: usa o completo', async () => {
    const f = setup((el) => (el.className === 'vazio' ? '' : el.outerHTML));
    const { reports } = await attach(f);
    const add = (attr: string, value: string) => {
        const el = win.document.createElement('div') as unknown as HTMLElement;
        el.setAttribute(attr, value); f.body.appendChild(el);
        return el;
    };
    for (const el of [add('data-mce-bogus', 'all'), null]) {
        const extra = el ?? add('class', 'vazio');
        const base = f.calls.getContent;
        f.body.children[0].textContent += '!'; f.fire('input'); await wait(30);
        expect(f.calls.getContent).toBe(base + 1);
        extra.remove();
    }
    f.body.innerHTML = '<p></p>';
    const base = f.calls.getContent;
    f.fire('input'); await wait(30);
    expect(f.calls.getContent).toBe(base + 1);
    expect(reports.at(-1)).toBe('<p></p>');
});

test('verify: se o incremental divergir do completo, regista e usa o completo', async () => {
    const f = setup((el) => el.outerHTML + 'X'); // serializador "errado"
    const { reports } = await attach(f, true);
    const orig = console.error; const errs: string[] = [];
    console.error = (m: string) => errs.push(m);
    f.body.children[1].textContent = 'bb'; f.fire('input'); await wait(30);
    console.error = orig;
    expect(errs.length).toBe(1);
    expect(reports[0]).toBe(f.full());
});

test('mudar atributo do próprio body não conta como estrutura', async () => {
    const f = setup();
    const { reports } = await attach(f);
    const base = f.calls.getContent;
    (f.body as HTMLElement).classList.add('ps-grip-menu');
    f.body.children[0].textContent = 'x'; f.fire('input'); await wait(30);
    expect(f.calls.getContent).toBe(base);
    expect(reports[0]).toBe(f.full());
});

// --- Antes de a base estar pronta: na dúvida reporta-se, nunca se perde uma edição ---

function loadOnly(html = '<p>a</p>\n<p>b</p>\n<p>c</p>', serialize?: (el: Element) => string) {
    const f = setup(serialize);
    const reports: string[] = [];
    const ch = attachContentChannel(f.editor, { onReport: (h) => reports.push(h), deferMs: 10 });
    ch.load(html, { undo: 'reset' });
    return { f, ch, reports };
}

test('escrever logo a seguir ao load é reportado, também com flush imediato', async () => {
    const { f, ch, reports } = loadOnly();
    f.body.children[1].textContent = 'bb'; f.fire('input');
    ch.flush();
    expect(reports).toEqual(['<p>a</p>\n<p>bb</p>\n<p>c</p>']);
    f.body.children[2].textContent = 'cc'; f.fire('input'); await wait(WARM);
    expect(reports.at(-1)).toBe(f.full());
    expect(reports.length).toBe(2);
});

test('mudança sem evento antes de a base estar pronta sai no report seguinte (não entra na base em silêncio)', async () => {
    const { f, reports } = loadOnly();
    f.body.children[0].textContent = 'mudou';
    await wait(WARM);
    f.fire('change'); await wait(30);
    expect(reports).toEqual([f.full()]);
});

test('evento sem mudança nenhuma não é reportado, com a base pronta ou por fazer', async () => {
    const { f, ch, reports } = loadOnly();
    f.fire('change'); ch.flush();
    await wait(WARM);
    f.fire('change'); await wait(30);
    expect(reports).toEqual([]);
});

test('HTML que o editor escreve de outra forma: a base é a do editor, sem report a mais', async () => {
    const { f, reports } = loadOnly("<p class='k'>a</p>\n<p>b</p>", (el) => el.outerHTML.replace(/ data-mce-\w+="[^"]*"/g, ''));
    f.body.children[0].setAttribute('data-mce-psactive', '1'); // marca do editor, não é conteúdo
    await wait(WARM);
    f.body.children[0].removeAttribute('data-mce-psactive');
    f.fire('change'); await wait(30);
    expect(reports).toEqual([]);
});

test('outro load antes de a base estar pronta: a base é a do último', async () => {
    const { f, ch, reports } = loadOnly();
    f.body.innerHTML = '';
    ch.load('<p>x</p>\n<p>y</p>', { undo: 'reset' });
    await wait(WARM);
    f.fire('change'); await wait(30);
    expect(reports).toEqual([]);
    f.body.children[0].textContent = 'xx'; f.fire('input'); await wait(30);
    expect(reports).toEqual(['<p>xx</p>\n<p>y</p>']);
});

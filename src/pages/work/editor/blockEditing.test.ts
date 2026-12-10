import { test, expect } from 'bun:test';
import { Window } from 'happy-dom';
import { EMPTY_GRID } from './gridProps';
import { EMPTY_TEXT } from './textProps';
import { inspectBlock, applyBlockEdit, createBlockWatcher, type EditorLike } from './blockEditing';

// Adapter em memória do seam EditorLike (o de produção é o TinyMCE).
function fakeEditor(html: string, select: (root: HTMLElement) => Node) {
    const doc = new Window().document;
    const root = doc.createElement('div') as unknown as HTMLElement;
    const el = (n: Node) => n as unknown as Element;
    root.innerHTML = html;
    let node = select(root);
    let transactions = 0;
    const ed: EditorLike & { transactions: () => number; root: HTMLElement; select: (n: Node) => void } = {
        root, transactions: () => transactions, select: (n) => { node = n; },
        selectionNode: () => node,
        closest: (n, sel) => ((n.nodeType === 1 ? (n as Element) : n.parentElement)?.closest(sel) ?? null) as HTMLElement | null,
        setStyle: (el, n, v) => { if (v) el.style.setProperty(n, v); else el.style.removeProperty(n); },
        setImportantStyle: (el, n, v) => { if (v) el.style.setProperty(n, v, 'important'); else el.style.removeProperty(n); },
        setAttrib: (el, n, v) => { if (v === null) el.removeAttribute(n); else el.setAttribute(n, v); },
        addClass: (el, c) => el.classList.add(c),
        removeClass: (el, c) => el.classList.remove(c),
        transact: (fn) => { transactions++; fn(); },
        formatBlock: (tag) => { // troca a tag do bloco sob o cursor (como o FormatBlock do TinyMCE)
            const cur = el(node).closest('p,h1,h2,h3,h4,h5,h6')!;
            const next = doc.createElement(tag) as unknown as Element;
            next.innerHTML = cur.innerHTML; next.className = cur.className;
            cur.replaceWith(next); node = next;
        },
        applyFormat: (f) => { el(node).closest('p,li')!.classList.add(f); },
    };
    return ed;
}

test('inspect: parágrafo dentro de coluna dá text + grid; fora de caixas, box null', () => {
    const ed = fakeEditor('<div class="grid"><div class="col"><p class="p-quote">x</p></div></div>', (r) => r.querySelector('p')!);
    const info = inspectBlock(ed);
    expect(info.text).toMatchObject({ tag: 'p', classes: ['p-quote'] });
    expect(info.grid).toEqual(EMPTY_GRID);
    expect(info.box).toBeNull();
    expect(info.image).toBeNull();
});

test('inspect: imagem selecionada, e marcador de capítulo não é bloco de texto', () => {
    expect(inspectBlock(fakeEditor('<p><img alt="a"></p>', (r) => r.querySelector('img')!)).image?.alt).toBe('a');
    expect(inspectBlock(fakeEditor('<p class="chapter-break-h1" data-title="t"></p>', (r) => r.querySelector('p')!)).text).toBeNull();
});

test('apply: cada alvo escreve no elemento certo, num passo de undo', () => {
    const ed = fakeEditor('<div class="box"><p>x</p></div>', (r) => r.querySelector('p')!);
    applyBlockEdit(ed, { target: 'text', patch: { align: 'center' } });
    applyBlockEdit(ed, { target: 'box', patch: { variant: 'aviso', background: '#fff' } });
    expect(ed.root.querySelector('p')!.style.getPropertyPriority('text-align')).toBe('important');
    expect(ed.root.querySelector('.box')!.className).toBe('box box--aviso');
    expect(ed.transactions()).toBe(2);
    applyBlockEdit(ed, { target: 'image', patch: { alt: 'x' } }); // sem imagem selecionada: nada
    expect(ed.transactions()).toBe(2);
});

test('apply style: troca exclusiva, converte título↔parágrafo e preserva classes fora da lista', () => {
    const ed = fakeEditor('<p class="p-quote p-center">x</p>', (r) => r.querySelector('p')!);
    applyBlockEdit(ed, { target: 'style', format: 'h2' });
    expect(ed.root.firstElementChild!.nodeName).toBe('H2');
    expect(ed.root.firstElementChild!.className).toBe('p-center'); // p-quote saiu, p-center ficou
    applyBlockEdit(ed, { target: 'style', format: 'p-small' });
    expect(ed.root.firstElementChild!.nodeName).toBe('P');
    expect(ed.root.firstElementChild!.className).toBe('p-center p-small');
});

test('watcher só emite quando a informação muda', () => {
    const ed = fakeEditor('<p>a</p><p>b</p>', (r) => r.querySelector('p')!);
    const seen: unknown[] = [];
    const w = createBlockWatcher(ed, (i) => seen.push(i));
    w.update(); w.update();
    expect(seen.length).toBe(1);
    applyBlockEdit(ed, { target: 'text', patch: { indent: { n: 2, u: 'em' } } });
    w.update();
    expect(seen.length).toBe(2);
});

test('caixa/grelha selecionada pelo clique tem prioridade sobre o que rodeia o cursor; aplicar às células', () => {
    const ed = fakeEditor('<p id="x">fora</p><div class="grid"><div class="col"></div><p></p></div>', (r) => r.querySelector('#x')!);
    ed.selectedContainer = () => ed.root.querySelector('.grid') as HTMLElement;
    expect(inspectBlock(ed).grid).toEqual(EMPTY_GRID);     // cursor fora, mas a grelha está selecionada
    applyBlockEdit(ed, { target: 'grid', patch: { borderWidth: 2, borderStyle: 'solid', borderColor: '#000000' } });
    applyBlockEdit(ed, { target: 'gridCells' });
    expect((ed.root.querySelector('.col') as HTMLElement).style.borderWidth).toBe('2px');
    expect((ed.root.querySelector('.grid > p') as HTMLElement).style.borderStyle).toBe('solid');
});

test('apply class: junta e tira estilos sem afetar os outros', () => {
    const ed = fakeEditor('<p class="p-indent">x</p>', (r) => r.querySelector('p')!);
    applyBlockEdit(ed, { target: 'class', cls: 'p-bold', on: true });
    expect(ed.root.querySelector('p')!.className).toBe('p-indent p-bold');
    applyBlockEdit(ed, { target: 'class', cls: 'p-indent', on: false });
    expect(ed.root.querySelector('p')!.className).toBe('p-bold');
});

test('seleção: sem texto selecionado selection é null; com texto lê só os spans inline e aplica por formato', () => {
    const base = fakeEditor('<p style="color:red">olá <span style="background-color: rgb(255, 224, 102); font-size: 1.2em">mundo</span></p>', (r) => r.querySelector('span')!);
    expect(inspectBlock(base).selection).toBeNull(); // adapter sem selectedText = cursor recolhido
    const ops: [string, string | null][] = [];
    const toggled: string[] = [];
    const ed: EditorLike = {
        ...base,
        selectedText: () => ({ read: (css) => (base.root.querySelector('span') as HTMLElement).style.getPropertyValue(css), formats: () => ['bold'] }),
        toggleInline: (f) => { toggled.push(f); },
        applyInline: (format, _css, value) => { ops.push([format, value]); },
    };
    expect(inspectBlock(ed).selection).toMatchObject({ background: '#ffe066', fontSize: { n: 1.2, u: 'em' }, color: '' });
    applyBlockEdit(ed, { target: 'selection', patch: { background: '', letterSpacing: { n: 0.05, u: 'em' } } });
    expect(ops).toEqual([['hilitecolor', null], ['letterspacing', '0.05em']]);
    expect(inspectBlock(ed).selection?.formats).toEqual(['bold']);
    applyBlockEdit(ed, { target: 'inlineFormat', format: 'italic' });
    expect(toggled).toEqual(['italic']);
});

test('imagem selecionada: não há "texto selecionado" (senão o painel saltava para os estilos de caracteres)', () => {
    const base = fakeEditor('<p>olá <img src="x" alt="a"> fim</p>', (r) => r.querySelector('img')!);
    const ed: EditorLike = { ...base, selectedText: () => ({ read: () => '', formats: () => [] }) }; // o TinyMCE dá seleção não recolhida numa imagem
    const info = inspectBlock(ed);
    expect(info.image).not.toBeNull();
    expect(info.selection).toBeNull();
});

test('seleção numa célula de tabela com o texto direto (sem <p>): os caracteres editam-se, o bloco não', () => {
    const base = fakeEditor('<table><tr><td>abc <span style="color: rgb(255, 0, 0)">def</span></td></tr></table>', (r) => r.querySelector('span')!);
    const ed: EditorLike = { ...base, selectedText: () => ({ read: (css) => (base.root.querySelector('span') as HTMLElement).style.getPropertyValue(css), formats: () => [] }) };
    const info = inspectBlock(ed);
    expect(info.selection).toMatchObject({ color: '#ff0000' });
    expect(info.text).toBeNull();
});

test('apply format (conta-gotas): troca só os estilos geridos e substitui os valores próprios, num passo de undo', () => {
    const ed = fakeEditor('<p class="p-top chapter-anchor" id="a" style="color: red !important; text-align: right !important">x</p>', (r) => r.querySelector('p')!);
    applyBlockEdit(ed, { target: 'format', classes: ['p-quote'], managed: ['p-top', 'p-quote', 'p-bold'], inline: { ...EMPTY_TEXT, align: 'center' } });
    const p = ed.root.querySelector('p')!;
    expect([...p.classList].sort()).toEqual(['chapter-anchor', 'p-quote']);
    expect(p.style.getPropertyValue('text-align')).toBe('center');
    expect(p.style.getPropertyValue('color')).toBe('');
    expect(ed.transactions()).toBe(1);
});

test('boxWrap: põe o bloco do cursor numa caixa nova com o estilo, num só passo', () => {
    const ed = fakeEditor('<p id="a">um</p><p id="b">dois</p>', (r) => r.querySelector('#b')!.firstChild!);
    applyBlockEdit(ed, { target: 'boxWrap', cls: 'b-destaque' });
    expect(ed.root.innerHTML).toBe('<p id="a">um</p><div class="box b-destaque"><p id="b">dois</p></div>');
    expect(ed.transactions()).toBe(1);
});

test('boxWrap com vários blocos selecionados: todos numa só caixa, pela ordem', () => {
    const ed = fakeEditor('<p id="a">um</p><h2 id="b">dois</h2><p id="c">três</p><p id="d">quatro</p>', (r) => r); // como no TinyMCE: o nó é o antepassado comum
    ed.selectedBlocks = () => [ed.root.querySelector('#a')!, ed.root.querySelector('#b')!, ed.root.querySelector('#c')!] as HTMLElement[];
    applyBlockEdit(ed, { target: 'boxWrap', cls: 'b-x' });
    expect(ed.root.innerHTML).toBe('<div class="box b-x"><p id="a">um</p><h2 id="b">dois</h2><p id="c">três</p></div><p id="d">quatro</p>');
    expect(ed.transactions()).toBe(1);
});

test('boxWrap numa imagem: a caixa leva só o parágrafo da imagem', () => {
    const ed = fakeEditor('<p id="a"><img src="x.png"></p><p id="b">depois</p>', (r) => r.querySelector('img')!);
    applyBlockEdit(ed, { target: 'boxWrap', cls: 'b-x' });
    expect(ed.root.innerHTML).toBe('<div class="box b-x"><p id="a"><img src="x.png"></p></div><p id="b">depois</p>');
});

test('box: tirar o último estilo de caixa desagrupa (sem aspeto próprio); com outro estilo ou aspeto próprio, a caixa fica', () => {
    const ed = fakeEditor('<div class="box b-x"><p id="a">um</p><p>dois</p></div>', (r) => r.querySelector('#a')!.firstChild!);
    applyBlockEdit(ed, { target: 'box', patch: { classes: [] } });
    expect(ed.root.innerHTML).toBe('<p id="a">um</p><p>dois</p>');
    expect(ed.transactions()).toBe(1);

    const two = fakeEditor('<div class="box b-x b-y"><p id="a">um</p></div>', (r) => r.querySelector('#a')!.firstChild!);
    applyBlockEdit(two, { target: 'box', patch: { classes: ['b-y'] } });
    expect(two.root.innerHTML).toBe('<div class="box b-y"><p id="a">um</p></div>');

    const own = fakeEditor('<div class="box b-x" style="background-color: #eee;"><p id="a">um</p></div>', (r) => r.querySelector('#a')!.firstChild!);
    applyBlockEdit(own, { target: 'box', patch: { classes: [] } });
    expect(own.root.querySelector('.box')).not.toBeNull(); // o aspeto próprio perdia-se ao desagrupar
});

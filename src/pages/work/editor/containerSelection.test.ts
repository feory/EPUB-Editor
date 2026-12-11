import { test, expect } from 'bun:test';
import '../../../services/indesign/happy-dom'; // DOMParser no bun
import { createContainerSelection, selectedContainerIn } from './containerSelection';
import type { TinyMCEEditor } from './types';

const setup = () => {
    const doc = new DOMParser().parseFromString('<div class="box"><p>x</p></div><div class="grid"></div>', 'text/html');
    const handlers: Record<string, (e: unknown) => void> = {};
    const suppressed: boolean[] = [];
    const editor = {
        on: (name: string, fn: (e: unknown) => void) => { handlers[name] = fn; },
        getBody: () => doc.body,
        dom: { setAttrib: (el: Element, n: string, v: string | null) => { if (v === null) el.removeAttribute(n); else el.setAttribute(n, v); } },
    } as unknown as TinyMCEEditor;
    const selection = createContainerSelection(editor, { onChange: () => {}, suppressMiniMenu: (on) => suppressed.push(on) });
    const [box, grid] = Array.from(doc.body.children) as HTMLElement[];
    return { doc, handlers, suppressed, selection, box, grid, click: (target: Element) => handlers.click({ target }) };
};

test('clicar na área da caixa seleciona-a; num bloco lá dentro, ou uma tecla, larga-a', () => {
    const { doc, handlers, selection, box, grid, click, suppressed } = setup();
    click(box);
    expect(selection.current()).toBe(box);
    expect(selectedContainerIn(doc.body)).toBe(box);
    click(grid); // muda de contentor: só um marcado
    expect(selectedContainerIn(doc.body)).toBe(grid);
    handlers.keydown({});
    expect(selection.current()).toBeNull();
    expect(selectedContainerIn(doc.body)).toBeNull();
    expect(suppressed.at(-1)).toBe(false);
    click(box);
    click(box.querySelector('p')!);
    expect(selection.current()).toBeNull();
});

test('um contentor que saiu do documento (desfazer, apagar) deixa de estar selecionado', () => {
    const { selection, box, click, suppressed } = setup();
    click(box);
    box.remove();
    expect(selection.current()).toBeNull();
    expect(suppressed).toEqual([true, false]);
});

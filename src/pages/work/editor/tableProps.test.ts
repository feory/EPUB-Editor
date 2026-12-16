import { test, expect } from 'bun:test';
import '../../../services/indesign/happy-dom'; // DOMParser no bun
import { applyTableProps, cellsFor, readTableProps, readTableScope } from './tableProps';

// a b b
// a c d
// e f g
const load = () => {
    const doc = new DOMParser().parseFromString(`<table><tbody>
<tr><td id="a" rowspan="2">a</td><td id="b" colspan="2">b</td></tr>
<tr><td id="c">c</td><td id="d">d</td></tr>
<tr><td id="e">e</td><td id="f">f</td><td id="g">g</td></tr>
</tbody></table>`, 'text/html');
    return { doc, el: (id: string) => doc.getElementById(id) as HTMLElement };
};
const ids = (cells: HTMLElement[]) => cells.map((c) => c.id).join('');
const dom = { setStyle: (el: HTMLElement, name: string, value: string | null) => { if (value) el.style.setProperty(name, value); else el.style.removeProperty(name); } };

test('cellsFor: linha, coluna e tabela contam colspan/rowspan', () => {
    const { el } = load();
    expect(ids(cellsFor(el('c'), 'cell'))).toBe('c');
    expect(ids(cellsFor(el('c'), 'row'))).toBe('acd');
    expect(ids(cellsFor(el('c'), 'column'))).toBe('bcf');
    expect(ids(cellsFor(el('c'), 'table'))).toBe('abcdefg');
});

test('cellsFor: com várias células selecionadas é sobre elas', () => {
    const { el } = load();
    el('e').setAttribute('data-mce-selected', '1');
    el('g').setAttribute('data-mce-selected', '1');
    expect(ids(cellsFor(el('c'), 'cell'))).toBe('eg');
    expect(ids(cellsFor(el('c'), 'column'))).toBe('abdeg');
});

test('applyTableProps: na tabela o fundo vai às células e a largura ao <table>, centrado', () => {
    const { doc, el } = load();
    const table = doc.querySelector('table') as HTMLElement;
    applyTableProps(dom, el('c'), 'table', { background: '#ff0000', width: '80%' });
    expect(readTableProps(el('g')).background).toBe('#ff0000');
    expect(table.style.width).toBe('80%');
    expect(table.style.marginLeft).toBe('auto');
    expect(el('g').style.width).toBe('');
    applyTableProps(dom, el('c'), 'row', { background: '' });
    expect(el('c').style.backgroundColor).toBe('');
    expect(readTableProps(el('g')).background).toBe('#ff0000');
});

test('readTableScope: lê o que o âmbito escreveu; células diferentes ficam vazias', () => {
    const { doc, el } = load();
    applyTableProps(dom, el('c'), 'table', { background: '#ff0000', align: 'center', padding: '4px', borderWidth: 2 });
    expect(readTableScope(el('c'), 'table')).toMatchObject({ background: '#ff0000', align: 'center', padding: '4px', borderWidth: 2 });
    applyTableProps(dom, el('c'), 'cell', { background: '#0000ff' });
    expect(readTableScope(el('c'), 'table').background).toBe('');
    expect(readTableScope(el('c'), 'cell').background).toBe('#0000ff');
    (doc.querySelector('table') as HTMLElement).style.setProperty('color', 'rgb(0, 128, 0)');
    expect(readTableScope(el('c'), 'table').color).toBe('#008000'); // só no <table> (importado)
});

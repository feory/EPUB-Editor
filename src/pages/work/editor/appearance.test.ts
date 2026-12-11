import { test, expect } from 'bun:test';
import '../../../services/indesign/happy-dom'; // DOMParser no bun
import { hexColor, toHex } from './appearance';
import { applyBoxProps, readBoxProps, type BoxDom } from './boxProps';
import { applyGridProps, readGridProps } from './gridProps';
import { applyTextProps, textPropsFrom } from './textProps';

const dom: BoxDom = {
    setStyle: (el, name, value) => { if (value) el.style.setProperty(name, value); else el.style.removeProperty(name); },
    addClass: (el, c) => el.classList.add(c),
    removeClass: (el, c) => el.classList.remove(c),
};
const div = () => new DOMParser().parseFromString('<div></div>', 'text/html').querySelector('div') as HTMLElement;

test('toHex e hexColor: o seletor de cor só aceita #rrggbb, o resto não se perde', () => {
    expect(toHex('rgb(230, 230, 230)')).toBe('#e6e6e6');
    expect(toHex('#ABC')).toBe('#aabbcc');
    expect(toHex('transparent')).toBe('');
    expect(hexColor('red')).toBe('red');
    expect(hexColor('rgba(0, 0, 0, 0.5)')).toBe('rgba(0, 0, 0, 0.5)');
});

test('caixa, grelha e texto: o que se escreve lê-se, com as cores em #rrggbb', () => {
    const box = div(), grid = div(), text = div();
    const patch = { background: 'rgb(255, 0, 0)', borderColor: 'rgb(0, 0, 255)', borderWidth: 2, borderStyle: 'solid' as const, radius: 4, padding: 1 };
    const read = { ...patch, background: '#ff0000', borderColor: '#0000ff' };
    applyBoxProps(dom, box, { ...patch, marginY: 2, width: 80 });
    expect(readBoxProps(box)).toMatchObject({ ...read, marginY: 2, width: 80 });
    applyGridProps(dom, grid, { ...patch, ratio: '1fr 2fr', gap: 1 });
    expect(readGridProps(grid)).toMatchObject({ ...read, ratio: '1fr 2fr', gap: 1 });
    applyTextProps(dom, text, { color: 'rgb(0, 128, 0)', background: 'rgb(255, 0, 0)' });
    expect(textPropsFrom((css) => text.style.getPropertyValue(css))).toMatchObject({ color: '#008000', background: '#ff0000' });
});

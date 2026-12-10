import { test, expect } from 'bun:test';
import { charOverride, customCharStyle, isCharKey } from './char-styles';

test('charOverride: o destino escolhido substitui a formatação do run; auto ou sem entrada, nada muda', () => {
    expect(charOverride(undefined)).toBeNull();
    expect(charOverride({ target: 'auto', char: 'auto' })).toBeNull();
    expect(charOverride({ target: 'auto', char: 'plain' })).toEqual({ fs: '', cap: '', pos: '', cls: '' });
    expect(charOverride({ target: 'auto', char: 'em' })).toEqual({ fs: 'Italic', cap: '', pos: '', cls: '' });
    expect(charOverride({ target: 'auto', char: 'strong' })?.fs).toBe('Bold');
    expect(charOverride({ target: 'auto', char: 'small-caps' })?.cap).toBe('SmallCaps');
    expect(charOverride({ target: 'auto', char: 'sup' })?.pos).toBe('Superscript');
    expect(charOverride({ target: 'auto', char: 'sub' })?.pos).toBe('Subscript');
    expect(charOverride({ target: 'auto', char: 'em', custom: { cls: 'c-termo', body: 'color: #555;' } })).toEqual({ fs: '', cap: '', pos: '', cls: 'c-termo' });
});

test('customCharStyle: classe c- a partir do nome do InDesign; sem aspeto, sem estilo', () => {
    expect(customCharStyle('CharacterStyle/Termo Estrangeiro', { 'font-style': 'italic', color: '#555555' }))
        .toEqual({ cls: 'c-termo-estrangeiro', body: 'font-style: italic; color: #555555;' });
    expect(customCharStyle('CharacterStyle/Vazio', {})).toBeNull();
    expect(isCharKey('CharacterStyle/x')).toBe(true);
    expect(isCharKey('TXT')).toBe(false);
});

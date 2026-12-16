import { test, expect } from 'bun:test';
import { isAutoAlt, isPlaceholderAlt, needsAlt } from './image-alt';

test('isPlaceholderAlt: vazio e textos genéricos são placeholder; texto do utilizador não', () => {
    for (const a of ['', '  ', null, undefined, 'Imagem', 'Imagem importada']) expect(isPlaceholderAlt(a)).toBe(true);
    for (const a of ['Mapa de Moçambique', 'Imagem 3']) expect(isPlaceholderAlt(a)).toBe(false);
});

test('descrição automática do InDesign conta como por escrever', () => {
    const auto = 'A black and white image of a nude figure.\n\nAI generated content';
    expect(isAutoAlt(auto)).toBe(true);
    expect(needsAlt(auto, false)).toBe(true);
    expect(isAutoAlt('Capa de um livro sobre conteúdo gerado por IA e direito')).toBe(false);
});

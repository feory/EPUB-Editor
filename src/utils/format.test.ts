import { test, expect } from 'bun:test';
import { imageIdsFor, sanitizeImageFilename } from './format';

test('imageIdsFor: o mesmo nome noutra extensão não partilha o id', () => {
    const idOf = imageIdsFor(['fig1.eps', 'fig1.jpg', 'Fig1.PSD', 'mapa.pdf', 'fig2.png']);
    expect(['fig1.eps', 'fig1.jpg', 'Fig1.PSD', 'mapa.pdf', 'fig2.png'].map(idOf)).toEqual(['fig1', 'fig1_jpg', 'Fig1_psd', 'mapa', 'fig2']);
    expect(idOf('desconhecida.eps')).toBe('desconhecida'); // ligada no IDML mas ausente do pacote
});

test('imageIdsFor: um nome que já é igual ao do sufixo também não colide, e o servidor mantém o id', () => {
    const names = ['fig1.eps', 'fig1_jpg.png', 'fig1.jpg'];
    const ids = names.map(imageIdsFor(names));
    expect(new Set(ids).size).toBe(3);
    for (const id of ids) expect(sanitizeImageFilename(`${id}.png`).imageId).toBe(id);
});

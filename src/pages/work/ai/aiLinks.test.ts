import { test, expect } from 'bun:test';
import '../../../services/indesign/happy-dom'; // DOMParser no bun
import { splitLinks, chapterLabel } from './aiLinks';
import { buildChecklist } from './publicationChecklist';

test('splitLinks: texto e ligações por ordem, com ou sem bloco', () => {
    expect(splitLinks('Está em [[cap:4,bloco:12]] e também em [[cap:7]].')).toEqual(['Está em ', { chapter: 4, block: 12 }, ' e também em ', { chapter: 7 }, '.']);
    expect(splitLinks('sem ligações')).toEqual(['sem ligações']);
    expect(splitLinks('[[cap:0]]')).toEqual([{ chapter: 0 }]);
});

test('splitLinks: páginas do PDF e folios', () => {
    expect(splitLinks('Ver [[pdf:151]] e a [[pag:12]].')).toEqual(['Ver ', { pdf: 151 }, ' e a ', { folio: 12 }, '.']);
    expect(splitLinks('[[pdf:x]] [[pag:]]')).toEqual(['[[pdf:x]] [[pag:]]']);
});

test('splitLinks: marcas mal formadas ficam como texto', () => {
    expect(splitLinks('[[cap:x]] [[cap:]] [[bloco:3]]')).toEqual(['[[cap:x]] [[cap:]] [[bloco:3]]']);
});

test('splitLinks: caminhos da app viram botões, com ou sem negrito', () => {
    expect(splitLinks('Resolve em Galeria → separador Texto alternativo.')).toEqual(['Resolve em ', { place: 'alt', label: 'Galeria → separador Texto alternativo' }, '.']);
    expect(splitLinks('**Validações → Validação Ace** e [[cap:2]] no painel do PDF')).toEqual([
        { place: 'ace', label: 'Validações → Validação Ace' }, ' e ', { chapter: 2 }, ' no ', { place: 'pdfPanel', label: 'painel do PDF' }]);
    expect(splitLinks('na Galeria, separador Texto alternativo')[1]).toMatchObject({ place: 'alt' });
    expect(splitLinks('Ferramentas → Livro e índice → Ligações do Índice')).toMatchObject([{ place: 'indice' }]);
    expect(splitLinks('A Galeria mostra as imagens.')).toEqual(['A Galeria mostra as imagens.']);
    expect(splitLinks('Muda no Editor CSS ou em Ferramentas → Estilos → Fontes.')).toMatchObject(['Muda no ', { place: 'css' }, ' ou em ', { place: 'fonts', label: 'Ferramentas → Estilos → Fontes' }, '.']);
    expect(splitLinks('Ferramentas → Estilos → Editor CSS')).toEqual([{ place: 'css', label: 'Ferramentas → Estilos → Editor CSS' }]);
    expect(splitLinks('As fontes e o histórico do livro.')).toEqual(['As fontes e o histórico do livro.']); // palavras comuns só com o caminho
});

test('os caminhos que a lista de verificação indica são todos reconhecidos', () => {
    const facts = { metadata: { title: '', author: '', ebook_isbn: '' }, hasCover: false, images: { total: 1, withoutAlt: 1 }, indice: { exists: true, linked: 0, linkable: 1 }, pageMarkers: 0 };
    const validations = (['footnotes', 'links', 'epub', 'accessibility'] as const).map((kind) => ({ kind, digest: null }));
    for (const { resolver } of buildChecklist(facts, validations)) if (resolver) expect(splitLinks(resolver).some((p) => typeof p !== 'string' && 'place' in p)).toBe(true);
});

test('chapterLabel: título curto inteiro; longo cortado numa palavra com reticências; sem o marcador [hidden]', () => {
    expect(chapterLabel('Reflexão')).toBe('Reflexão');
    expect(chapterLabel('Compreender a Complexidade do Caso')).toBe('Compreender a Complexidade…');
    expect(chapterLabel('3. DA EVIDÊNCIA À PRÁTICA CLÍNICA')).toBe('3. DA EVIDÊNCIA À PRÁTICA…');
    expect(chapterLabel('[hidden]Ficha Técnica')).toBe('Ficha Técnica');
    expect(chapterLabel('Supercalifragilisticexpialidocious-palavra')).toBe('Supercalifragilisticexpiali…'); // sem espaço: corta mesmo (27 + …)
});

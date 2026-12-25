import { test, expect } from 'bun:test';
import '../../indesign/happy-dom'; // prepareTextForXml usa o DOMParser (browser)
import { generateNavXhtml, generateContentOpf, generateTocNcx } from './assets';
import type { Section, BookMetadata } from './types';

const sections: Section[] = [{ title: 'Um', content: '<p>a</p>', level: 'h1', parentIdx: -1, childIndices: [] } as Section];
const pages = [{ section: 1, page: 1 }, { section: 1, page: 2 }];
const meta = { title: 'T', author: 'A', language: 'pt' } as BookMetadata;
const cover = { xhtmlItem: '', imageItem: '', spineItem: '', meta: '' };

test('lista de páginas: só o nav page-list (nav.xhtml), sem página pagelist.xhtml nem entrada no Índice', () => {
    const nav = generateNavXhtml(sections, pages);
    expect(nav.match(/epub:type="page-list"/g)).toHaveLength(1);
    expect(nav).not.toContain('pagelist.xhtml');
    const opf = generateContentOpf(sections, meta, 'id', '', '', cover, true);
    expect(opf).not.toContain('pagelist');
    expect(opf).toContain('pageNavigation'); // a acessibilidade da lista de páginas mantém-se
});

test('sem páginas não há page-list', () => {
    expect(generateNavXhtml(sections, [])).not.toContain('page-list');
});

test('metadados: a data vai com escape e os assuntos vazios não saem', () => {
    const opf = generateContentOpf(sections, { ...meta, pub_date: '2026 <c> & b', subjects: 'Direito, , História,' }, 'id', '', '', cover);
    expect(opf).toContain('<dc:date>2026 &lt;c&gt; &amp; b</dc:date>');
    expect(opf.match(/<dc:subject>[^<]*/g)).toEqual(['<dc:subject>Direito', '<dc:subject>História']);
    expect(generateContentOpf(sections, { ...meta, subjects: ' , ' }, 'id', '', '', cover)).not.toContain('dc:subject');
});

test('todos os capítulos escondidos: o índice leva a primeira página (vazio é um EPUB inválido)', () => {
    const hidden = [{ ...sections[0], hiddenFromToc: true }, { ...sections[0], title: 'Dois', hiddenFromToc: true }];
    expect(generateNavXhtml(hidden).match(/<li>.*<\/li>/g)).toEqual(['<li><a href="section1.xhtml">Um</a></li>']);
    expect(generateTocNcx(hidden, 'id', 'T').match(/<navPoint /g)).toHaveLength(1);
});

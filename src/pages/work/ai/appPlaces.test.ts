// Os caminhos de menu têm um só dono (shared/app-places.js): estes testes falham se uma ponta voltar a divergir.
import { test, expect } from 'bun:test';
import { readFileSync } from 'fs';
import { join } from 'path';
import { APP_PLACES, placePath, placeLabel, type AppPlace } from '../../../../shared/app-places.js';
import { splitLinks } from './aiLinks';

process.env.JWT_SECRET ??= 'test-secret';
const ids = Object.keys(APP_PLACES) as AppPlace[];
const placesIn = (text: string) => splitLinks(text).flatMap((p) => (typeof p !== 'string' && 'place' in p ? [p.place] : []));
const source = (file: string) => readFileSync(join(import.meta.dir, '../../..', file), 'utf8');

test('cada sítio é reconhecido pelo seu caminho, como o próprio', () => {
    for (const id of ids) expect(placesIn(`Vai a ${placePath(id)}.`)).toEqual([id]);
});

test('o prompt dá ao modelo todos os caminhos, e todos os que cita são reconhecidos', async () => {
    const { SYSTEM } = await import('../../../../server/routes/ai.js');
    for (const id of ids) expect(SYSTEM).toContain(`"${placePath(id)}"`);
    // qualquer "Menu → …" escrito no prompt tem de dar um botão
    const quoted: string[] = SYSTEM.match(/(Galeria|Home|Ficheiro|Índices|Ajustes|Ajuda|Validações|Exportar) → [^".,;()]+/g) ?? [];
    for (const path of quoted) expect(placesIn(path).length, path).toBe(1);
});

test('os menus da app mostram os mesmos nomes', () => {
    const menus = source('pages/work/components/RailMenus.tsx') + source('pages/work/components/ToolsMenu.tsx') + source('pages/work/components/HelpMenu.tsx');
    const elsewhere: Partial<Record<AppPlace, true>> = { alt: true, metadata: true, pdfPanel: true, comments: true, preview: true, export: true };
    for (const id of ids.filter((i) => !elsewhere[i])) {
        expect(menus).toContain(`{placeLabel('${id}')}`);
        for (const group of APP_PLACES[id].path.slice(0, -1)) expect(menus).toMatch(new RegExp(`label="${group}"|>${group}</span>`));
    }
    expect(source('pages/home/ebookRow.tsx')).toContain("label: placeLabel('metadata')");
    expect(source('pages/work/components/StylesRail.tsx')).toContain("placeLabel('comments')");
    expect(source('pages/work/components/StylesRail.tsx')).toContain("placeLabel('preview')");
    expect(source('pages/work/components/RailMenus.tsx')).toContain("placeLabel('export')");
    expect(placeLabel('alt')).toContain('Texto alternativo');
    expect(source('pages/work/components/ImageGallerySidebar.tsx')).toContain("'Texto alternativo'");
});

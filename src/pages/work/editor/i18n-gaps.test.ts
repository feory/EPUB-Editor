import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { PT_GAPS } from './i18n-gaps';

test('nenhuma tradução vazia do pacote fica sem texto', () => {
    const pack = readFileSync('node_modules/tinymce-i18n/langs8/pt-PT.js', 'utf8');
    const empty = [...pack.matchAll(/^\s*("(?:[^"\\]|\\.)*"):\s*"",?$/gm)].map((m) => JSON.parse(m[1]) as string).filter((k) => k !== '#');
    expect(empty.filter((k) => !PT_GAPS[k])).toEqual([]);
});

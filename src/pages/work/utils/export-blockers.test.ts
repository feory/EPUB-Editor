import { expect, test } from 'bun:test';
import { exportBlockers } from './export-blockers';

test('exportBlockers: conta notas partidas e deixa passar um livro limpo', () => {
    expect(exportBlockers('<p>Texto sem notas.</p>')).toEqual({ notes: 0, links: 0 });
    expect(exportBlockers('<p>Texto<sup>1</sup> sem a nota.</p>').notes).toBe(1);
});

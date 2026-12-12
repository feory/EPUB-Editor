import { expect, test } from 'bun:test';
import { defaultPanelWidth, panelWidth } from './useWorkPanels';

test('panelWidth: respeita a guardada, deixa espaço ao editor e passa por cima em janela estreita', () => {
    expect(panelWidth(760, 1920)).toBe(760);
    expect(panelWidth(760, 1280)).toBe(460);
    expect(panelWidth(760, 1024)).toBe(400);
    expect(panelWidth(760, 768)).toBe(736);
    expect(panelWidth(420, 900)).toBe(420);
});

test('defaultPanelWidth: um terço da janela, entre 400 e 760', () => {
    expect(defaultPanelWidth(1024)).toBe(400);
    expect(defaultPanelWidth(1470)).toBe(529);
    expect(defaultPanelWidth(2560)).toBe(760);
});

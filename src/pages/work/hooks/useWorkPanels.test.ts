import { expect, test } from 'bun:test';
import { panelWidth } from './useWorkPanels';

test('panelWidth: respeita a guardada, deixa espaço ao editor e passa por cima em janela estreita', () => {
    expect(panelWidth(760, 1920)).toBe(760);
    expect(panelWidth(760, 1280)).toBe(680);
    expect(panelWidth(760, 1024)).toBe(424);
    expect(panelWidth(760, 768)).toBe(736);
    expect(panelWidth(420, 900)).toBe(420);
});

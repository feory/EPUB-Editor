import { test, expect } from 'bun:test';
import { brief, describeGroups, checklistVerdict, reportVerdict } from './cards';

const g = (rule: string, count: number, description: string) => ({ rule, severity: 'aviso' as const, count, description, files: [], examples: [] });

test('brief: só o que está mal, sem o "onde resolver"; corta ao fim de 100 caracteres', () => {
    expect(brief('Falta texto alternativo em 10 imagem(ns): em Galeria → separador Texto alternativo, preenche. Volta a correr.')).toBe('Falta texto alternativo em 10 imagem(ns)');
    expect(brief('Simples')).toBe('Simples');
    expect(brief('x'.repeat(150))).toBe(`${'x'.repeat(99)}…`);
});

test('describeGroups: regras com a mesma descrição juntam-se e somam; só as 3 primeiras', () => {
    const same = 'Falta texto alternativo em 10 imagem(ns): em Galeria';
    expect(describeGroups([g('a', 1, same), g('b', 1, same)])).toBe('a, b (2): Falta texto alternativo em 10 imagem(ns)');
    expect(describeGroups([g('a', 1, 'A'), g('b', 2, 'B'), g('c', 3, 'C'), g('d', 4, 'D')])).toBe('a (1): A; b (2): B; c (3): C…');
});

test('veredicto da lista de verificação e do relatório (as frases que o editor escreve sem modelo)', () => {
    expect(checklistVerdict([{ item: 'Capa', estado: 'ok' }, { item: 'Índice', estado: 'info' }])).toBe('Está tudo pronto para exportar.');
    expect(checklistVerdict([{ item: 'Capa', estado: 'falta' }, { item: 'Texto alternativo', estado: 'falta' }, { item: 'Links', estado: 'aviso' }]))
        .toBe('Ainda não está pronto: falta capa e texto alternativo; há avisos em links.');
    expect(reportVerdict([{ label: 'A', n: 2 }, { label: 'B', n: 1 }], ['estilos e figuras'])).toBe('Relatório pronto: 3 falhas. Não se fez: estilos e figuras. Abre-se no botão «Abrir página».');
    expect(reportVerdict([{ label: 'A', n: 0 }], [])).toContain('sem falhas');
});

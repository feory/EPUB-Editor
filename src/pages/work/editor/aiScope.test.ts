import { test, expect } from 'bun:test';
import '../../../services/indesign/happy-dom';
import { createAiScope, clickKind, type AiScopeHost } from './aiScope';
import type { SelectedBlocks } from '../ai/aiSelection';

const A: SelectedBlocks = { index: 1, tags: ['p'], texts: ['a'] };

function setup() {
    const editor = { focus: false, cursor: null as SelectedBlocks | null, marked: null as SelectedBlocks | null, drops: 0, reports: [] as (SelectedBlocks | null)[] };
    const host: AiScopeHost = {
        hasFocus: () => editor.focus,
        read: () => editor.cursor,
        mark: (b) => { editor.marked = b; },
        dropCursor: () => { editor.drops++; editor.focus = false; editor.cursor = null; },
        report: (b) => { editor.reports.push(b); },
    };
    const scope = createAiScope(host);
    const select = (b: SelectedBlocks) => { editor.focus = true; editor.cursor = b; scope.refresh(); };
    return { scope, editor, select };
}

test('com a conversa fechada o editor não escolhe âmbito', () => {
    const { editor, select } = setup();
    select(A);
    expect(editor.reports).toEqual([]);
    expect(editor.marked).toBeNull();
});

test('abrir tira o cursor; selecionar depois limita e destaca; perder o foco mantém', () => {
    const { scope, editor, select } = setup();
    scope.setOpen(true);
    expect(editor.drops).toBe(1);
    select(A);
    expect(editor.marked).toEqual(A);
    editor.focus = false; editor.cursor = null; editor.marked = null; // o foco passou para a conversa e o conteúdo recarregou
    scope.refresh();
    expect(editor.marked as SelectedBlocks | null).toEqual(A);
    expect(editor.reports).toEqual([A]);
});

test('o × larga o âmbito e o mesmo bloco volta a poder ser escolhido', () => {
    const { scope, editor, select } = setup();
    scope.setOpen(true);
    select(A);
    scope.clear();
    expect(editor.marked).toBeNull();
    select(A);
    expect(editor.reports).toEqual([A, null, A]);
});

test('cliques: "keep" não mexe; num painel larga só o âmbito (o cursor fica); fora larga os dois', () => {
    const { scope, editor, select } = setup();
    scope.setOpen(true);
    select(A);
    scope.click('keep');
    expect(editor.marked).toEqual(A);
    scope.click('scope');
    expect(editor.marked).toBeNull();
    expect(editor.drops).toBe(1);
    select(A);
    scope.click('all');
    expect(editor.drops).toBe(2);
    expect(editor.reports.at(-1)).toBeNull();
});

test('fechar a conversa esquece o âmbito', () => {
    const { scope, editor, select } = setup();
    scope.setOpen(true);
    select(A);
    scope.setOpen(false);
    expect(editor.marked).toBeNull();
    expect(editor.reports.at(-1)).toBeNull();
});

test('clickKind: editor, menus do editor e controlos da conversa ficam; painéis laterais e o resto largam', () => {
    document.body.innerHTML = `
        <div id="editor"><span id="in"></span></div><div class="tox"><b id="tox"></b></div><div data-editor-ui><i id="menu"></i></div>
        <aside class="fixed" data-ai-sidebar><button id="send"></button><p id="chat"></p></aside>
        <aside class="fixed"><button id="panel"></button></aside><aside class="sticky"><button id="estrutura"></button></aside>`;
    const kind = (id: string) => clickKind(document.getElementById(id)!, document.getElementById('editor'));
    expect(['in', 'tox', 'menu', 'send'].map(kind)).toEqual(['keep', 'keep', 'keep', 'keep']);
    expect(kind('panel')).toBe('scope');
    expect(['chat', 'estrutura'].map(kind)).toEqual(['all', 'all']);
    expect(clickKind(document.createElement('div'))).toBe('keep'); // já saiu da página (um menu que se fechou)
});

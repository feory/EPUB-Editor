import { test, expect } from 'bun:test';
import { Window } from 'happy-dom';
import { clearDiffMarks, paintDiffMarks, registerDiffMarks } from './diffMarks';
import { getNonEmptyBlocks } from '../utils/editorDom';
import { diffParagraphs } from '../../../workers/diff.worker';

const doc = new Window().document as unknown as Document;
const bodyOf = (html: string) => { const el = doc.createElement('div'); el.innerHTML = html; return el; };
const REF = ['Primeiro parágrafo do livro.', 'O gato preto dormia.'];
const EDITOR = ['Primeiro parágrafo do livro.', 'O gato branco dormia.'];
const items = diffParagraphs(EDITOR, REF);
const htmlOf = (paras: string[]) => paras.map((p) => `<p>${p}</p>`).join('');

test('pinta o parágrafo alterado e limpar repõe o HTML', () => {
    const body = bodyOf(htmlOf(EDITOR));
    expect([...paintDiffMarks(getNonEmptyBlocks(body), items)]).toEqual([1]);
    expect(body.querySelector('p.diff-modify span.diff-char-add')).not.toBeNull();
    expect(body.textContent).toBe(EDITOR.join(''));
    clearDiffMarks(body);
    expect(body.innerHTML).toBe(htmlOf(EDITOR));
});

test('texto escrito enquanto se comparava, parágrafo inserido acima ou outro capítulo: não se reescreve nada', () => {
    for (const now of [['Primeiro parágrafo do livro.', 'O gato branco dormia ao sol.'], ['Novo.', ...EDITOR], ['Outro', 'capítulo']]) {
        const body = bodyOf(htmlOf(now));
        expect(paintDiffMarks(getNonEmptyBlocks(body), items).size).toBe(0);
        expect(body.textContent).toBe(now.join(''));
    }
});

test('serializer: tira só o realce e deixa as outras classes', () => {
    let filter!: (nodes: never[]) => void;
    registerDiffMarks({ on: (_n, cb) => cb(), serializer: { addAttributeFilter: (_n, cb) => { filter = cb as typeof filter; } } });
    const node = (cls: string) => ({ cls: cls as string | null, unwrapped: false, attr(_n: string, v?: string | null) { if (v !== undefined) this.cls = v; return this.cls ?? undefined; }, unwrap() { this.unwrapped = true; } });
    const nodes = [node('p-indent diff-modify'), node('diff-highlight'), node('diff-char-add'), node('p-quote')];
    filter(nodes as never[]);
    expect(nodes.map((n) => [n.cls, n.unwrapped])).toEqual([['p-indent', false], [null, false], ['diff-char-add', true], ['p-quote', false]]);
});

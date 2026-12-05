/** Rascunho de um estilo de utilizador: pré-visualiza ao vivo, desfaz ao fechar, guarda o rascunho + o que os controlos não representam. */
import { test, expect, beforeAll } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { StyleProvider, useStyles } from '../../../context/StyleContext';
import { createCustomStyle } from '../../../utils/book-css';
import { charStyles } from '../../../utils/user-styles';
import { useStyleDraft, type StyleCodec } from './useStyleDraft';

beforeAll(() => {
    const win = new Window();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).window = win;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).document = win.document;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
});

// Um codec mínimo: os controlos só conhecem `color`; o resto das declarações tem de sobreviver ao guardar.
const COLOR: StyleCodec<string> = {
    read: (decls) => {
        const parts = decls.split(';').map((d) => d.trim()).filter(Boolean);
        const color = parts.find((d) => d.startsWith('color:'));
        return { value: color ? color.slice(6).trim() : '', rest: parts.filter((d) => d !== color) };
    },
    write: (color) => (color ? `color: ${color};` : ''),
};

function mount() {
    const r = createCustomStyle('p { margin: 0; }', 'c-destaque', 'color: red; letter-spacing: 1px;');
    if (!('css' in r)) throw new Error(r.error);
    const css = r.css;
    const saved: [string, string][] = [];
    let draft!: ReturnType<typeof useStyleDraft<string>>;
    let temp: string | null = null;
    const Harness = () => {
        draft = useStyleDraft(charStyles, COLOR, 'c-destaque', css, (body, cls) => { saved.push([body, cls]); return null; });
        return null;
    };
    const Editor = ({ open }: { open: boolean }) => <StyleProvider>{open && <Harness />}<Probe /></StyleProvider>;
    const Probe = () => { temp = useStyles().tempCss; return null; };
    const root = createRoot(document.createElement('div'));
    act(() => root.render(<Editor open />));
    return {
        draft: () => draft, temp: () => temp, saved,
        act: (fn: () => void) => act(fn),
        close: () => act(() => root.render(<Editor open={false} />)),
    };
}

test('cada alteração pré-visualiza já; fechar desfaz a pré-visualização', () => {
    const t = mount();
    t.act(() => t.draft().update('blue'));
    expect(t.temp()).toContain('color: blue;');
    t.close();
    expect(t.temp()).toBeNull();
});

test('guardar leva o rascunho, as declarações que os controlos não representam e o nome novo', () => {
    const t = mount();
    t.act(() => { t.draft().update('green'); t.draft().setName('Forte'); });
    t.act(() => t.draft().save());
    expect(t.saved).toEqual([['color: green; letter-spacing: 1px;', 'c-forte']]);
});

test('sem nome: erro, nada guardado; mudar o rascunho apaga o erro', () => {
    const t = mount();
    t.act(() => t.draft().setName('  '));
    t.act(() => t.draft().save());
    expect(t.draft().error).toBe('Dá um nome ao estilo.');
    expect(t.saved).toEqual([]);
    t.act(() => t.draft().update('red'));
    expect(t.draft().error).toBe('');
});

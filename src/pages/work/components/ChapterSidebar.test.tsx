/** Estrutura: recolher uma parte (Título 1) esconde o que está por baixo; abrir um capítulo lá dentro volta a abri-la. */
import { test, expect, beforeAll } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { ChapterSidebar } from './ChapterSidebar';
import type { ChapterActions } from '../chapterActions';

beforeAll(() => {
    const win = new Window();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).window = win;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).document = win.document;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
});

test('recolher uma parte e reabri-la ao abrir um capítulo lá dentro', async () => {
    const chapters = [{ title: 'Parte', level: 'h1' as const }, { title: 'Filho', level: 'h2' as const }, { title: 'Outra', level: 'h1' as const }];
    const host = document.createElement('div');
    const root = createRoot(host);
    const show = (active: number) => act(async () => root.render(
        <ChapterSidebar chapters={chapters} activeChapterIndex={active} isFocusMode={false} isSidebarOpen readOnly
            onToggleSidebar={() => {}} onSelectChapter={() => {}} actions={{} as ChapterActions} />,
    ));
    await show(-1);
    expect(host.textContent).toContain('Filho');
    await act(async () => (host.querySelector('[aria-label="Recolher Parte"]') as HTMLElement).click());
    expect(host.textContent).not.toContain('Filho');
    expect(host.textContent).toContain('Outra');
    await show(1);
    expect(host.textContent).toContain('Filho');
    await act(async () => root.unmount());
});

test('procura: só com muitas entradas, sem acentos', async () => {
    const chapters = Array.from({ length: 21 }, (_, i) => ({ title: i === 7 ? 'A polícia' : `Capítulo ${i}`, level: 'h1' as const }));
    const host = document.createElement('div');
    const root = createRoot(host);
    await act(async () => root.render(
        <ChapterSidebar chapters={chapters} activeChapterIndex={-1} isFocusMode={false} isSidebarOpen readOnly
            onToggleSidebar={() => {}} onSelectChapter={() => {}} actions={{} as ChapterActions} />,
    ));
    expect(host.querySelector('input[type="search"]')).toBeNull();
    await act(async () => (host.querySelector('[aria-label="Procurar na Estrutura"]') as HTMLElement).click());
    const input = host.querySelector('input[type="search"]') as HTMLInputElement;
    expect(host.textContent).not.toContain('21 Capítulos');
    // Pelo onChange do React: o evento sintético de input em happy-dom depende da ordem em que o react-dom foi carregado.
    const props = (input as unknown as Record<string, { onChange: (e: unknown) => void }>)[Object.keys(input).find((k) => k.startsWith('__reactProps'))!];
    await act(async () => props.onChange({ target: { value: 'policia' } }));
    expect(host.textContent).toContain('A polícia');
    expect(host.textContent).not.toContain('Capítulo 3');
    await act(async () => root.unmount());
});

test('recolher todas as partes e voltar a abri-las', async () => {
    const chapters = [{ title: 'Um', level: 'h1' as const }, { title: 'Filho um', level: 'h2' as const }, { title: 'Dois', level: 'h1' as const }, { title: 'Filho dois', level: 'h2' as const }];
    const host = document.createElement('div');
    const root = createRoot(host);
    await act(async () => root.render(
        <ChapterSidebar chapters={chapters} activeChapterIndex={-1} isFocusMode={false} isSidebarOpen readOnly
            onToggleSidebar={() => {}} onSelectChapter={() => {}} actions={{} as ChapterActions} />,
    ));
    const click = (label: string) => act(async () => (host.querySelector(`[aria-label="${label}"]`) as HTMLElement).click());
    await click('Recolher todas as partes');
    expect(host.textContent).not.toContain('Filho');
    await click('Abrir todas as partes');
    expect(host.textContent).toContain('Filho um');
    expect(host.textContent).toContain('Filho dois');
    await act(async () => root.unmount());
});

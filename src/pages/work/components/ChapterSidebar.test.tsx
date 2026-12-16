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

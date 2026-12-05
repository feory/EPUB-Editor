import { useMemo } from 'react';
import type { RefObject } from 'react';
import { splitChapters } from '../../../utils/chapters';
import { extractParagraphs } from '../../../utils/diff-text';
import { useLive } from '../../../hooks/useLive';
import { createNavigator, type Navigator } from './chapterJump';
import type { WorkEditorRef } from '../components/WorkEditor';

const blocksIn = (part: string) => new DOMParser().parseFromString(part, 'text/html').body.children.length;

/** O navegador do editor (ver createNavigator), estável entre renders: lê o capítulo ativo e o livro na hora de cada salto. */
export function useChapterNavigator(
    editorRef: RefObject<WorkEditorRef | null>, fullHtmlContent: string, activeChapterIndex: number, setActiveChapterIndex: (index: number) => void,
): Navigator {
    const live = useLive({ fullHtmlContent, activeChapterIndex, setActiveChapterIndex });
    return useMemo(() => createNavigator(() => ({
        active: live.current.activeChapterIndex,
        setActive: (chapter) => live.current.setActiveChapterIndex(chapter),
        afterChapterChange: (then) => editorRef.current?.afterChapterChange(then),
        parts: () => splitChapters(live.current.fullHtmlContent),
        scrollToParagraph: (index, placeCursor) => editorRef.current?.scrollToParagraph(index, placeCursor),
        scrollToBlock: (index) => editorRef.current?.scrollToBlock(index),
    }), { paragraph: (part) => extractParagraphs(part).length, block: blocksIn }), [editorRef, live]);
}

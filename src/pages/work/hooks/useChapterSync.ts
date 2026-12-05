import { useState, useRef, useEffect, useMemo, useCallback, startTransition } from 'react';
import type React from 'react';
import { cleanHeadings } from '../../../utils/html-cleaner';
import { splitChapters, countChapterMarkers, classifyChapterPart, type ChapterLevel } from '../../../utils/chapters';
import { replaceChapterContent } from './contentReducer';
import type { ContentState, ContentAction } from './contentReducer';

type ChapterPart = { title: string; content: string; level: ChapterLevel; hrTag?: string; _size?: number };

export function useChapterSync(
    contentState: ContentState,
    dispatch: React.Dispatch<ContentAction>,
    skipSyncRef: React.MutableRefObject<boolean>,
    // Reporta já a edição à espera de ser reportada pelo editor (WorkEditor.flushContent) —
    // chamado ANTES de ler localContentRef para gravar/trocar de capítulo. Tem de ser estável.
    flushEditor?: () => void,
) {
    const { fullHtml, activeChapterIndex } = contentState;

    const cleanHtmlCacheRef = useRef<{ html: string; cleaned: string } | null>(null);
    const splitCacheRef = useRef<{ html: string; parts: string[] } | null>(null);

    const cleanHtmlCached = useCallback((html: string): string => {
        if (cleanHtmlCacheRef.current?.html === html) return cleanHtmlCacheRef.current.cleaned;
        const cleaned = cleanHeadings(html);
        cleanHtmlCacheRef.current = { html, cleaned };
        return cleaned;
    }, []);

    const splitHtmlIntoParts = useCallback((html: string): string[] => {
        if (splitCacheRef.current?.html === html) return splitCacheRef.current.parts;
        const parts = splitChapters(html);
        splitCacheRef.current = { html, parts };
        return parts;
    }, []);

    const isLargeBook = useMemo(() => fullHtml.length > 500 * 1024, [fullHtml.length]);

    // Computados via useMemo (não pela função com cache em ref — essa é só para
    // chamadores fora do render, ver efeito abaixo que mantém a cache quente para eles).
    const cleanedFullHtml = useMemo(() => cleanHeadings(fullHtml), [fullHtml]);
    const filteredParts = useMemo(
        () => splitChapters(cleanedFullHtml),
        [cleanedFullHtml]
    );

    useEffect(() => {
        cleanHtmlCacheRef.current = { html: fullHtml, cleaned: cleanedFullHtml };
        splitCacheRef.current = { html: cleanedFullHtml, parts: filteredParts };
    }, [fullHtml, cleanedFullHtml, filteredParts]);

    const chapters = useMemo<ChapterPart[]>(() => {
        if (!fullHtml) return [];
        // Never drop a part: chapters[] must stay 1:1 with the split parts,
        // otherwise sidebar indices write edits into the wrong chapter.
        return filteredParts.map((content, index) => {
            const { title, level, hrTag } = classifyChapterPart(content, index);
            return isLargeBook
                ? { title, content: '', level, hrTag, _size: content.length }
                : { title, content, level, hrTag };
        });
    }, [fullHtml, isLargeBook, filteredParts]);

    const currentEditorContent = useMemo(() => {
        if (activeChapterIndex === -1) return fullHtml;
        return filteredParts[activeChapterIndex] || '';
    }, [fullHtml, activeChapterIndex, filteredParts]);

    const getSyncedHtmlContent = useCallback(() => cleanHtmlCached(fullHtml), [fullHtml, cleanHtmlCached]);

    // Refs so changeActiveChapter can flush pending edits without depending on
    // content state (callback stays stable per keystroke — sidebar memoization).
    const localContentRef = useRef(currentEditorContent);
    const syncedContentRef = useRef(currentEditorContent);
    // Confirma que o TinyMCE já reportou pelo menos uma vez conteúdo real (não vazio) DEPOIS da
    // troca/carregamento atual — protege o guard de "vazio transitório" mais abaixo: entrar num
    // livro e mudar logo de capítulo apanha o TinyMCE ainda a inicializar (setup.ts liga os
    // listeners antes de a `value` controlada assentar), e o 1º handleEditorChange que chega
    // pode ser um vazio bolha do próprio arranque do editor, não o utilizador a apagar texto.
    // Só depois de ver conteúdo real é que um vazio a seguir passa a ser tratado como apagar
    // de propósito (ver useChapterSync.test.tsx para o caso reproduzido: vazio logo após
    // CHANGE_CHAPTER apagava o capítulo inteiro ao fim do debounce).
    const sawRealContentRef = useRef(false);

    // Livro completo INCLUINDO a edição que ainda está presa no debounce (800/1500ms).
    // getSyncedHtmlContent deriva só do fullHtml, logo devolvia conteúdo antigo a quem grava:
    // escrever e carregar em Guardar (ou sair) dentro da janela do debounce não gravava nada.
    const getLatestHtmlContent = useCallback(() => {
        flushEditor?.();
        const pending = localContentRef.current;
        const cleanedHtml = cleanHtmlCached(fullHtml);
        if (skipSyncRef.current || pending === syncedContentRef.current) return cleanedHtml;
        if (!pending && activeChapterIndex === -1) return cleanedHtml; // vazio transitório
        return replaceChapterContent(fullHtml, pending, activeChapterIndex, cleanedHtml) ?? cleanedHtml;
    }, [fullHtml, activeChapterIndex, cleanHtmlCached, skipSyncRef, flushEditor]);

    const changeActiveChapter = useCallback((index: number) => {
        if (index === activeChapterIndex) return;
        flushEditor?.();
        // Flush edits still inside the debounce window to THIS chapter before
        // switching, otherwise they are lost (timer cleared) or, worse, written
        // into the destination chapter (duplicated chapters). Mesmo guard de vazio
        // transitório do efeito de debounce abaixo, e com a MESMA polaridade: em
        // "Documento Completo" (activeChapterIndex === -1) um vazio nunca é aceite (apaga o
        // livro inteiro — replaceChapterContent com índice -1 devolve o conteúdo tal e qual);
        // dentro de um capítulo real só depois de o TinyMCE confirmar conteúdo real
        // (sawRealContentRef). Sem isto, trocar de capítulo (mesmo a partir de "Documento
        // Completo") antes de o TinyMCE acabar de inicializar apagava o livro aqui, sem
        // sequer esperar pelo debounce.
        if (!skipSyncRef.current && localContentRef.current !== syncedContentRef.current
            && (localContentRef.current || (activeChapterIndex !== -1 && sawRealContentRef.current))) {
            dispatch({ type: 'UPDATE_CONTENT', content: localContentRef.current, chapterIndex: activeChapterIndex });
        }
        if (isLargeBook) dispatch({ type: 'SET_LOADING', loading: true });
        startTransition(() => dispatch({ type: 'CHANGE_CHAPTER', index }));
    }, [activeChapterIndex, isLargeBook, dispatch, skipSyncRef, flushEditor]);

    const [localEditorContent, setLocalEditorContent] = useState(currentEditorContent);
    const bufferChapterRef = useRef(activeChapterIndex); // capítulo a que o buffer local pertence
    // Resincroniza o buffer local (estado independente, mutado depois por handleEditorChange)
    // sempre que currentEditorContent muda (troca de capítulo/carregamento) — não é estado
    // puramente derivado, por isso o efeito é a via legítima (o "sem Effect" do React exige
    // mexer só em setState durante o render, nunca em refs, o que este hook também precisa).
    useEffect(() => {
        // Eco do NOSSO UPDATE_CONTENT (o capítulo voltou igual ao que o debounce enviou) com uma edição mais recente já no
        // buffer: não a repor por cima. Acontecia quando o report do editor chegava na mesma renderização que o UPDATE_CONTENT
        // — o buffer voltava ao texto enviado, o editor recarregava-o e perdia-se o que se escreveu depois.
        const sameChapter = bufferChapterRef.current === activeChapterIndex;
        bufferChapterRef.current = activeChapterIndex;
        if (sameChapter && currentEditorContent === syncedContentRef.current && localContentRef.current !== currentEditorContent) return;
        setLocalEditorContent(currentEditorContent);
        localContentRef.current = currentEditorContent;
        syncedContentRef.current = currentEditorContent;
        // Vazio já reset é seguro (não há nada a confirmar); conteúdo real precisa de
        // handleEditorChange o reportar de volta antes de um vazio ser aceite como apagar.
        sawRealContentRef.current = !currentEditorContent;
    }, [currentEditorContent, activeChapterIndex]);

    const handleEditorChange = useCallback((newContent: string) => {
        if (newContent) sawRealContentRef.current = true;
        localContentRef.current = newContent;
        setLocalEditorContent(newContent);
    }, []);

    // Debounced sync: local editor content → reducer.
    // Larger documents use a longer debounce to reduce regex frequency / jank.
    useEffect(() => {
        if (skipSyncRef.current) return;
        // Vazio só é aceite dentro de um capítulo (apagar o texto todo de um capítulo é
        // legítimo e antes nunca chegava ao reducer). Em "Documento Completo" continua
        // bloqueado: aí um vazio é sempre transitório (editor ainda sem conteúdo) e
        // aplicá-lo apagaria o livro inteiro. Dentro de um capítulo, só aceite depois de o
        // TinyMCE já ter confirmado conteúdo real (sawRealContentRef) — sem isto, um vazio
        // transitório do arranque do editor (troca de capítulo antes de o TinyMCE acabar de
        // inicializar) apagava o capítulo todo.
        if (!localEditorContent && (activeChapterIndex === -1 || !sawRealContentRef.current)) return;

        const debounceMs = localEditorContent.length > 500_000 ? 1500 : 800;
        const timer = setTimeout(() => {
            if (skipSyncRef.current) return;

            if (activeChapterIndex !== -1) {
                // A chapter part begins with its own marker; a 2nd marker means a new chapter was created mid-edit
                const markerCount = countChapterMarkers(localEditorContent);
                if (markerCount > 1) {
                    dispatch({ type: 'UPDATE_CONTENT', content: localEditorContent, chapterIndex: activeChapterIndex });
                    syncedContentRef.current = localEditorContent;
                    startTransition(() => dispatch({ type: 'CHANGE_CHAPTER', index: activeChapterIndex + 1 }));
                    return;
                }
            }
            dispatch({ type: 'UPDATE_CONTENT', content: localEditorContent, chapterIndex: activeChapterIndex });
            syncedContentRef.current = localEditorContent;
        }, debounceMs);

        return () => clearTimeout(timer);
    }, [localEditorContent, activeChapterIndex, dispatch, skipSyncRef]);

    // Reset active chapter if it goes out of bounds
    useEffect(() => {
        if (activeChapterIndex !== -1 && activeChapterIndex >= chapters.length) {
            dispatch({ type: 'CHANGE_CHAPTER', index: -1 });
        }
    }, [chapters.length, activeChapterIndex, dispatch]);

    // Identidade estável entre renders sem mudança real — sem isto, todo consumidor que
    // dependa do objeto inteiro (useEffect/useMemo com `chapterSync` nas deps) reexecutava
    // a cada render deste hook, mesmo sem nenhum dos campos ter mudado.
    return useMemo(() => ({
        chapters,
        localEditorContent,
        handleEditorChange,
        isLargeBook,
        getSyncedHtmlContent,
        getLatestHtmlContent,
        changeActiveChapter,
        splitHtmlIntoParts,
    }), [chapters, localEditorContent, handleEditorChange, isLargeBook, getSyncedHtmlContent, getLatestHtmlContent, changeActiveChapter, splitHtmlIntoParts]);
}

import { useState, useRef, useEffect, useCallback, useMemo, useReducer } from 'react';
import type { RefObject } from 'react';
import { useLive } from '../../hooks/useLive';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { ebooksApi, type AiChange } from '../../api/ebooks-api';
import { useNotification } from '../../context/NotificationContext';
import { useStyles } from '../../context/StyleContext';
import type { ImageSettings } from '../../components/MarginPreview';
import { compressHtmlAsync, decompressHtml } from '../../utils/compression';
import { cleanEditorHtml } from '../../utils/html-cleaner';
import type { ImportOptions } from '../../utils/html-cleaner';
import { splitBook } from '../../utils/chapters';
import { drafts } from '../../utils/local-draft';
import { sendOnUnload } from './sendOnUnload';
import type { Draft } from '../../utils/local-draft';
import { listSubtitles, listParagraphStyles } from '../../utils/indice-links';
import { savedSubtitleStyles } from '../../utils/indice-styles';
import type { PdfPageText } from '../../services/page-list/pdf-pages';
import type { DocxStyleMapping } from '../../services/import/document-importer';
import type { PageAnchor } from '../../services/page-list/pdf-text';

import { createSaver } from './saver';
import * as bookEdit from './bookEdit';
import type { Book, BookEdit } from './bookEdit';
import type { AiPlanInput, AiCssSide } from './ai/aiPlan';
import { createAiTransactions, BookChangedError, type ApplyResult } from './ai/aiTransaction';
import { ebooksAiHistory } from './ai/aiHistoryPort';
import type { ChapterActions } from './chapterActions';
import { contentReducer, initialContentState } from './hooks/contentReducer';
import { useChapterSync } from './hooks/useChapterSync';
import { useEbookImport } from './hooks/useEbookImport';
import { useEbookExport } from './hooks/useEbookExport';
import { useEbookValidation } from './hooks/useEbookValidation';
import { useEbookHistory } from './hooks/useEbookHistory';
import { useVersionDiff } from './hooks/useVersionDiff';
import { useEbookGrammar } from './hooks/useEbookGrammar';
import { usePresence, releaseAfter, whenLeft } from './hooks/usePresence';
import type { WorkEditorRef } from './components/WorkEditor';
import type { UserStyleKind } from '../../utils/user-styles';

/** `startChapter`: em que capítulo abrir (-1 = o livro todo), dado o número de capítulos. */
export function useEbookWork(isbn: string | undefined, editorRef?: RefObject<WorkEditorRef | null>, startChapter?: (chapterCount: number) => number) {
    const queryClient = useQueryClient();
    const { showNotification, hideNotification } = useNotification();
    const { customCss } = useStyles();

    const [contentState, dispatch] = useReducer(contentReducer, initialContentState);
    const initializedRef = useRef(false);

    // --- Chapter sync (local editor content ↔ reducer, chapters list, undo/redo) ---
    // editorRef é estável → flushEditor também (deps dos callbacks do useChapterSync).
    const flushEditor = useCallback(() => editorRef?.current?.flushContent(), [editorRef]);
    const chapterSync = useChapterSync(contentState, dispatch, flushEditor);

    // --- Presence / edit-lock (2º utilizador = só leitura, nunca grava) ---
    const presence = usePresence(isbn);
    const readOnly = presence.readOnly;

    // --- Ebook metadata ---
    const { data: ebook } = useQuery({
        queryKey: ['ebook', isbn],
        queryFn: async () => (await ebooksApi.get(isbn!)).data.data,
        enabled: !!isbn,
    });

    // --- Initial content load ---
    const { data: contentData, isLoading: isLoadingContent, isError: contentFailed } = useQuery({
        queryKey: ['ebook-content', isbn],
        queryFn: async () => {
            await whenLeft(isbn!);
            try {
                const response = await ebooksApi.getContent(isbn!);
                return { content: decompressHtml(response.data.content), source: 'saved' as const };
            } catch (err) {
                // 404 = livro genuinamente sem conteúdo gravado ainda (caso normal, "source: none").
                // Qualquer outro erro (rede, timeout, 5xx) tem de propagar — engoli-lo aqui fazia
                // cache permanente (staleTime: Infinity) de um resultado "vazio" falso-positivo,
                // sem retry, só corrigível com reload da página inteira.
                if (isAxiosError(err) && err.response?.status === 404) {
                    return { content: '', source: 'none' as const };
                }
                throw err;
            }
        },
        enabled: !!isbn,
        staleTime: Infinity, // durante a sessão o texto é o do editor
        gcTime: 0,           // ao reabrir lê-se o do servidor: outra pessoa pode ter gravado
    });

    const startChapterLive = useLive(startChapter);
    useEffect(() => {
        if (contentData?.content && !initializedRef.current) {
            const html = cleanEditorHtml(contentData.content);
            dispatch({ type: 'LOAD_CONTENT', payload: html });
            // Logo no capítulo onde se ficou: carregar antes o livro todo no editor era trabalho deitado fora.
            const start = startChapterLive.current?.(splitBook(html).length) ?? -1;
            if (start !== -1) dispatch({ type: 'CHANGE_CHAPTER', index: start });
            initializedRef.current = true;
        }
    }, [contentData, startChapterLive]);

    // Sem isto o editor abria vazio e calado: parecia que o livro se tinha perdido.
    useEffect(() => {
        if (contentFailed) showNotification('error', 'Não foi possível abrir o texto do livro. Recarrega a página ou restaura uma versão do histórico.', 10000);
    }, [contentFailed, showNotification]);

    // --- Save --- (regras no saver.ts; aqui só se liga ao React, à cache e às notificações)
    const [lastSaved, setLastSaved] = useState<Date | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const [unsaved, setUnsaved] = useState(false);
    const [draft, setDraft] = useState<Draft | null>(null);
    // Gravar usa SEMPRE o getter "latest" (inclui a edição ainda presa no debounce) — não o
    // getSyncedHtmlContent, que só vê o que já passou pelo reducer.
    const { getLatestHtmlContent } = chapterSync;
    // `chapterSync` e o capítulo ativo também: uma operação com await (PDF, assistente) acaba muitos renders depois de começar.
    const live = useLive({ getLatestHtmlContent, readOnly, chapterSync, activeChapterIndex: contentState.activeChapterIndex });

    // `live` só é lido dentro dos callbacks do saver (efeitos/eventos), nunca no render.
    const saver = useMemo(() => !isbn ? null : createSaver({
        isbn,
        getContent: () => live.current.getLatestHtmlContent(),
        send: async (content) => { await ebooksApi.saveContent(isbn, await compressHtmlAsync(content)); },
        sendOnUnload: (content) => sendOnUnload(isbn, content),
        drafts,
        readOnly: () => live.current.readOnly,
        onBusy: setIsSaving,
        onDirty: setUnsaved,
        onSaved: (_content, notify) => {
            setLastSaved(new Date());
            queryClient.invalidateQueries({ queryKey: ['ebook-history', isbn] });
            if (notify) showNotification('success', 'Guardado com sucesso!');
        },
        onFailed: (notify, exit, error) => {
            if (exit) return; // sem UI para avisar; o rascunho local oferece-se ao reabrir
            console.error('[Autosave] Erro ao guardar');
            // Outro a editar, versão desatualizada ou livro na reciclagem: o aviso próprio já saiu (usePresence); "sem ligação" enganava.
            if (isAxiosError(error) && ['locked', 'stale', 'trashed'].includes(error.response?.data?.error)) return;
            // O rascunho local já tem este texto; o autosave seguinte (ou a rede de volta) tenta de novo.
            showNotification('error', notify
                ? 'Erro ao guardar o trabalho. Cópia guardada neste computador.'
                : 'Sem ligação ao servidor — cópia guardada neste computador.', 6000);
        },
    }), [isbn, queryClient, showNotification, live]);

    const save = useCallback((content: string, notify = false) => { void saver?.save(content, notify); }, [saver]);

    useEffect(() => saver?.start(), [saver]);

    useEffect(() => {
        if (!saver) return;
        const onOnline = () => void saver.onOnline();
        window.addEventListener('online', onOnline);
        return () => window.removeEventListener('online', onOnline);
    }, [saver]);

    // Sair do editor (voltar, ebook concluído, troca de rota): gravar o que ficou por gravar e só depois libertar o livro.
    useEffect(() => () => {
        if (!saver || !isbn) return;
        saver.exit('app');
        void releaseAfter(isbn, saver.idle());
    }, [saver, isbn]);

    useEffect(() => { if (presence.lost) saver?.keepDraft(); }, [presence.lost, saver]);

    // Fechar/recarregar o separador: keepalive; o browser avisa que há alterações por gravar.
    useEffect(() => {
        const onBeforeUnload = (e: BeforeUnloadEvent) => { if (saver?.exit('unload')) e.preventDefault(); };
        window.addEventListener('beforeunload', onBeforeUnload);
        return () => window.removeEventListener('beforeunload', onBeforeUnload);
    }, [saver]);

    // Texto assentou: linha de base (1.ª vez), rascunho local e oferta de recuperação (1.ª vez).
    useEffect(() => {
        if (!saver || !contentState.fullHtml) return;
        saver.baseline();
        saver.contentChanged();
        void saver.checkDraft().then((d) => { if (d) setDraft(d); });
    }, [saver, contentState.fullHtml, readOnly]);

    // --- Import ---
    const onImport = useCallback(async (html: string): Promise<boolean> => {
        dispatch({ type: 'LOAD_CONTENT', payload: html });
        return await saver?.save(html) ?? false;
    }, [saver]);

    const restoreDraft = useCallback(() => {
        if (!draft || readOnly) return;
        saver?.resolveDraft(true);
        void onImport(cleanEditorHtml(draft.html)); // carrega + grava; o save confirmado apaga o rascunho
        setDraft(null);
    }, [draft, readOnly, saver, onImport]);

    const discardDraft = useCallback(() => {
        saver?.resolveDraft(false);
        setDraft(null);
    }, [saver]);

    const { importPdfMutation, importDocumentMutation, importStep } = useEbookImport({ isbn, onImport, showNotification });

    // --- Export & Preview ---
    const exportHook = useEbookExport({
        isbn,
        ebook,
        getLatestHtmlContent, // inclui a edição ainda no debounce — exportar/validar com o texto antigo era o bug
        customCss,
        showNotification,
    });

    // --- Validation ---
    const validation = useEbookValidation({
        isbn,
        getLatestHtmlContent, // inclui a edição ainda no debounce — exportar/validar com o texto antigo era o bug
        prepareEpubAssets: exportHook.prepareEpubAssets,
        customCss,
        showNotification,
        hideNotification,
    });

    // --- History ---
    const saveCurrent = useCallback(async () => await saver?.flush() ?? false, [saver]);
    const history = useEbookHistory({ isbn, readOnly, saveCurrent, onRestore: onImport, showNotification });

    // --- Diff entre dois saves ---
    const versionDiff = useVersionDiff(isbn);

    // --- Grammar ---
    const grammar = useEbookGrammar({ isbn, showNotification });

    // Grava conteúdo NOVO do livro inteiro no reducer + mantém o capítulo ativo (LOAD_CONTENT
    // põe activeChapterIndex a -1; restaurar a entrada onde estava) + autosave. Partilhado pelas
    // transformações de livro inteiro que substituem o fullHtml de uma vez (título de capítulo,
    // capitulares, page-list) — reorder/delete de capítulo NÃO usam isto: index deixa de ser
    // válido depois de mover/eliminar, restaurar seria a posição errada.
    const commitHtml = useCallback((html: string) => {
        const prevIndex = live.current.activeChapterIndex;
        // Sincroniza o editor DIRETAMENTE (dom.setHTML + undoManager.add(), ver
        // syncExternalContent em WorkEditor.tsx) antes do dispatch — devolve o fullHtml com o
        // segmento aberto RESERIALIZADO pelo TinyMCE, para bater certo com o que o wrapper
        // (@tinymce/tinymce-react) vai comparar no próximo render e não chamar setContent()
        // por baixo (que LIMPA a pilha de undo inteira). Guardamos SEMPRE esse html
        // (reconciliado), nunca o `html` cru recebido — é o que fica persistido.
        const syncedHtml = editorRef?.current?.syncExternalContent(html, prevIndex) ?? html;
        dispatch({ type: 'LOAD_CONTENT', payload: syncedHtml });
        if (prevIndex !== -1) dispatch({ type: 'CHANGE_CHAPTER', index: prevIndex });
        if (isbn) save(syncedHtml);
    }, [isbn, save, live, editorRef]);

    // --- Edição do livro (bookEdit.ts decide o quê; aqui só se aplica e se avisa) ---
    const getBook = useCallback((): Book => {
        const sync = live.current.chapterSync;
        const html = sync.getLatestHtmlContent();
        return { html, parts: sync.splitHtmlIntoParts(html), chapters: sync.chapters };
    }, [live]);

    const applyEdit = useCallback((edit: BookEdit | null) => {
        if (!edit) return;
        if (edit.html !== undefined) {
            if (edit.commit === 'keep') commitHtml(edit.html);
            else {
                // Recarregar limpa o anular do editor → o aviso leva um "Anular" que repõe o livro.
                const before = live.current.getLatestHtmlContent();
                const load = (html: string) => { dispatch({ type: 'LOAD_CONTENT', payload: html }); if (isbn) save(html); };
                load(edit.html);
                let after: string | undefined;
                setTimeout(() => { after = live.current.getLatestHtmlContent(); }, 0);
                if (edit.notice) {
                    showNotification(edit.notice.type, edit.notice.text, 10000, {
                        label: 'Anular',
                        run: () => {
                            if (live.current.getLatestHtmlContent() === after) load(before);
                            else showNotification('info', 'O livro já mudou depois disso. Recupera a versão anterior no Histórico.', 8000);
                        },
                    });
                }
                return;
            }
        }
        if (edit.notice) showNotification(edit.notice.type, edit.notice.text);
    }, [commitHtml, isbn, save, showNotification, live]);

    const chapterActions = useMemo<ChapterActions>(() => ({
        rename: (index, title) => applyEdit(bookEdit.renameChapter(getBook(), index, title)),
        reorder: (from, to) => applyEdit(bookEdit.moveChapter(getBook(), from, to)),
        changeLevel: (index, level) => applyEdit(bookEdit.changeLevel(getBook(), index, level)),
        toggleHidden: (index) => applyEdit(bookEdit.toggleHidden(getBook(), index)),
        remove: (index) => applyEdit(bookEdit.deleteChapter(getBook(), index)),
        duplicate: (index) => applyEdit(bookEdit.duplicateChapter(getBook(), index)),
        add: () => applyEdit(bookEdit.addChapter(getBook())),
    }), [applyEdit, getBook]);
    const handleRenameStyle = useCallback((kind: UserStyleKind, from: string, to: string) =>
        applyEdit(bookEdit.renameStyle(getBook(), kind, from, to)), [applyEdit, getBook]);
    const handleRemoveStyle = useCallback((kind: UserStyleKind, cls: string) =>
        applyEdit(bookEdit.removeStyle(getBook(), kind, cls)), [applyEdit, getBook]);
    const handleRemoveCommentAnchor = useCallback((anchorId: string) =>
        applyEdit(bookEdit.removeCommentAnchor(getBook(), anchorId)), [applyEdit, getBook]);
    const handleRenameImage = useCallback((oldId: string, newId: string) => applyEdit(bookEdit.renameImage(getBook(), oldId, newId)), [applyEdit, getBook]);
    const handleRemoveImages = useCallback((ids: readonly string[]) => applyEdit(bookEdit.removeImages(getBook(), ids)), [applyEdit, getBook]);
    const handleApplyDropCaps = useCallback(() => applyEdit(bookEdit.applyDropCaps(getBook())), [applyEdit, getBook]);
    const handleLinkIndiceEntries = useCallback((subtitleStyles?: readonly string[]) => applyEdit(bookEdit.linkIndice(getBook(), subtitleStyles)), [applyEdit, getBook]);
    const handleFormatIndex = useCallback((pages: PdfPageText[] | null) => applyEdit(bookEdit.formatIndex(getBook(), pages)), [applyEdit, getBook]);
    const getParagraphStyles = useCallback(() => listParagraphStyles(getBook().parts), [getBook]); // para o diálogo de "Ligações do Índice"
    // Mini-menu do editor ("Ligar a…"): uma entrada, ou null no alvo = remover a ligação.
    const handleLinkIndiceEntryManual = useCallback((pIndex: number, indiceChapterIndex: number, targetChapterIndex: number | null, subIndex?: number) =>
        applyEdit(bookEdit.linkIndiceEntry(getBook(), pIndex, indiceChapterIndex, targetChapterIndex, subIndex, savedSubtitleStyles(isbn ?? '') ?? undefined)), [applyEdit, getBook, isbn]);
    // Lido só ao abrir o dropdown "Ligar a…" (split do livro inteiro — não corre a cada edição).
    const getIndiceTargets = useCallback(
        (current: string) => {
            const { parts } = getBook();
            return { subtitles: listSubtitles(parts, savedSubtitleStyles(isbn ?? '') ?? undefined), currentChapterIndex: current ? parts.findIndex((p) => p.includes(`id="${current}"`)) : -1 };
        },
        [getBook, isbn],
    );
    // Plano da IA: a transação (aplicar / reverter, tudo-ou-nada) vive em ai/aiTransaction.ts; aqui só se ligam as portas ao React.
    const getBookParts = useCallback(() => getBook().parts, [getBook]);
    // Criada no momento de uso (nunca durante o render): as portas leem o livro mais recente por funções, não por valores.
    const aiTransactions = useCallback(() => (isbn ? createAiTransactions({
        history: ebooksAiHistory(isbn),
        book: { parts: () => getBook().parts, html: () => getBook().html, commit: (html, mode) => applyEdit({ html, commit: mode }) },
    }) : null), [isbn, getBook, applyEdit]);

    const handleApplyAiPlan = useCallback(async (plan: AiPlanInput, request: string, css: AiCssSide, summary: string[] = []): Promise<ApplyResult> => {
        const tx = aiTransactions();
        if (!tx || readOnly) return { status: 'invalid', errors: ['Modo leitura — outro utilizador está a editar.'] };
        const result = await tx.apply(plan, request, css, summary);
        if (result.status === 'invalid') showNotification('error', result.errors.join('; '));
        if (result.status === 'applied') showNotification('success', 'Alterações da IA aplicadas!');
        return result;
    }, [aiTransactions, readOnly, showNotification]);

    const handleRevertAiChange = useCallback(async (change: AiChange, css: AiCssSide): Promise<boolean> => {
        const tx = aiTransactions();
        if (!tx || readOnly) return false;
        try {
            await tx.revert(change, css);
            showNotification('success', 'Alteração da IA revertida!');
            return true;
        } catch (e) {
            console.error('[ai-changes] reverter falhou:', e);
            showNotification('error', e instanceof BookChangedError ? e.message : 'Não foi possível reverter.');
            return false;
        }
    }, [aiTransactions, readOnly, showNotification]);

    const handleRestoreAiChange = useCallback(async (change: AiChange, css: AiCssSide): Promise<boolean> => {
        const tx = aiTransactions();
        if (!tx || readOnly) return false;
        try {
            await tx.restore(change, css);
            showNotification('success', 'Alteração da IA reposta!');
            return true;
        } catch (e) {
            console.error('[ai-changes] repor falhou:', e);
            showNotification('error', e instanceof BookChangedError ? e.message : 'Não foi possível repor.');
            return false;
        }
    }, [aiTransactions, readOnly, showNotification]);

    const handleFixLinks = useCallback(() => {
        const { edit, report } = bookEdit.fixBookLinks(getBook());
        validation.setLinkValidation(report);
        applyEdit(edit);
    }, [applyEdit, getBook, validation]);
    // PDF carregado DEPOIS do import: anchors já vêm calculados de PrintPdfSidebar.
    const handleGeneratePageList = useCallback((anchors: PageAnchor[]) =>
        applyEdit(bookEdit.generatePageList(getBook(), anchors)), [applyEdit, getBook]);
    // Substituição no LIVRO todo (mini find/replace do editar HTML). getLatest inclui a edição
    // ainda presa no debounce.
    const countInWholeBook = useCallback((find: string): number => bookEdit.countInBook(getBook(), find), [getBook]);
    const handleReplaceInWholeBook = useCallback((find: string, replaceWith: string): number => {
        const { edit, count } = bookEdit.replaceInBook(getBook(), find, replaceWith);
        applyEdit(edit);
        return count;
    }, [applyEdit, getBook]);

    // --- Return public API (identical shape to original) ---
    return {
        ebook,
        status: ebook?.status,
        htmlContent: chapterSync.localEditorContent,
        setHtmlContent: chapterSync.handleEditorChange,
        fullHtmlContent: contentState.fullHtml,

        title: ebook?.title || '',
        author: ebook?.author || '',
        description: ebook?.description || '',
        publisher: ebook?.publisher || '',
        language: ebook?.language || 'pt',
        subjects: ebook?.subjects || '',
        pub_date: ebook?.pub_date || '',

        isLoading:
            isLoadingContent ||
            importPdfMutation.isPending ||
            importDocumentMutation.isPending ||
            isSaving ||
            exportHook.isPreviewing,
        isImporting: importPdfMutation.isPending || importDocumentMutation.isPending,
        importStep,
        isLoadingChapter: contentState.isLoadingChapter,
        isLargeBook: chapterSync.isLargeBook,
        lastSaved,
        unsaved,

        readOnly,
        presence,
        draft,
        restoreDraft,
        discardDraft,

        saveContent: useCallback(
            () => {
                if (readOnly) return; // modo leitura: nunca grava
                save(getLatestHtmlContent(), true);
            },
            [save, getLatestHtmlContent, readOnly]
        ),
        // Mesmo padrão silencioso de moveChapters/deleteChapterPart/createChapter (showNotif
        // omitido) — para mutações estruturais que persistem de imediato sem ser o botão
        // "Guardar" (ex. apagar um comentário: o toast genérico de guardar não faz sentido aí).
        saveContentSilently: useCallback(
            () => {
                if (readOnly) return;
                save(getLatestHtmlContent());
            },
            [save, getLatestHtmlContent, readOnly]
        ),

        showHistory: history.isHistoryOpen,
        setShowHistory: history.setIsHistoryOpen,
        historyFiles: history.historyFiles,
        epubFiles: history.epubFiles,
        fetchHistory: history.fetchHistory,
        loadHistoryFile: history.handleLoadHistory,
        setHistoryLabel: history.handleSetLabel,
        downloadEpubFile: history.handleDownloadEpub,
        refetchHistory: history.refetchHistory,
        versionDiff,

        validationResults: validation.validationResults,
        runValidation: validation.runValidation,
        setValidationResults: validation.setValidationResults,
        footnoteValidation: validation.footnoteValidation,
        setFootnoteValidation: validation.setFootnoteValidation,
        linkValidation: validation.linkValidation,
        setLinkValidation: validation.setLinkValidation,
        isValidating: validation.isValidating,
        handleValidate: validation.handleValidate,
        handleValidateEpub: validation.handleValidateEpub,
        handleValidateAccessibility: validation.handleValidateAccessibility,
        handleValidateLinks: validation.handleValidateLinks,

        grammarIssues: grammar.grammarIssues,
        setGrammarIssues: grammar.setGrammarIssues,
        grammarCache: grammar.grammarCache,
        handleSaveGrammar: grammar.handleSaveGrammar,
        handleResolveIssue: grammar.handleResolveIssue,
        handleResolveMultiple: grammar.handleResolveMultiple,

        chapterActions,
        handleApplyDropCaps,
        handleRemoveCommentAnchor,
        handleRemoveStyle,
        handleRenameStyle,
        handleLinkIndiceEntries,
        getParagraphStyles,
        handleFormatIndex,
        handleLinkIndiceEntryManual,
        getIndiceTargets,
        handleFixLinks,
        handleGeneratePageList,
        countInWholeBook,
        handleReplaceInWholeBook,
        handleRenameImage,
        handleRemoveImages,
        getBookParts,
        handleApplyAiPlan,
        handleRevertAiChange,
        handleRestoreAiChange,

        handleImportPdf: useCallback(
            (file: File, h: number, f: number, settings: ImageSettings, options: ImportOptions) =>
                importPdfMutation.mutate({ file, headerMargin: h, footerMargin: f, imageSettings: settings, options }),
            [importPdfMutation]
        ),
        handleImportDocument: useCallback(
            (file: File, options: ImportOptions, styleMapping?: DocxStyleMapping, epubClassMapping?: Record<string, string>) =>
                importDocumentMutation.mutate({ file, options, styleMapping, epubClassMapping }),
            [importDocumentMutation]
        ),

        handleExportEpub: exportHook.handleExport,
        getLatestHtmlContent,
        handlePreview: exportHook.handlePreview,
        previewBlob: exportHook.previewBlob,
        closePreview: exportHook.closePreview,

        chapters: chapterSync.chapters,
        activeChapterIndex: contentState.activeChapterIndex,
        setActiveChapterIndex: chapterSync.changeActiveChapter,

        // Função, não useMemo: só o modal de Estatísticas lê isto, mas o memo recalculava a
        // cada flush do debounce (strip de tags + contagem sobre o livro inteiro, ~6ms a 1,2MB)
        // mesmo com o modal fechado.
        getStats: useCallback(() => {
            const text = contentState.fullHtml.replace(/<[^>]*>/g, ' ');
            const words = text.trim().split(/\s+/).filter(w => w.length > 0).length;
            const estimatedPages = Math.ceil(words / 250);
            return {
                words,
                chars: text.length,
                chapterCount: chapterSync.chapters.length,
                estimatedPages,
            };
        }, [contentState.fullHtml, chapterSync.chapters.length]),
    };
}

import React, { useRef, useState, forwardRef, useImperativeHandle, useEffect, useCallback } from 'react';
import type { SelectedBlocks } from '../ai/aiSelection';
import { Editor } from '@tinymce/tinymce-react';
import type { RawEditorOptions } from 'tinymce';
import { useStyles } from '../../../context/StyleContext';
import { ebooksApi } from '../../../api/ebooks-api';
import { applyImportOptions, convertListsToDialogue } from '../../../utils/html-cleaner';
import { splitChapterSegments } from '../../../utils/chapters';
import { isBreakClass } from '../../../utils/chapter-filler';
import type { ImportOptions } from '../../../utils/html-cleaner';
import { cleanIndexText, INDEX_PAGE_LIST, isPageContinuation } from '../../../utils/index-cleaner';
import { sanitizeImageFilename } from '../../../utils/format';
import {
    getContentBlocks, getNonEmptyBlocks, unwrapNode, pulseHighlight,
} from '../utils/editorDom';
import { createGrammarHighlights, type GrammarHighlights } from '../editor/grammarHighlights';
import { runGrammarCheck } from '../utils/grammarCheck';
import { editorFontCss } from '../utils/editorFonts';
import { useBlockOverlays } from '../editor/useBlockOverlays';
import { useImageCrop } from './images/useImageCrop';
import { ImageCropModal } from './images/ImageCropModal';
import { applyBlockEdit, type BlockEdit, type BlockInfo } from '../editor/blockEditing';
import { BODY_CLASS } from '../editor/ephemeral';
import { tinymceEditorLike } from '../editor/blockEditingTinymce';
import { createEditorSetup, TOGGLE_BUTTONS, type EditorToggles, type ToggleName } from '../editor/setup';
import { syncCustomStyleFormats } from '../editor/formats';
import { paragraphStyles, charStyles } from '../../../utils/user-styles';
import { useLive } from '../../../hooks/useLive';
import { editBlocks } from '../editor/blockEdit';
import { buildContentStyle } from '../editor/contentStyles';
import { EDITOR_PLUGINS, EDITOR_TOOLBAR, STYLE_FORMATS, TEXT_PATTERNS } from '../editor/config';

// TinyMCE local bundle
import tinymce from 'tinymce/tinymce';
import { TABLE_I18N } from '../editor/tableI18n';
import 'tinymce/themes/silver/theme';
import 'tinymce/icons/default/icons';
import 'tinymce/models/dom/model';
import 'tinymce/plugins/advlist/plugin';
import 'tinymce/plugins/autolink/plugin';
import 'tinymce/plugins/lists/plugin';
import 'tinymce/plugins/link/plugin';
import 'tinymce/plugins/image/plugin';
import 'tinymce/plugins/charmap/plugin';
import 'tinymce/plugins/preview/plugin';
import 'tinymce/plugins/anchor/plugin';
import 'tinymce/plugins/searchreplace/plugin';
import 'tinymce/plugins/visualblocks/plugin';
import 'tinymce/plugins/code/plugin';
import 'tinymce/plugins/fullscreen/plugin';
import 'tinymce/plugins/insertdatetime/plugin';
import 'tinymce/plugins/media/plugin';
import 'tinymce/plugins/table/plugin';
import 'tinymce/plugins/quickbars/plugin';
import 'tinymce/plugins/help/plugin';
import 'tinymce/plugins/wordcount/plugin';
import '../editor/i18n';
import 'tinymce/skins/ui/oxide/skin.css';
import 'tinymce/skins/ui/oxide/content.css';
import type { TinyMCEEditor } from '../editor/types';
import { attachContentChannel, type ContentChannel } from '../editor/contentChannel';
import { pickFolio } from '../../../services/page-list/nearest-page';
import { normalizeEditorBody } from '../editor/normalizeBody';
import type { IndiceLinkSubtitle } from '../editor/overlays/IndiceLinkPanel';
import { useIndiceLinkPanel } from '../editor/overlays/useIndiceLinkPanel';
import { clickKind, type AiScope } from '../editor/aiScope';
import type { GrammarMatch } from '../hooks/useEbookGrammar';
import { imageSrc, imageIdsOf, bustSrc, imageTag } from '../../../utils/book-image';
import { ImageInsertModal, type ImageChoice, type CurrentImage } from './ImageInsertModal';

tinymce.addI18n('en', TABLE_I18N);

type FilePickerCallback = NonNullable<RawEditorOptions['file_picker_callback']>;
type BlobInfo = Parameters<NonNullable<RawEditorOptions['images_upload_handler']>>[0];

interface WorkEditorProps {
    htmlContent: string;
    setHtmlContent: (content: string) => void;
    isDragOver: boolean;
    onDragOver: (e: React.DragEvent) => void;
    onDragLeave: (e: React.DragEvent) => void;
    onDrop: (e: React.DragEvent) => void;
    getBookPages?: () => { all: number[]; previous: number[] };
    isbn: string | undefined;
    title?: string;
    activeChapterIndex: number;
    chapters: { title: string, content: string, level: string }[];
    onCountInWholeBook?: (find: string) => number;
    onReplaceInWholeBook?: (find: string, replaceWith: string) => number;
    grammarCache?: Record<string, GrammarMatch[]>;
    onGrammarCheck?: (matches: GrammarMatch[], cache?: Record<string, GrammarMatch[]>, keep?: string[]) => void;
    onGrammarClick?: (index: number) => void;
    onSave?: () => void;
    onExport?: () => void;
    onImageUploaded?: () => void;
    toggles?: EditorToggles;                        // botões de alternar da barra (Ver PDF, Modo livre, Modo Foco): ligado + clique
    onVisiblePageChange?: (page: number) => void;
    onLinkIndiceEntry?: (pIndex: number, indiceChapterIndex: number, targetChapterIndex: number | null, subIndex?: number) => void; // null = remover ligação
    getIndiceSubtitles?: () => IndiceLinkSubtitle[];
    onAddComment?: (anchorId: string) => void;
    onOpenPanel?: (panel: 'box' | 'table' | 'text', tab?: 'caixa') => void; // abre o painel de edição do bloco ('box', com `tab` o separador) ou do texto selecionado ('text')
    textPanelOpen?: boolean;
    onBlockChange?: (info: BlockInfo) => void;
    onSelectedBlock?: (block: SelectedBlocks | null) => void;
    aiOpen?: boolean;
    readOnly?: boolean;
    editorFont?: string;
    editorFontSize?: string;
}

// Agrupado por domínio (só a ordem/comentários — a forma do ref continua flat, sem
// namespaces; ver candidato D do architecture review desta sessão: restruturar em
// namespaces reais tocaria todos os call-sites por um ganho só de navegação, sem locality
// nova nenhuma — não compensa agora).
export interface WorkEditorRef {
    clearAiSelection: () => void;
    // Navegação / scroll
    scrollToContent: (text: string, paragraphIndex?: number) => void;
    /** N-ésimo parágrafo NÃO vazio (índice de `extractParagraphs`): ignora marcadores de capítulo e `<p>` vazios. */
    scrollToParagraph: (index: number, placeCursor?: boolean) => void;
    /** N-ésimo bloco de TOPO do capítulo carregado (todos, também os vazios e os marcadores: a posição que o `find_text` do assistente devolve). */
    scrollToBlock: (index: number) => void;
    /** Elemento do capítulo carregado que corresponde ao HTML de um relatório (id, ou etiqueta + src/href/alt + texto). Devolve se o achou. */
    scrollToHtml: (html: string) => boolean;
    /** Índice (como em `scrollToParagraph`) do parágrafo com o cursor; null sem editor/cursor. */
    cursorParagraph: () => number | null;
    /** Corre `fn` uma vez, depois da PRÓXIMA troca de capítulo (conteúdo carregado e scroll reposto). */
    afterChapterChange: (fn: () => void) => void;
    scrollToImage: (imageId: string) => boolean;
    scrollToPage: (folio: number) => boolean;

    // Comentários (mesmo trio que useCommentEditorSync consome)
    scrollToComment: (anchorId: string) => boolean;
    removeCommentAnchor: (anchorId: string) => boolean;
    setCommentResolved: (anchorId: string, resolved: boolean) => void;

    // Gramática: as marcas no texto (editor/grammarHighlights.ts) e a verificação
    grammar: GrammarHighlights;
    triggerGrammarCheck: () => void;

    // Diff (comparação de versões)
    highlightDiffContent: (items: import('../../../workers/diff.worker').DiffItem[]) => void;
    clearDiffHighlights: () => void;

    // Imagens
    removeImagesById: (imageIds: string[]) => string;
    refreshImage: (imageId: string) => void;

    // Conteúdo / sincronização
    insertContent: (content: string) => void;
    setContent: (content: string) => void;
    // Sincroniza o editor com um novo fullHtml (transformações de livro inteiro, ex.
    // useEbookWork.commitHtml) SEM limpar o undo — devolve o fullHtml reconciliado (segmento
    // reserializado) que o chamador deve persistir. Ver comentário na implementação.
    syncExternalContent: (newFullHtml: string, chapterIndex: number) => string;
    // Reporta JÁ (setHtmlContent) uma edição ainda à espera de ser reportada — quem lê o
    // conteúdo para gravar/trocar de capítulo chama isto antes (canal: editor/contentChannel.ts).
    flushContent: () => void;
    // Folio (data-page) do marcador de page-list em vigor onde o utilizador está: o cursor, se estiver
    // à vista, senão o topo da vista. null sem marcadores no que está carregado no editor.
    getCurrentFolio: () => number | null;
    /** O que "Limpar Índice Remissivo" mudaria, sem o aplicar. 'no-scope': sem seleção e fora de um capítulo de índice. */
    planIndexCleanup: (wholeChapter: boolean) => { changed: number; apply: () => void } | 'no-scope' | null;
    applyConversions: (options: ImportOptions) => void;

    // Edita o que está sob o cursor (painel lateral): caixa, bloco de texto, imagem, colunas, estilo
    editBlock: (edit: BlockEdit) => void;
    // Conta-gotas: cursor de cópia no editor, `onClick` a cada clique (o cursor já está no bloco clicado) e `onEscape` com Esc
    // no editor (o iframe não passa as teclas à página). Devolve o "parar".
    startFormatPainter: (onClick: () => void, onEscape: () => void) => () => void;
}

// Corte/substituição gravam os bytes SOBRE o mesmo imageId (mesmo src) — o <img> já montado no
// iframe não volta a pedir a imagem ao servidor sozinho (só troca de src dispara fetch). Cache-bust
// força o reload visual sem tocar no imageId/referências no HTML.
function refreshImageInEditor(editor: TinyMCEEditor | null, imageId: string) {
    if (!editor) return;
    const stamp = Date.now();
    editor.getBody().querySelectorAll('img').forEach((img: HTMLImageElement) => {
        if (imageIdsOf(img).includes(imageId)) img.setAttribute('src', bustSrc(img.getAttribute('src') || '', stamp));
    });
    editor.dispatch('change');
}

const WorkEditorComponent = forwardRef<WorkEditorRef, WorkEditorProps>((
    { htmlContent, setHtmlContent, isDragOver, onDragOver, onDragLeave, onDrop, isbn, title,
        activeChapterIndex, chapters, onCountInWholeBook, onReplaceInWholeBook, onGrammarCheck, onGrammarClick, onSave, onExport, grammarCache, onImageUploaded, toggles = {}, onVisiblePageChange, onLinkIndiceEntry, getIndiceSubtitles, onAddComment, onOpenPanel, textPanelOpen, onBlockChange, onSelectedBlock, aiOpen, readOnly, getBookPages, editorFont = 'default', editorFontSize = 'default' },
    ref
) => {
    const editorRef = useRef<TinyMCEEditor | null>(null);
    // Props lidas por código que corre uma só vez (setup() do TinyMCE, listeners): sempre as mais recentes.
    // chapters/activeChapterIndex só chegam ao botão "Ligar a capítulo…" do Índice por aqui.
    const ebookLabel = `${isbn ?? ''}${title ? ` - ${title}` : ''}`;
    const live = useLive({
        htmlContent, setHtmlContent, grammarCache, onGrammarCheck, onImageUploaded, onVisiblePageChange,
        toggles, ebookLabel, chapters, activeChapterIndex, getBookPages,
        onOpenPanel, textPanelOpen, onBlockChange, onSelectedBlock, aiOpen, readOnly,
        onSave, onExport, onGrammarClick, onAddComment,
    });
    const indiceLinkPanel = useIndiceLinkPanel(editorRef, { chapters, activeChapterIndex, getSubtitles: getIndiceSubtitles, onLink: onLinkIndiceEntry });
    const syncEditorHeightRef = useRef<() => void>(() => {});
    const overlays = useBlockOverlays(editorRef, {
        activeChapterIndex, onCountInWholeBook, onReplaceInWholeBook,
        readOnly, wholeBookLoaded: activeChapterIndex === -1, chapterLabel: chapters[activeChapterIndex]?.title || 'Capítulo',
        onOpenPanel: (tab) => live.current.onOpenPanel?.('box', tab),
    });
    const isDiffHighlightingRef = useRef(false);
    // Canal de conteúdo (editor/contentChannel.ts): o ÚNICO caminho de entrada (load) e saída
    // (report → setHtmlContent) do HTML. O <Editor> é não controlado — sem value/onEditorChange,
    // logo sem depender do estado interno do tinymce-react. Criado no init_instance_callback.
    const channelRef = useRef<ContentChannel | null>(null);
    // Troca de capítulo / carregamento: o reducer mudou o conteúdo → carregar com o undo a zero
    // (desfazer não pode trazer outro capítulo). Eco de um report (estado → prop) não recarrega.
    useEffect(() => { channelRef.current?.load(htmlContent, { undo: 'reset' }); }, [htmlContent]);
    useEffect(() => { editorRef.current?.nodeChanged(); }, [textPanelOpen]); // a barra da seleção relê live.textPanelOpen
    // Âmbito da IA (editor/aiScope.ts): abre/fecha com a conversa e fica a saber dos cliques fora do editor.
    const aiScopeRef = useRef<AiScope | null>(null);
    useEffect(() => {
        aiScopeRef.current?.setOpen(!!aiOpen);
        if (!aiOpen) return;
        const onDown = (e: MouseEvent) => {
            if (e.target) aiScopeRef.current?.click(clickKind(e.target as Element, editorRef.current?.getContainer()));
        };
        document.addEventListener('mousedown', onDown);
        return () => document.removeEventListener('mousedown', onDown);
    }, [aiOpen]);
    const togglesOn = (Object.keys(TOGGLE_BUTTONS) as ToggleName[]).map((name) => !!toggles[name]?.on).join();
    useEffect(() => { editorRef.current?.dispatch('togglechange'); }, [togglesOn]); // os botões de alternar releem live.toggles
    const isFocusMode = !!toggles.focusmode?.on;
    useEffect(() => {
        const el = editorRef.current?.getContainer()?.querySelector('[data-ps-ebook-label]') as HTMLElement | null;
        if (el) { el.textContent = ebookLabel; el.title = ebookLabel; }
    }, [ebookLabel]);
    const { getCurrentCss } = useStyles();
    const currentCss = getCurrentCss();
    // Diálogo próprio de inserir imagem: guarda onde estava o cursor (o foco vai para o diálogo) e insere lá.
    const [imageInsertOpen, setImageInsertOpen] = useState(false);
    const insertRngRef = useRef<Range | null>(null);
    const [replacing, setReplacing] = useState<CurrentImage | null>(null); // imagem selecionada ao abrir o diálogo
    const closeImageInsert = useCallback(() => setImageInsertOpen(false), []);
    const insertImage = async (choice: ImageChoice) => {
        const editor = editorRef.current;
        if (!editor || !isbn) return;
        let html = '';
        if (choice.kind === 'url') html = editor.dom.createHTML('img', { src: choice.src, alt: choice.alt, style: 'max-width: 100%; height: auto;' });
        else if (choice.kind !== 'keep') {
            let id = choice.kind === 'gallery' ? choice.id : '';
            if (choice.kind === 'file') {
                const { filename, imageId } = sanitizeImageFilename(choice.file.name);
                const formData = new FormData();
                formData.append('images', choice.file, filename);
                await ebooksApi.uploadImages(isbn, formData);
                live.current.onImageUploaded?.();
                id = imageId;
            }
            html = imageTag(isbn, id, choice.alt ? editor.dom.encode(choice.alt) : undefined);
        }
        editor.focus();
        if (insertRngRef.current) editor.selection.setRng(insertRngRef.current);
        const next = html ? editor.dom.createFragment(html).firstChild as Element : null;
        const old = editor.selection.getNode();
        const { size } = choice;
        if (old.nodeName !== 'IMG') {
            if (!next) return;
            if (size) editor.dom.setAttribs(next, { width: size.width || null, height: size.height || null });
            editor.insertContent(editor.dom.getOuterHTML(next));
            return;
        }
        // Mesma imagem ou outra: classes e estilo ficam. Sem mexer nas dimensões, a largura fica e a altura antiga (que deformava) sai.
        editBlocks(editor, () => {
            if (next) {
                const url = next.getAttribute('src')!;
                editor.dom.setAttribs(old, { src: url, 'data-mce-src': url, 'data-image-id': next.getAttribute('data-image-id') }); // null tira o atributo
                if (!size) editor.dom.setAttrib(old, 'height', null);
            }
            editor.dom.setAttrib(old, 'alt', choice.alt);
            if (size) {
                editor.dom.setStyles(old, { width: '', height: '' });
                editor.dom.setAttribs(old, { width: size.width || null, height: size.height || null });
            }
        });
    };
    const imageCrop = useImageCrop(isbn ?? '', (imageId) => refreshImageInEditor(editorRef.current, imageId));


    // Modo leitura (2º utilizador no mesmo projeto) — alterna o editor em runtime
    useEffect(() => {
        editorRef.current?.mode?.set(readOnly ? 'readonly' : 'design');
    }, [readOnly]);

    // Modo Foco esconde a barra do cabeçalho (64px) acima do editor — o topo do
    // contentor desloca-se, recalcula a altura disponível.
    useEffect(() => {
        requestAnimationFrame(() => syncEditorHeightRef.current());
    }, [isFocusMode]);

    // Injeta o CSS do livro no <head> do iframe. Chamada tanto pela useEffect abaixo (updates
    // ao vivo enquanto o editor já está montado — currentCss muda ao editar no Editor CSS)
    // como pelo onInit (garante o CSS logo no arranque de CADA montagem nova do editor; se só
    // dependesse da useEffect, sair/voltar a entrar num projeto com o MESMO currentCss de antes
    // não disparava re-render — o iframe novo ficava sem nenhum estilo).
    const applyCustomStyles = useCallback((editor: TinyMCEEditor) => {
        const editorDoc = editor.getDoc();
        if (!editorDoc) return;
        let styleElement = editorDoc.getElementById('custom-editor-styles') as HTMLStyleElement;
        if (!styleElement) {
            styleElement = editorDoc.createElement('style');
            styleElement.id = 'custom-editor-styles';
            editorDoc.head.appendChild(styleElement);
        }
        styleElement.textContent = currentCss + editorFontCss(editorFont, editorFontSize);
        syncCustomStyleFormats(editor, paragraphStyles.list(currentCss), charStyles.list(currentCss));
    }, [currentCss, editorFont, editorFontSize]);

    useEffect(() => {
        const editor = editorRef.current;
        if (!editor) return;
        applyCustomStyles(editor);
    }, [applyCustomStyles]);

    const afterChapterChangeRef = useRef<(() => void) | null>(null);
    useEffect(() => {
        const editor = editorRef.current;
        if (!editor) return;
        setTimeout(() => {
            const editorWin = editor.getWin();
            const body = editor.getBody();
            if (editorWin) editorWin.scrollTo(0, 0);
            editor.selection.setCursorLocation(body.firstChild, 0);
            const after = afterChapterChangeRef.current;
            afterChapterChangeRef.current = null;
            after?.(); // depois do reset de scroll — senão este desfazia o salto
            // Capítulo com um só nº de página pode não ter scroll que leve o PDF até lá: avisa já.
            const markers = body.querySelectorAll('span.pagebreak[data-page]');
            if (markers.length === 1) live.current.onVisiblePageChange?.(Number(markers[0].getAttribute('data-page')));
        }, 100);
    }, [activeChapterIndex, live]);

    // As marcas de gramática no texto: o módulo lembra-se do que desenhou (ver grammarHighlights.ts).
    const [grammar] = useState(() => createGrammarHighlights(
        () => editorRef.current?.getBody() ?? null,
        (change) => { if (editorRef.current) editBlocks(editorRef.current, change); },
    ));
    useImperativeHandle(ref, () => ({
        // × do âmbito: deseleciona no próprio editor, para o mesmo bloco poder voltar a ser escolhido.
        clearAiSelection: () => { aiScopeRef.current?.clear(); },

        grammar,

        highlightDiffContent: (items) => {
            const editor = editorRef.current;
            if (!editor) return;
            const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const body = editor.getBody();
            // Edição ainda por reportar: reportá-la antes — com a flag ligada os reports param.
            channelRef.current?.flush();
            isDiffHighlightingRef.current = true;

            try {
                // Save cursor block index before DOM changes
                const rng = editor.selection.getRng();
                const anchorEl = (rng.startContainer.nodeType === 3
                    ? rng.startContainer.parentElement
                    : rng.startContainer as HTMLElement);
                const cursorBlock = anchorEl?.closest?.('p,h1,h2,h3') as HTMLElement | null;
                const allBlocksBefore = getNonEmptyBlocks(body);
                const cursorIdx = cursorBlock ? allBlocksBefore.indexOf(cursorBlock) : -1;

                // Unwrap any existing diff spans
                body.querySelectorAll('span.diff-char-add, span.diff-char-del').forEach((span: Element) => {
                    span.replaceWith(document.createTextNode(span.textContent ?? ''));
                });
                body.querySelectorAll('.diff-highlight, .diff-modify').forEach((el: Element) =>
                    el.classList.remove('diff-highlight', 'diff-modify'));

                const blocks = getNonEmptyBlocks(body);
                let cursorBlockHasAdds = false;
                let cursorBlockInnerHTMLReplaced = false;

                for (const item of items) {
                    if (item.editorIndex == null) continue;
                    const block = blocks[item.editorIndex] as HTMLElement | undefined;
                    if (!block) continue;

                    if (item.type === 'insert') {
                        block.classList.add('diff-highlight');
                    } else if (item.type === 'modify' && item.charDiff) {
                        // Guard: any element children means inline markup — use class-only fallback
                        if (block.children.length > 0) {
                            block.classList.add('diff-highlight');
                        } else {
                            // 'delete' parts are reference-only — never inject into editor DOM
                            block.innerHTML = item.charDiff.map(p => {
                                const t = escHtml(p.text);
                                if (p.type === 'insert') return `<span class="diff-char-add">${t}</span>`;
                                if (p.type === 'delete') return '';
                                return t;
                            }).join('');
                            block.classList.add('diff-modify');

                            if (item.editorIndex === cursorIdx) {
                                cursorBlockInnerHTMLReplaced = true;
                                cursorBlockHasAdds = item.charDiff.some(p => p.type === 'insert');
                            }
                        }
                    }
                }

                // Restore cursor: manual placement when innerHTML was replaced (bookmark would be stale)
                if (cursorBlockInnerHTMLReplaced && cursorIdx >= 0) {
                    const target = blocks[cursorIdx] as HTMLElement | undefined;
                    if (target) {
                        try {
                            const doc = editor.getDoc();
                            const range = doc.createRange();
                            if (cursorBlockHasAdds) {
                                // After last added span
                                const addSpans = target.querySelectorAll('span.diff-char-add');
                                const last = addSpans[addSpans.length - 1];
                                if (last) {
                                    range.setStartAfter(last);
                                } else {
                                    range.selectNodeContents(target);
                                    range.collapse(false);
                                }
                            } else {
                                // At first child (chars were removed)
                                range.setStart(target, 0);
                            }
                            range.collapse(true);
                            editor.selection.setRng(range);
                        } catch { /* ignore */ }
                    }
                }
            } finally {
                isDiffHighlightingRef.current = false;
            }
        },

        clearDiffHighlights: () => {
            const editor = editorRef.current;
            if (!editor) return;
            const body = editor.getBody();
            isDiffHighlightingRef.current = true;

            // Save cursor as (blockIdx, charOffset) — survives DOM restructuring
            let savedBlockIdx = -1, savedCharOffset = 0;
            try {
                const rng = editor.selection.getRng();
                const anchor = rng.startContainer.nodeType === 3
                    ? (rng.startContainer as Text).parentElement
                    : rng.startContainer as HTMLElement;
                const blk = anchor?.closest?.('p,h1,h2,h3') as HTMLElement | null;
                if (blk) {
                    savedBlockIdx = getContentBlocks(body).indexOf(blk);
                    const tw = document.createTreeWalker(blk, NodeFilter.SHOW_TEXT);
                    let n: Node | null; let acc = 0;
                    while ((n = tw.nextNode())) {
                        if (n === rng.startContainer) { savedCharOffset = acc + rng.startOffset; break; }
                        acc += (n.textContent ?? '').length;
                    }
                }
            } catch { /* no cursor */ }

            // Unwrap diff spans — text preserved, wrappers removed
            body.querySelectorAll('span.diff-char-add, span.diff-char-del').forEach((span: Element) =>
                span.replaceWith(document.createTextNode(span.textContent ?? '')));
            body.querySelectorAll('.diff-highlight, .diff-modify').forEach((el: Element) =>
                el.classList.remove('diff-highlight', 'diff-modify'));
            body.normalize();

            // Restore cursor by char offset
            if (savedBlockIdx >= 0) {
                try {
                    const blk = getContentBlocks(body)[savedBlockIdx];
                    if (blk) {
                        const doc = editor.getDoc();
                        const rng = doc.createRange();
                        const tw = document.createTreeWalker(blk, NodeFilter.SHOW_TEXT);
                        let n: Node | null; let rem = savedCharOffset;
                        while ((n = tw.nextNode())) {
                            const len = (n.textContent ?? '').length;
                            if (rem <= len) { rng.setStart(n, rem); rng.collapse(true); editor.selection.setRng(rng); break; }
                            rem -= len;
                        }
                    }
                } catch { /* ignore */ }
            }

            isDiffHighlightingRef.current = false;
        },

        planIndexCleanup: (wholeChapter) => {
            const editor = editorRef.current;
            if (!editor) return null;
            // Sem seleção → limpa o capítulo inteiro (body do editor).
            const selected = editor.selection.getContent({ format: 'html' });
            const useSelection = !!selected.trim();
            if (!useSelection && !wholeChapter) return 'no-scope';
            const html = useSelection ? selected : editor.getContent();
            if (!html.trim()) return null;

            const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const toParas = (text: string, cls: string) => {
                const attr = cls ? ` class="${esc(cls)}"` : '';
                return cleanIndexText(text).map(e => `<p${attr}>${esc(e)}</p>`);
            };

            const doc = new DOMParser().parseFromString(html, 'text/html');
            // Remove só os números de página dos text nodes, PRESERVANDO a formatação
            // (<em>/<strong>/versaletes/notas). Apara separadores finais no último text node.
            const stripPageNumbers = (el: Element) => {
                const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
                const texts: Text[] = [];
                for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n as Text);
                for (const t of texts) t.textContent = (t.textContent || '').replace(INDEX_PAGE_LIST, '');
                for (let i = texts.length - 1; i >= 0; i--) {
                    const s = texts[i].textContent || '';
                    if (s.trim()) { texts[i].textContent = s.replace(/[\s,;.]+$/, ''); break; }
                    texts[i].textContent = '';
                }
            };

            const blocks = Array.from(doc.body.children);
            const out: string[] = [];
            if (blocks.length === 0) {
                // Sem blocos (texto solto): limpa tudo
                out.push(...toParas(doc.body.textContent ?? '', ''));
            } else {
                // Preserva títulos <h1>-<h6> (o índice é normalmente um capítulo);
                // limpa só os parágrafos entre eles, mantendo classe E formatação inline.
                for (const block of blocks) {
                    // Preservar títulos e marcadores de capítulo (fronteira do capítulo) intactos.
                    if (/^H[1-6]$/.test(block.tagName) || isBreakClass(block.className)) { out.push(block.outerHTML); continue; }
                    const text = block.textContent ?? '';
                    if (!text.trim()) continue;
                    if (isPageContinuation(text)) continue; // linha só de páginas → descartar
                    stripPageNumbers(block);
                    if ((block.textContent ?? '').trim()) out.push(block.outerHTML);
                }
            }
            if (out.length === 0) return null;
            // parágrafos que desaparecem ou mudam (comparados com o original, pela ordem)
            const before = Array.from(new DOMParser().parseFromString(html, 'text/html').body.children, (b) => b.outerHTML);
            const kept = new Set(out);
            const changed = before.length ? before.filter((b) => !kept.has(b)).length : out.length;
            if (changed === 0) return null;
            return {
                changed,
                apply: () => editBlocks(editor, () => {
                    if (useSelection) editor.selection.setContent(out.join(''));
                    else editor.setContent(out.join(''));
                }),
            };
        },

        editBlock: (edit) => {
            if (editorRef.current) applyBlockEdit(tinymceEditorLike(editorRef.current), edit);
        },

        startFormatPainter: (onClick, onEscape) => {
            const editor = editorRef.current;
            if (!editor) return () => {};
            const body = editor.getBody();
            const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onEscape(); };
            body.classList.add(BODY_CLASS.formatPainter);
            editor.on('click', onClick);
            editor.on('keydown', esc);
            return () => { body.classList.remove(BODY_CLASS.formatPainter); editor.off('click', onClick); editor.off('keydown', esc); };
        },

        applyConversions: (options: ImportOptions) => {
            const editor = editorRef.current;
            if (!editor) return;
            const html = editor.getContent();
            if (!html.trim()) return;
            let result = applyImportOptions(html, options);
            if (options.convertListsToDialogue) result = convertListsToDialogue(result);
            if (result === html) return;
            editBlocks(editor, () => editor.setContent(result));
        },

        scrollToContent: (searchText: string, paragraphIndex?: number) => {
            const editor = editorRef.current;
            if (!editor) return;
            const body = editor.getBody();
            if (!body) return;

            editor.focus();

            const blocks = getContentBlocks(body);
            const targetBlock = (paragraphIndex !== undefined && blocks[paragraphIndex])
                ? blocks[paragraphIndex]
                : body;

            const cleanSearch = searchText
                .replace(/^\.{3}/, '').replace(/\.{3}$/, '')
                .replace(/&[a-zA-Z]+;/g, ' ')
                .trim();

            if (!cleanSearch) {
                if (paragraphIndex !== undefined && blocks[paragraphIndex]) {
                    blocks[paragraphIndex].scrollIntoView({ behavior: 'instant', block: 'center' });
                }
                return;
            }

            const walker = document.createTreeWalker(targetBlock, NodeFilter.SHOW_TEXT, null);
            let node;
            let found = false;
            const searchSnippet = cleanSearch.substring(0, Math.min(30, cleanSearch.length));

            while ((node = walker.nextNode())) {
                const nodeText = node.textContent || '';
                if (nodeText.includes(searchSnippet)) {
                    const parent = (node as Text).parentElement;
                    if (parent) {
                        parent.scrollIntoView({ behavior: 'instant', block: 'center' });
                        pulseHighlight(parent);
                        editor.selection.select(parent);
                        found = true;
                        break;
                    }
                }
            }

            if (!found && paragraphIndex !== undefined && blocks[paragraphIndex]) {
                blocks[paragraphIndex].scrollIntoView({ behavior: 'instant', block: 'center' });
                pulseHighlight(blocks[paragraphIndex]);
            }
        },

        scrollToHtml: (html: string) => {
            const editor = editorRef.current;
            const body = editor?.getBody();
            if (!editor || !body) return false;
            const want = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body.firstElementChild;
            if (!want) return false;
            const text = (want.textContent ?? '').replace(/\s+/g, ' ').trim();
            const attrs = ['id', 'src', 'href', 'alt'].filter((a) => want.getAttribute(a));
            const same = (el: Element) => attrs.every((a) => el.getAttribute(a) === want.getAttribute(a))
                && (!text || (el.textContent ?? '').replace(/\s+/g, ' ').trim() === text);
            const target = Array.from<Element>(body.querySelectorAll(want.tagName.toLowerCase())).find(same);
            if (!target) return false;
            editor.focus();
            target.scrollIntoView({ behavior: 'instant', block: 'center' });
            pulseHighlight(target);
            return true;
        },

        cursorParagraph: () => {
            const editor = editorRef.current;
            const body = editor?.getBody();
            if (!editor || !body) return null;
            const node = editor.selection.getStart();
            const i = getNonEmptyBlocks(body).findIndex((b) => b.contains(node));
            return i < 0 ? null : i;
        },

        scrollToParagraph: (index: number, placeCursor = false) => {
            const editor = editorRef.current;
            const body = editor?.getBody();
            if (!editor || !body) return;
            const block = getNonEmptyBlocks(body)[index];
            if (!block) return;
            editor.focus();
            if (placeCursor) editor.selection.setCursorLocation(block, 0);
            block.scrollIntoView({ behavior: 'instant', block: 'center' });
            pulseHighlight(block);
        },

        scrollToBlock: (index: number) => {
            const editor = editorRef.current;
            const block = editor?.getBody()?.children[index];
            if (!editor || !block) return;
            // sem focar o editor: com a conversa aberta, o cursor que lá estivesse passava a ser o âmbito da IA
            block.scrollIntoView({ behavior: 'instant', block: 'center' });
            pulseHighlight(block as HTMLElement);
        },

        afterChapterChange: (fn: () => void) => { afterChapterChangeRef.current = fn; },

        scrollToImage: (imageId: string) => {
            const editor = editorRef.current;
            if (!editor) return false;
            // Só procura no capítulo aberto — localizar noutro capítulo (mapear
            // data-image-id → índice via fullHtmlContent + mudar capítulo) é tratado
            // pelo chamador (WorkPage.handleGoToImage), mesmo padrão do scrollToPage.
            const img = editor.getBody()?.querySelector(`img[data-image-id="${imageId}"]`) as HTMLElement | null;
            if (!img) return false;
            editor.focus();
            img.scrollIntoView({ behavior: 'instant', block: 'center' });
            pulseHighlight(img);
            editor.selection.select(img);
            return true;
        },

        scrollToPage: (folio: number) => {
            const editor = editorRef.current;
            if (!editor) return false;
            // só procura no capítulo aberto — o chamador (WorkPage) trata de mudar de
            // capítulo primeiro quando o marcador não está no capítulo ativo.
            const marker = editor.getBody()?.querySelector(`span.pagebreak[data-page="${folio}"]`) as HTMLElement | null;
            if (!marker) return false;
            // 'start' (não 'center'): detectVisiblePage (scroll editor→PDF) considera "página
            // atual" o último marcador com top<=0 — se o salto PDF→editor pousasse a meio do ecrã
            // (center), o próximo scroll no editor resolvia para uma página diferente da que se
            // acabou de abrir, criando conflito entre os dois sentidos de sincronização.
            marker.scrollIntoView({ behavior: 'instant', block: 'start' });
            pulseHighlight(marker);
            return true;
        },

        scrollToComment: (anchorId: string) => {
            const editor = editorRef.current;
            if (!editor) return false;
            const span = editor.getBody()?.querySelector(`span.comment-anchor[data-comment-id="${anchorId}"]`) as HTMLElement | null;
            if (!span) return false;
            editor.focus();
            span.scrollIntoView({ behavior: 'auto', block: 'center' });
            pulseHighlight(span);
            return true;
        },

        // Só desembrulha (mantém o texto) — chamado quando a thread-raiz é apagada. Só afeta
        // o capítulo ATIVO (span de outro capítulo, ainda não montado, sai no próximo load
        // desse capítulo se algum dia se limpar; caso raro, sem impacto visual imediato).
        // Devolve found: o chamador grava logo a seguir (senão a remoção só existe em
        // memória — refrescar a página sem "Guardar" à mão repunha o span, comentário já
        // apagado da BD ou não).
        removeCommentAnchor: (anchorId: string) => {
            const editor = editorRef.current;
            if (!editor) return false;
            const body = editor.getBody();
            const span = body?.querySelector(`span.comment-anchor[data-comment-id="${anchorId}"]`);
            if (!span?.parentNode) return false;
            unwrapNode(span);
            body.normalize();
            editor.dispatch('Change');
            return true;
        },

        // Classe puramente visual (dimmed) — não altera o HTML persistido, por isso não
        // dispara 'Change'. Reaplicada pelo chamador sempre que os threads/capítulo mudam,
        // já que trocar de capítulo remonta o DOM do editor e perde a classe.
        setCommentResolved: (anchorId: string, resolved: boolean) => {
            const editor = editorRef.current;
            if (!editor) return;
            const span = editor.getBody()?.querySelector(`span.comment-anchor[data-comment-id="${anchorId}"]`);
            span?.classList.toggle('comment-anchor-resolved', resolved);
        },

        insertContent: (content: string) => {
            const editor = editorRef.current;
            if (!editor) return;
            editor.insertContent(content);
        },

        setContent: (content: string) => {
            channelRef.current?.load(content, { undo: 'reset' });
        },

        flushContent: () => channelRef.current?.flush(),
        getCurrentFolio: () => {
            const editor = editorRef.current;
            if (!editor) return null;
            const markers = Array.from(editor.getBody().querySelectorAll('span.pagebreak[data-page]'), (el: Element) => ({
                page: Number(el.getAttribute('data-page')), top: el.getBoundingClientRect().top,
            })).filter(m => Number.isFinite(m.page));
            const rng = editor.selection.getRng() as Range;
            const rect = rng.getClientRects()[0] ?? (editor.selection.getNode() as Element)?.getBoundingClientRect();
            const inView = !!rect && rect.top >= 0 && rect.top <= editor.getWin().innerHeight;
            return pickFolio(markers, inView ? rect.top + 1 : 0);
        },

        // Transformação do livro inteiro (useEbookWork.commitHtml), chamada ANTES do dispatch: carrega
        // no editor o capítulo aberto mantendo o undo (reversível) e devolve o fullHtml com esse
        // segmento RESERIALIZADO pelo TinyMCE — é esse que vai para o reducer; quando a prop volta
        // igual, o canal reconhece-o e não recarrega (o que limparia o undo).
        syncExternalContent: (newFullHtml: string, chapterIndex: number): string => {
            const channel = channelRef.current;
            if (!channel) return newFullHtml;
            if (chapterIndex === -1) return channel.load(newFullHtml, { undo: 'keep' });
            const segments = splitChapterSegments(newFullHtml);
            let nonEmptyIdx = -1;
            const targetSegIdx = segments.findIndex(s => s.trim().length > 0 && ++nonEmptyIdx === chapterIndex);
            if (targetSegIdx === -1) return newFullHtml; // índice fora de alcance — nada a sincronizar
            segments[targetSegIdx] = channel.load(segments[targetSegIdx], { undo: 'keep' });
            return segments.join('');
        },

        triggerGrammarCheck: () => {
            const editor = editorRef.current;
            if (!editor) return;
            runGrammarCheck(
                editor.getBody(),
                live.current.grammarCache,
                live.current.onGrammarCheck,
                (on) => editor.setProgressState(on),
                live.current.activeChapterIndex === -1,
            );
        },

        removeImagesById: (imageIds: string[]): string => {
            const editor = editorRef.current;
            if (!editor) return '';
            const ids = new Set(imageIds);
            editor.getBody().querySelectorAll('img').forEach((img: HTMLImageElement) => {
                if (imageIdsOf(img).some(id => ids.has(id))) img.remove();
            });
            editor.dispatch('change');
            return editor.getContent();
        },

        refreshImage: (imageId: string) => refreshImageInEditor(editorRef.current, imageId),
    }));

    return (
        <div
            className={`bg-surface rounded-2xl border border-border overflow-hidden animate-in fade-in duration-500 ${isDragOver ? 'ring-2 ring-primary ring-offset-2 bg-blue-50/50' : ''}`}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onDrop={onDrop}
        >
            <div className="relative">
                <Editor
                    licenseKey="gpl"
                    onInit={(_evt, editor) => {
                        editorRef.current = editor;
                        if (live.current.readOnly) editor.mode.set('readonly');
                        applyCustomStyles(editor);
                        // toolbar_sticky não recalcula a largura quando o CONTENTOR muda de
                        // tamanho por razão que não é resize da janela (ex. painel Estrutura a
                        // abrir/fechar) — fica preso à largura antiga. ResizeObserver + resize
                        // sintético (o sinal que o TinyMCE já escuta) força a reavaliação.
                        const container = editor.getContainer();
                        if (container) {
                            const HEIGHT_KEY = 'wp-editor-height-v2'; // v2: o valor antigo guardava a altura AUTOMÁTICA de janelas pequenas e prendia o editor nela
                            let lastAutoHeight = 0;

                            // Altura fixa (700) deixava vazio por baixo em ecrãs grandes — por omissão
                            // passa a ocupar até ao mesmo respiro de fundo das sidebars (bottom-8 =
                            // 32px). Se o utilizador já arrastou o canto (resize:true) para um
                            // tamanho próprio, esse tamanho gravado vence e o preenchimento pára.
                            const syncHeight = () => {
                                if (localStorage.getItem(HEIGHT_KEY)) return;
                                const top = container.getBoundingClientRect().top;
                                lastAutoHeight = Math.max(window.innerHeight - top - 32, 400);
                                container.style.height = `${lastAutoHeight}px`;
                            };
                            syncEditorHeightRef.current = syncHeight;

                            const saved = Number(localStorage.getItem(HEIGHT_KEY));
                            if (saved > 0) container.style.height = `${saved}px`;
                            else syncHeight();

                            // Um resize por frame no máximo: o editor re-layouta o documento inteiro a cada um.
                            let roFrame = 0;
                            const ro = new ResizeObserver(() => {
                                if (roFrame) return;
                                roFrame = requestAnimationFrame(() => {
                                    roFrame = 0;
                                    window.dispatchEvent(new Event('resize'));
                                });
                                // Só grava enquanto o utilizador arrasta o canto (resize:true). Antes bastava a altura diferir da
                                // automática, e qualquer mudança de janela/scroll gravava-a como "manual" e o editor deixava de acompanhar o ecrã.
                                if (draggingResize) localStorage.setItem(HEIGHT_KEY, String(Math.round(container.getBoundingClientRect().height)));
                            });
                            let draggingResize = false;
                            const startDrag = (e: MouseEvent) => { if ((e.target as HTMLElement).closest('.tox-statusbar__resize-handle')) draggingResize = true; };
                            const endDrag = () => { draggingResize = false; };
                            container.addEventListener('mousedown', startDrag);
                            window.addEventListener('mouseup', endDrag);
                            editor.on('remove', () => window.removeEventListener('mouseup', endDrag));
                            ro.observe(container);
                            editor.on('remove', () => ro.disconnect());

                            window.addEventListener('resize', syncHeight);
                            editor.on('remove', () => window.removeEventListener('resize', syncHeight));
                        }

                        // Página visível: marcador de page-list (span.pagebreak, ver page-list.ts)
                        // mais recente já ultrapassado pelo topo do viewport — debounce no scroll.
                        let pageScrollTimer: ReturnType<typeof setTimeout> | undefined;
                        const detectVisiblePage = () => {
                            let current: number | null = null;
                            editor.getBody().querySelectorAll('span.pagebreak[data-page]').forEach((el) => {
                                if ((el as HTMLElement).getBoundingClientRect().top <= 0) {
                                    current = Number((el as HTMLElement).getAttribute('data-page'));
                                }
                            });
                            if (current !== null) live.current.onVisiblePageChange?.(current);
                        };
                        const onEditorScroll = () => {
                            clearTimeout(pageScrollTimer);
                            pageScrollTimer = setTimeout(detectVisiblePage, 150);
                        };
                        editor.getWin().addEventListener('scroll', onEditorScroll, { passive: true });
                        editor.on('remove', () => {
                            clearTimeout(pageScrollTimer);
                            editor.getWin().removeEventListener('scroll', onEditorScroll);
                        });
                    }}
                    init={{
                        // Depois do init do tinymce-react (que acabou de pôr o initialValue vazio):
                        // ligar o canal e carregar o conteúdo ATUAL (pode ter mudado desde o mount).
                        init_instance_callback: (editor: TinyMCEEditor) => {
                            channelRef.current = attachContentChannel(editor, {
                                onReport: (html) => live.current.setHtmlContent(html),
                                shouldReport: () => !isDiffHighlightingRef.current,
                                normalize: () => normalizeEditorBody(editor.getBody()),
                                // Diagnóstico: localStorage.setItem('channel-verify', '1') compara cada report incremental com o completo.
                                verify: localStorage.getItem('channel-verify') === '1',
                            });
                            channelRef.current.load(live.current.htmlContent, { undo: 'reset' });
                        },
                        height: 700,
                        menubar: false,
                        language: 'pt-PT',
                        // Texto literal (á, ç…) e só o nbsp com nome — a forma que o livro limpo (cleanHeadings,
                        // innerHTML) e o servidor têm. Com o 'named' por omissão o editor emitia &aacute;, o mesmo
                        // texto tinha duas formas e o rascunho local nunca batia com o save (ficava a oferecer-se).
                        entity_encoding: 'named',
                        entities: '160,nbsp',
                        elementpath: false,
                        base_url: '/tinymce',
                        skin: false,
                        content_css: false,
                        // preservar o marcador de quebra de página e o de link do Índice (span vazio
                        // com classe/dados) — em TinyMCE isto SUBSTITUI, não estende, os atributos
                        // permitidos no span; sem data-target aqui, o marcador idx-link perde o alvo
                        extended_valid_elements: 'span[class|data-page|data-target|data-comment-id|data-label|id|style]',
                        // O marcador de página (span.pagebreak, vazio e posicionado à direita) não é editável: com o cursor lá dentro,
                        // o que se escrevia ou colava entrava no marcador e aparecia junto ao número. O TinyMCE põe contenteditable="false"
                        // ao carregar e tira-o ao serializar (o HTML gravado não muda).
                        noneditable_class: 'pagebreak',
                        plugins: EDITOR_PLUGINS,
                        // Bubble de formatação na seleção de texto (só selection; sem barras de inserção/imagem).
                        quickbars_insert_toolbar: false,
                        quickbars_image_toolbar: false,
                        // A barra por omissão do plugin de tabelas + ver/editar o HTML dela (edithtml, editor/setup.ts).
                        table_toolbar: 'edittable tabledelete | tableinsertrowbefore tableinsertrowafter tabledeleterow | tableinsertcolbefore tableinsertcolafter tabledeletecol | edithtml',
                        quickbars_selection_toolbar: false, // a barra da seleção é registada em editor/setup.ts
                        toolbar_mode: 'wrap',
                        toolbar: EDITOR_TOOLBAR,
                        toolbar_sticky: true,
                        toolbar_sticky_offset: 57, // altura da navbar da app (WorkToolbar), sem folga
                        // "imagecrop" à frente do default do TinyMCE (link linkchecker image editimage
                        // table spellchecker configurepermanentpen) — só acrescenta, não troca nada.
                        contextmenu: 'imagecrop boxedit blockedit link linkchecker psimage editimage edittable table spellchecker configurepermanentpen',
                        setup: createEditorSetup({
                            // O setup() corre uma vez: estes têm de se ler na hora. Passados diretos, Ctrl+S gravava o livro
                            // como estava ao abrir o editor (vazio).
                            onGrammarClick: (index) => live.current.onGrammarClick?.(index),
                            onSave: () => live.current.onSave?.(),
                            onExport: () => live.current.onExport?.(),
                            startHtmlEdit: overlays.startHtmlEdit,
                            aiScopeRef,
                            openStyleMenu: overlays.openStyleMenu,
                            openIndiceLinkPanel: indiceLinkPanel.open,
                            live,
                            wireOverlays: overlays.mount,
                            onCropImage: imageCrop.handleOpenCrop,
                            onAddComment: (anchorId) => live.current.onAddComment?.(anchorId),
                            openPanel: (panel, tab) => live.current.onOpenPanel?.(panel, tab),
                            openImageInsert: () => {
                                insertRngRef.current = editorRef.current?.selection.getRng().cloneRange() ?? null;
                                const node = editorRef.current?.selection.getNode();
                                const attr = (name: string) => node?.getAttribute(name) ?? '';
                                setReplacing(node?.nodeName === 'IMG' ? {
                                    alt: attr('alt'), width: attr('width'), height: attr('height'),
                                    shown: { width: String((node as HTMLImageElement).clientWidth || ''), height: String((node as HTMLImageElement).clientHeight || '') },
                                } : null);
                                setImageInsertOpen(true);
                            },
                        }),
                        automatic_uploads: true,
                        paste_data_images: true,
                        file_picker_types: 'image',
                        file_picker_callback: ((callback) => {
                            const input = document.createElement('input');
                            input.type = 'file';
                            input.accept = 'image/*';
                            input.onchange = () => {
                                const file = input.files?.[0];
                                if (!file) return;
                                const reader = new FileReader();
                                reader.onload = () => {
                                    const dataUrl = reader.result as string;
                                    const base64 = dataUrl.split(',')[1];
                                    const editor = editorRef.current;
                                    if (!editor) return;
                                    const blobCache = editor.editorUpload.blobCache;
                                    const blobId = `blobid${Date.now()}`;
                                    // 5º arg (filename) obrigatório: sem ele, o BlobInfo do TinyMCE
                                    // sintetiza "nome + '.' + ext" a partir do 4º (name), duplicando
                                    // a extensão ("reproduce.png" → "reproduce.png.png") — o imageId
                                    // que sai daí nunca bate com o ficheiro realmente guardado no
                                    // servidor, e a imagem fica com erro na Galeria.
                                    const blobInfo = blobCache.create(blobId, file, base64, file.name, file.name);
                                    blobCache.add(blobInfo);
                                    callback(blobInfo.blobUri(), { title: file.name });
                                };
                                reader.readAsDataURL(file);
                            };
                            input.click();
                        }) as FilePickerCallback,
                        images_upload_handler: async (blobInfo: BlobInfo) => {
                            const { filename, imageId } = sanitizeImageFilename(blobInfo.filename() || 'image.png');
                            const formData = new FormData();
                            formData.append('images', blobInfo.blob(), filename);
                            if (!isbn) throw new Error('ISBN não disponível');
                            await ebooksApi.uploadImages(isbn, formData);
                            live.current.onImageUploaded?.();
                            return imageSrc(isbn, imageId);
                        },
                        // Só os extras estáticos do editor aqui — o CSS do livro é sempre o injetado
                        // pela useEffect abaixo (currentCss), nunca este valor de arranque do TinyMCE:
                        // content_style só é lido UMA VEZ no mount (@tinymce/tinymce-react não o
                        // reaplica em re-renders), e nesse instante currentCss pode ainda ser o
                        // DEFAULT_CSS (o CSS guardado do livro carrega de forma assíncrona) — ficava
                        // congelado com esse valor antigo para sempre, sem refletir alterações
                        // salvas no Editor CSS (ex: .p-quote).
                        content_style: buildContentStyle(''),
                        style_formats: STYLE_FORMATS,
                        text_patterns: TEXT_PATTERNS,
                        browser_spellcheck: true,
                        branding: false,
                        statusbar: true,
                        promotion: false,
                        resize: true,
                    }}
                />
                {overlays.render}
                <div data-editor-ui className="contents">{indiceLinkPanel.element}</div>
            </div>
            {imageInsertOpen && isbn && <ImageInsertModal isbn={isbn} current={replacing} onInsert={insertImage} onClose={closeImageInsert} />}
            {imageCrop.cropImage && (
                <ImageCropModal
                    imageId={imageCrop.cropImage.id}
                    imageUrl={imageCrop.cropImage.url}
                    onSave={imageCrop.handleCropSave}
                    onCancel={imageCrop.handleCropCancel}
                />
            )}
        </div>
    );
});

export const WorkEditor = React.memo(WorkEditorComponent);

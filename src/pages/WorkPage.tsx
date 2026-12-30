import { useState, useCallback, useMemo, useRef, useEffect, lazy, Suspense } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ebooksApi, type Ebook } from '../api/ebooks-api';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MetadataModal } from './work/modals/MetadataModal';
import { useCoverEditor } from './home/useCoverEditor';
import { Loader2 } from 'lucide-react';
import { BusyOverlay } from '../components/BusyOverlay';
import { ImportOptionsModal } from './work/modals/ImportOptionsModal';
import { ConfirmModal, type Confirmation } from './work/modals/ConfirmModal';
import { ConversionsModal } from './work/modals/ConversionsModal';
import { ExportWarningModal } from './work/modals/ExportWarningModal';
import { exportBlockers } from './work/utils/export-blockers';
import { PagelistUpdateModal } from './work/modals/PagelistUpdateModal';
import type { PageAnchor } from '../services/page-list/pdf-text';
import { EpubMappingModal } from './EpubMappingModal';
import { detectFormat } from '../services/import/import-file';
import type { EpubClassInfo } from '../services/import/epub-legacy';
import type { ImportOptions } from '../utils/html-cleaner';
import type { DocxStyleMapping } from '../services/import/document-importer';
import { useEbookWork } from './work/useEbookWork';
import type { GrammarMatch } from './work/hooks/useEbookGrammar';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { WorkToolbar } from './work/components/WorkToolbar';
import { WorkEditor } from './work/components/WorkEditor';
import type { WorkEditorRef } from './work/components/WorkEditor';
import { ChapterSidebar } from './work/components/ChapterSidebar';
import { TocModal } from './work/components/TocModal';
import { IndiceLinksModal } from './work/components/IndiceLinksModal';
import { FocusModeBar } from './work/components/FocusModeBar';
import { GrammarSidebar } from './work/components/GrammarSidebar';
import { CommentSidebar } from './work/components/CommentSidebar';
import { BlockSidebar } from './work/components/BlockSidebar';
import { TextSidebar } from './work/components/TextSidebar';
import { ParagraphStylesSidebar } from './work/components/ParagraphStylesSidebar';
import { pageNumbers } from '../services/page-list/marker';
import { splitChapters } from '../utils/chapters';
import { StylesRail } from './work/components/StylesRail';
import { ToolsMenu, type ToolsMenuProps } from './work/components/ToolsMenu';
import { ExportButton, ValidationMenu } from './work/components/RailMenus';
import { useFormatPainter } from './work/hooks/useFormatPainter';
import { PanelResizeHandle } from './work/components/PanelResizeHandle';
import { AiSidebar, type PdfTarget } from './work/components/AiSidebar';
import { AiLauncher } from './work/components/AiLauncher';
import { useAiAssistant } from './work/ai/useAiAssistant';
import { useAiWorkspace } from './work/ai/useAiWorkspace';
import type { SelectedBlocks } from './work/ai/aiSelection';
import type { BlockInfo } from './work/editor/blockEditing';
import { useBookCss } from './work/hooks/useBookCss';
import { useStyleCatalogue } from './work/hooks/useStyleCatalogue';
import { useResumePosition, resumeTarget } from './work/hooks/useResumePosition';
import { ResumeModal } from './work/components/ResumeModal';
import { useComments } from './work/hooks/useComments';
import { useCommentEditorSync } from './work/hooks/useCommentEditorSync';
import { useAuth } from '../context/AuthContext';
import { useLive } from '../hooks/useLive';
import { ValidationSidebar } from './work/components/ValidationSidebar';
import type { IssueTarget } from './work/components/ValidationContent';
import { ImageGallerySidebar, type GalleryTab } from './work/components/ImageGallerySidebar';
import { APP_PLACES, type AppPlace } from '../../shared/app-places.js';
import { DiffSidebar } from './work/components/DiffSidebar';
import { PrintPdfSidebar } from './work/components/PrintPdfSidebar';
import { useDiffComparison } from './work/hooks/useDiffComparison';
import { useWorkPanels } from './work/hooks/useWorkPanels';
import { NARROW_PX, useWorkPageSidebars } from './work/hooks/useWorkPageSidebars';
import { useChapterNavigator } from './work/hooks/useChapterNavigator';
import { useGrammarAvailable } from './work/hooks/useGrammarAvailable';
import { useNotification } from '../context/NotificationContext';
import { printPdfs } from './work/printPdfs';
import { useStyles, DEFAULT_CSS } from '../context/StyleContext';
import { forEditor } from '../utils/book-css';
import { sanitizeImageFilename } from '../utils/format';
import { getStoredFont, storeFont, getStoredFontSize, storeFontSize } from './work/utils/editorFonts';
import ErrorBoundary from '../components/ErrorBoundary';
import { imageTag } from '../utils/book-image';
import { useDialog } from '../hooks/useDialog';

const HistoryModal = lazy(() => import('./work/modals/HistoryModal').then(m => ({ default: m.HistoryModal })));
const CompareModal = lazy(() => import('./work/modals/CompareModal').then(m => ({ default: m.CompareModal })));
const ShortcutsModal = lazy(() => import('./work/modals/ShortcutsModal').then(m => ({ default: m.ShortcutsModal })));
const CompressImagesModal = lazy(() => import('./work/modals/CompressImagesModal').then(m => ({ default: m.CompressImagesModal })));
const StatisticsModal = lazy(() => import('./work/modals/StatisticsModal').then(m => ({ default: m.StatisticsModal })));
const EpubPreviewModal = lazy(() => import('./work/components/EpubPreviewModal').then(m => ({ default: m.EpubPreviewModal })));
const StyleEditorModal = lazy(() => import('./work/components/StyleEditorModal').then(m => ({ default: m.StyleEditorModal })));
const MarginPreview = lazy(() => import('../components/MarginPreview').then(m => ({ default: m.MarginPreview })));
const FontModal = lazy(() => import('./work/components/FontModal').then(m => ({ default: m.FontModal })));

function ModalLoadingFallback() {
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <Loader2 className="animate-spin text-white" size={32} />
    </div>
  );
}

export function WorkPage() {
  const { isbn } = useParams<{ isbn: string }>();
  const navigate = useNavigate();
  const { showNotification } = useNotification();
  const { setCustomCss, getCurrentCss } = useStyles();
  const editorRef = useRef<WorkEditorRef>(null);
  const [selectedBlock, setSelectedBlock] = useState<SelectedBlocks | null>(null); // para o assistente de IA ("só estes blocos")
  const [blockInfo, setBlockInfo] = useState<BlockInfo>({ box: null, text: null, image: null, grid: null, table: null, selection: null });
  const { user, aiEnabled } = useAuth();
  const work = useEbookWork(isbn, editorRef, (count) => (isbn && user ? resumeTarget(user.id, isbn, count)?.chapter ?? -1 : -1));
  const comments = useComments(isbn);
  // "Ligar Índice Remissivo": liga as páginas e lê os recuos do PDF de impressão, se o livro o tiver (a lógica está em bookEdit.formatIndex).
  const handleFormatIndex = async () => {
    const entry = isbn ? await printPdfs.get(isbn).catch(() => null) : null;
    work.handleFormatIndex(entry ? await entry.pdf.pages().catch(() => null) : null);
  };
  // Todos os saltos no editor (diff, retomar, PDF, Galeria, comentários, validação, IA) passam por aqui — ver createNavigator.
  const navigator = useChapterNavigator(editorRef, work.fullHtmlContent, work.activeChapterIndex, work.setActiveChapterIndex);
  const resume = useResumePosition({
    isbn, userId: user?.id, editorRef, ready: !work.isLoadingChapter && work.fullHtmlContent.length > 0,
    chapterCount: work.chapters.length, activeChapterIndex: work.activeChapterIndex, navigator,
  });

  useEffect(() => {
    if (work.status === 'completed') {
      showNotification('info', 'Ebook concluído — apenas disponível para download.');
      navigate('/');
    }
  }, [work.status, navigate, showNotification]);

  useEffect(() => {
    if (!isbn) return;
    let cancelled = false;
    ebooksApi.getStyle(isbn)
      .then(res => { if (!cancelled) setCustomCss(forEditor(res.data as unknown as string)); })
      .catch(() => { if (!cancelled) setCustomCss(DEFAULT_CSS); });
    return () => { cancelled = true; };
  }, [isbn, setCustomCss]);

  // Altura real do cabeçalho (banner de presença + navbar, quando ambos visíveis) — os
  // painéis fixos à direita (PDF/Galeria/Validações/Diff/Gramática) usavam top-[89px] a fixo,
  // que assumia navbar sozinha; com o banner "Modo leitura"/"também está a ver" por cima
  // ficavam desalinhados do editor (banner empurra o <main> para baixo, mas não os
  // `position:fixed`). Medido no wrapper sticky (banner+navbar juntos, ver abaixo) — muda
  // quando o banner aparece/desaparece.
  const headerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      document.documentElement.style.setProperty('--wp-header-h', `${el.getBoundingClientRect().height}px`);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const [isDragOver, setIsDragOver] = useState(false);
  const [galleryRefreshKey, setGalleryRefreshKey] = useState(0);
  const refreshGallery = useCallback(() => setGalleryRefreshKey(k => k + 1), []);
  const [currentFile, setCurrentFile] = useState<File | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null);
  const [importOptions, setImportOptions] = useState<ImportOptions | null>(null);
  const [epubMapping, setEpubMapping] = useState<{ file: File; classes: EpubClassInfo[] } | null>(null);
  const [isFocusMode, setIsFocusMode] = useState(false);
  const [editorVisiblePage, setEditorVisiblePage] = useState<number | null>(null);
  const [aiOpen, setAiOpen] = useState(false); // janela de conversa flutuante: independente dos painéis laterais
  const [galleryTab, setGalleryTab] = useState<GalleryTab>('images');
  const [showShortcuts, setShowShortcuts] = useState(false);
  const openShortcuts = useCallback(() => setShowShortcuts(true), []);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [showStats, setShowStats] = useState(false);
  const [showCompressImages, setShowCompressImages] = useState(false);
  const [showStyleEditor, setShowStyleEditor] = useState(false);
  const [showFonts, setShowFonts] = useState(false);
  const [editorFont, setEditorFont] = useState<string>(getStoredFont);
  const [editorFontSize, setEditorFontSize] = useState<string>(getStoredFontSize);
  const [showConversions, setShowConversions] = useState(false);
  const [exportWarning, setExportWarning] = useState<{ notes: number; links: number } | null>(null);
  const [showPagelistUpdate, setShowPagelistUpdate] = useState(false);
  const [pdfVersion, setPdfVersion] = useState(0);
  const [showToc, setShowToc] = useState(false);
  const [showIndiceLinks, setShowIndiceLinks] = useState(false);
  const [showCompare, setShowCompare] = useState(false);
  const [grammarFilter, setGrammarFilter] = useState<'all' | 'spelling' | 'grammar'>('all');
  const [grammarChoiceOpen, setGrammarChoiceOpen] = useState(false);
  const [selectedGrammarIndex, setSelectedGrammarIndex] = useState<number | null>(null);
  const [freedDismissed, setFreedDismissed] = useState(false);
  useBodyScrollLock(grammarChoiceOpen || (work.presence.freed && !freedDismissed));
  const freedDialogRef = useDialog(() => setFreedDismissed(true));
  const grammarDialogRef = useDialog(() => setGrammarChoiceOpen(false));

  const sidebars = useWorkPageSidebars();

  const diff = useDiffComparison({
    htmlContent: work.htmlContent,
    activeChapterIndex: work.activeChapterIndex,
    editorRef,
    onOpen: () => {
      sidebars.closeAllPanels();
      sidebars.setIsSidebarOpen(false);
    },
  });

  // Com a conversa fechada não há âmbito (aiScope.ts): um pedido frequente é sempre sobre o livro todo.
  const assistant = (inRail = false) => aiEnabled && (
    <AiLauncher inRail={inRail} onOpen={() => setAiOpen(true)} onPrompt={(prompt) => { setAiOpen(true); void ai.send(prompt); }} />
  );

  const requestExport = () => {
    const found = exportBlockers(work.getLatestHtmlContent());
    if (found.notes || found.links) setExportWarning(found);
    else void work.handleExportEpub();
  };

  const panels = useWorkPanels({ sidebars, diff, versionDiff: work.versionDiff, fullHtml: work.fullHtmlContent });

  // Em janela estreita a Estrutura está por cima do editor: escolhido o capítulo, sai da frente.
  const { setActiveChapterIndex } = work;
  const { setIsSidebarOpen } = sidebars;
  const handleSelectChapter = useCallback((index: number) => {
    setActiveChapterIndex(index);
    if (window.innerWidth < NARROW_PX) setIsSidebarOpen(false);
  }, [setActiveChapterIndex, setIsSidebarOpen]);

  const handleToggleSidebar = useCallback(() => {
    sidebars.setIsSidebarOpen(v => !v);
  }, [sidebars]);

  // Focus mode
  const handleToggleFocusMode = useCallback(() => {
    setIsFocusMode(prev => {
      if (!prev) {
        panels.closeAll();
        sidebars.setIsSidebarOpen(false);
      }
      return !prev;
    });
  }, [sidebars, panels]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFocusMode) setIsFocusMode(false);
      // Esc fecha o painel lateral, salvo com um menu ou diálogo aberto (esse fecha-se primeiro).
      else if (e.key === 'Escape' && !e.defaultPrevented && panels.anyOpen && !document.querySelector('[role=dialog], [role=menu], nav [aria-expanded=true], .tox [aria-expanded=true]')) panels.closeAll();
      if (e.key === 'F' && e.shiftKey && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        handleToggleFocusMode();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isFocusMode, handleToggleFocusMode, panels]);

  // Auto-open validation sidebar when results arrive; close it when they clear
  // (e.g. another validator returns no errors) so the reserved space is released.
  const { closeAllPanels } = sidebars;
  const openPanel = panels.open;
  useEffect(() => {
    if (work.validationResults || work.footnoteValidation || work.linkValidation) {
      openPanel('validation');
    } else {
      closeAllPanels(); // fecha o painel de validação
    }
  }, [work.validationResults, work.footnoteValidation, work.linkValidation, openPanel, closeAllPanels]);

  // Com o painel do bloco aberto, selecionar texto passa ao painel do texto. O contrário não: o painel do texto (Estilos de
  // Caracteres, aberto pela barra de estilos) também serve sem seleção — gere a lista de estilos.
  // Aberto no separador Caixa (botão Caixa / barra da caixa) fica: a seleção serve para pôr o bloco numa caixa.
  const [blockTab, setBlockTab] = useState<{ tab: 'caixa'; n: number } | null>(null);
  const blockPanelOpen = sidebars.activePanel === 'box' && !blockTab?.tab;
  useEffect(() => {
    if (blockPanelOpen && blockInfo.selection) openPanel('text');
  }, [blockPanelOpen, blockInfo, openPanel]);

  // Marcas de gramática no texto: o módulo do editor só redesenha quando a lista ou o capítulo mudam (ver grammarHighlights.ts).
  useEffect(() => {
    const grammar = editorRef.current?.grammar;
    if (!grammar) return;
    if (sidebars.showGrammarSidebar) grammar.show(work.grammarIssues, grammarFilter, work.activeChapterIndex);
    else {
      grammar.hide();
      // Reset legítimo da seleção local ao fechar a sidebar de gramática (sincroniza com o toggle externo).
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedGrammarIndex(null);
    }
  }, [work.grammarIssues, grammarFilter, sidebars.showGrammarSidebar, work.activeChapterIndex]);

  // File handling
  // EPUB antigo (mesma plataforma legacy que a HomePage já trata) → modal de mapeamento de
  // classes primeiro; EPUB da própria app → segue direto para as Opções de Importação, como
  // os outros formatos. scanEpubClasses só faz algo em EPUBs de plataforma antiga.
  const processFile = useCallback((file: File) => {
    const format = detectFormat(file);
    if (!format) {
      showNotification('error', 'Formato não suportado. Usa PDF, DOCX, IDML/ZIP, EPUB ou HTML.');
      return;
    }
    if (format !== 'epub') { setPendingImportFile(file); return; }
    import('../services/import/epub-importer').then(({ scanEpubClasses }) => scanEpubClasses(file))
      .then(({ legacy, classes }) => {
        if (legacy && classes.length) setEpubMapping({ file, classes });
        else setPendingImportFile(file);
      })
      .catch(() => setPendingImportFile(file)); // scan falhou → best-effort direto
  }, [showNotification]);

  const handleImportConfirm = (options: ImportOptions, styleMapping?: DocxStyleMapping) => {
    const file = pendingImportFile;
    setPendingImportFile(null);
    if (!file) return;
    if (detectFormat(file) === 'pdf') {
      setImportOptions(options);
      setCurrentFile(file);
      setShowPreview(true);
    } else {
      work.handleImportDocument(file, options, styleMapping);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // sem isto, escolher o MESMO ficheiro outra vez não dispara onChange
    if (file) processFile(file);
  };

  const handleImageFileDrop = useCallback(async (file: File) => {
    if (!isbn) return;
    const { filename, imageId } = sanitizeImageFilename(file.name);
    const formData = new FormData();
    formData.append('images', file, filename);
    await ebooksApi.uploadImages(isbn, formData);
    editorRef.current?.insertContent(
      imageTag(isbn, imageId)
    );
    refreshGallery();
  }, [isbn, refreshGallery]);

  // Nº de página do livro inteiro e dos capítulos antes do aberto (janela "Marcador de página").
  const getBookPages = () => {
    const html = work.getLatestHtmlContent();
    const before = work.activeChapterIndex > 0 ? splitChapters(html).slice(0, work.activeChapterIndex).join('') : '';
    return { all: pageNumbers(html), previous: pageNumbers(before) };
  };

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files[0];
    if (!file) return;
    if (file.type.startsWith('image/')) { handleImageFileDrop(file); return; }
    processFile(file);
  }, [handleImageFileDrop, processFile]);

  const handleDragOver = useCallback((e: React.DragEvent) => { e.preventDefault(); setIsDragOver(true); }, []);
  const handleDragLeave = useCallback((e: React.DragEvent) => { e.preventDefault(); setIsDragOver(false); }, []);

  const handleGoToIssue = (context: string, paragraphIndex?: number) => {
    editorRef.current?.scrollToContent(context, paragraphIndex);
  };

  // Validação (ACE): o editor só tem um capítulo carregado → `sectionN.xhtml` do relatório é o capítulo N-1; primeiro o elemento
  // pelo HTML do relatório (cobre imagens e outros sem texto), depois o texto.
  const handleGoToValidationIssue = (context: string, target?: IssueTarget) => {
    const go = () => { if (!(target?.html && editorRef.current?.scrollToHtml(target.html))) handleGoToIssue(context); };
    const n = /section(\d+)\.xhtml/.exec(target?.file ?? '');
    const chapter = n ? Number(n[1]) - 1 : -1;
    if (chapter >= 0 && chapter < work.chapters.length) navigator.inChapter(chapter, go);
    else go();
  };

  // Clique numa página do painel de PDF → salta para o marcador de page-list correspondente; "localizar" na Galeria → idem para uma imagem.
  const handleGoToPdfPage = useCallback((folio: number) =>
    navigator.marker(`data-page="${folio}"`, () => !!editorRef.current?.scrollToPage(folio)), [navigator]);
  const handleGoToImage = useCallback((imageId: string) =>
    navigator.marker(`data-image-id="${imageId}"`, () => !!editorRef.current?.scrollToImage(imageId)), [navigator]);
  // Botões nas respostas do assistente ([[cap:N,bloco:M]]): salta para o capítulo (e bloco) no editor.
  const handleGoToAiLocation = (chapter: number, block?: number) => {
    if (chapter >= 0 && chapter < work.chapters.length) navigator.block(chapter, block ?? 0);
  };
  // Botões de página nas respostas do assistente ([[pdf:N]] / [[pag:N]]): abre o painel do PDF e salta para lá. `n` muda a cada clique (repetir a mesma página volta a saltar).
  // Modo livre: o PDF e o editor deixam de se acompanhar (o scroll de um não move o outro). Fica guardado no browser.
  const [freeMode, setFreeMode] = useState(() => { try { return localStorage.getItem('pdf-free-mode') === '1'; } catch { return false; } });
  const toggleFreeMode = () => setFreeMode((on) => { const next = !on; try { localStorage.setItem('pdf-free-mode', next ? '1' : '0'); } catch { /* sem localStorage: só vale nesta sessão */ } return next; });
  // Separador pedido ao abrir o painel do bloco (o lápis da caixa pede o da Caixa); `n` muda a cada pedido e remonta o painel nesse separador.
  const [pdfJump, setPdfJump] = useState<(PdfTarget & { n: number }) | null>(null);
  const handleGoToAiPdfPage = (page: PdfTarget) => {
    if (!sidebars.showPrintPdfSidebar) panels.open('printPdf');
    setPdfJump({ ...page, n: (pdfJump?.n ?? 0) + 1 });
  };
  const openGallery = (tab: GalleryTab) => { setGalleryTab(tab); panels.open('imageGallery'); };
  // "Gerar texto alternativo" no assistente: abre a galeria e pede a confirmação do envio das imagens (nada se gera nem grava sem ela).
  const [altAsk, setAltAsk] = useState(false);
  // A galeria fica por baixo da janela do assistente (z-50 contra z-40): fecha-se o assistente, a conversa mantém-se.
  const handleGenerateAltFromAi = () => { setAiOpen(false); openGallery('alt'); setAltAsk(true); };
  const openCompare = () => { setShowCompare(true); work.refetchHistory(); };
  // Botões com um caminho da app nas respostas do assistente (shared/app-places.js): abre o mesmo que o menu abriria.
  // Informação do livro e capa, editadas a partir do assistente (as mesmas janelas da Home).
  const queryClient = useQueryClient();
  const [showMetadata, setShowMetadata] = useState(false);
  const cover = useCoverEditor();
  const updateMetadata = useMutation({
    mutationFn: (data: Partial<Ebook>) => ebooksApi.updateMetadata(isbn ?? '', data),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['ebook', isbn] }); queryClient.invalidateQueries({ queryKey: ['ebooks'] }); setShowMetadata(false); showNotification('success', 'Metadados atualizados!'); },
    onError: () => showNotification('error', 'Erro ao atualizar metadados.'),
  });
  const handleGoToAiPlace = (place: AppPlace) => {
    if (work.readOnly && !APP_PLACES[place].inReadOnly) { showNotification('info', 'Modo leitura — outro utilizador está a editar.'); return; }
    const open: Record<AppPlace, () => void> = {
      metadata: () => setShowMetadata(true), // a janela da Home, aqui mesmo (sem sair do livro)
      pdfPanel: () => panels.open('printPdf'),
      preview: () => { void work.handlePreview(); },
      export: () => requestExport(),
      alt: () => openGallery('alt'),
      notes: work.handleValidate,
      links: work.handleValidateLinks,
      epub: work.handleValidateEpub,
      ace: work.handleValidateAccessibility,
      indice: () => setShowIndiceLinks(true),
      pagelist: () => setShowPagelistUpdate(true),
      compress: () => setShowCompressImages(true),
      toc: () => setShowToc(true),
      conversions: () => setShowConversions(true),
      stats: () => setShowStats(true),
      css: () => setShowStyleEditor(true),
      fonts: () => setShowFonts(true),
      comments: () => panels.open('comments'),
      compare: openCompare,
      history: work.fetchHistory,
      shortcuts: () => setShowShortcuts(true),
      grammar: () => { if (grammarAvailable) handleGrammarValidation(); else showNotification('info', 'A revisão gramatical não está disponível.'); },
    };
    open[place]();
  };
  const handleGoToVersionDiffItem = navigator.bookParagraph;
  // Seam entre o estado de comentários (useComments, servidor) e o editor (editorRef, DOM
  // do TinyMCE) — ver candidato A do architecture review desta sessão.
  const commentSync = useCommentEditorSync({
    editorRef,
    threads: comments.threads,
    resolveComment: comments.resolveComment,
    deleteComment: comments.deleteComment,
    addComment: comments.addComment,
    commentsOpen: sidebars.showCommentsSidebar,
    fullHtmlContent: work.fullHtmlContent,
    activeChapterIndex: work.activeChapterIndex,
    navigator,
    saveContentSilently: work.saveContentSilently,
    removeAnchorFromBook: work.handleRemoveCommentAnchor,
  });

  // Ferramenta "Numeração de Páginas": PDF trocado com o painel PDF de Impressão eventualmente
  // aberto — o painel só relê o ficheiro no mount; bump de pdfVersion força-o a remontar.
  const handlePagelistUpdated = useCallback((anchors: PageAnchor[]) => {
    work.handleGeneratePageList(anchors);
    setPdfVersion(v => v + 1);
  }, [work]);

  const handleGrammarCheck = (matches: GrammarMatch[], cache?: Record<string, GrammarMatch[]>, keep?: string[]) => {
    work.setGrammarIssues(matches);
    if (cache !== undefined) work.handleSaveGrammar(matches, cache, keep);
    if (!sidebars.showGrammarSidebar) panels.open('grammar');
  };

  const grammarAvailable = useGrammarAvailable();
  const handleGrammarValidation = useCallback(() => {
    if (work.grammarIssues.length > 0) {
      setGrammarChoiceOpen(true);
    } else {
      panels.open('grammar');
      editorRef.current?.triggerGrammarCheck();
    }
  }, [work.grammarIssues.length, panels]);

  // Callbacks estáveis de useEbookGrammar (via work) — deps estáveis para os useCallback.
  const { handleResolveIssue: resolveIssue, handleResolveMultiple: resolveMultiple } = work;

  const handleResolveIssue = useCallback((index: number) => {
    editorRef.current?.grammar.resolve([index]);
    resolveIssue(index);
  }, [resolveIssue]);

  const handleResolveMultiple = useCallback((indices: number[]) => {
    editorRef.current?.grammar.resolve(indices);
    resolveMultiple(indices);
  }, [resolveMultiple]);

  const handleApplySuggestion = (index: number, suggestion: string) => {
    if (editorRef.current) {
      if (!editorRef.current.grammar.apply(index, suggestion)) {
        showNotification('info', 'Sugestão não aplicada: esta palavra não está marcada no capítulo aberto. Volta a verificar o capítulo.');
        return;
      }
      work.handleResolveIssue(index);
      showNotification('success', 'Sugestão aplicada!', 2000);
    }
  };

  const formatTimestamp = (ts: string) => {
    try {
      const [datePart, timePart] = ts.split('T');
      if (!timePart) return ts;
      const timeClean = timePart.replace(/-/g, ':').replace(/:(\d{3}Z)$/, '.$1');
      return new Date(`${datePart}T${timeClean}`).toLocaleString('pt-PT');
    } catch { return ts; }
  };

  // CSS do livro editado a partir do editor (modo "Estilo" do painel, "Criar estilo…"): aplica já, grava com debounce.
  const { editRule: handleTextStyle, editCss, createStyle, saveStyle, deleteStyle } = useBookCss(isbn);
  const styles = useStyleCatalogue({ createStyle, saveStyle, deleteStyle }, { renameStyle: work.handleRenameStyle, removeStyle: work.handleRemoveStyle });
  const aiCss = { get: getCurrentCss, set: (next: string) => editCss(() => next) };
  const workspace = useAiWorkspace({ isbn, work, css: aiCss });
  const ai = useAiAssistant({ isbn, userId: user?.id, workspace, selected: selectedBlock });

  const anySidebarOpen = panels.anyOpen;
  const startFormatPainter = useCallback((onClick: () => void, onEscape: () => void) => editorRef.current?.startFormatPainter(onClick, onEscape) ?? (() => {}), []);
  const formatPainter = useFormatPainter(blockInfo.text, getCurrentCss(), (edit) => editorRef.current?.editBlock(edit), startFormatPainter);

  // O WorkEditor é memo: com funções novas a cada render redesenhava-se sempre que a página se redesenha (presença, avisos, painéis).
  const pageActions = useLive({
    onAddComment: (anchorId: string) => { commentSync.startDraft(anchorId); panels.open('comments'); },
    onOpenPanel: (panel: 'box' | 'table' | 'text', tab?: 'caixa') => { panels.open(panel); if (panel === 'box') setBlockTab((t) => (tab ? { tab, n: (t?.n ?? 0) + 1 } : null)); },
    onDrop: handleDrop, getBookPages, onGrammarCheck: handleGrammarCheck, onExport: requestExport,
    togglePdf: () => panels.toggle('printPdf'), toggleFreeMode, toggleFocusMode: handleToggleFocusMode,
  });
  const editorActions = useMemo<Omit<typeof pageActions.current, 'togglePdf' | 'toggleFreeMode' | 'toggleFocusMode'>>(() => ({
    onAddComment: (...a) => pageActions.current.onAddComment(...a),
    onOpenPanel: (...a) => pageActions.current.onOpenPanel(...a),
    onDrop: (...a) => pageActions.current.onDrop(...a),
    getBookPages: () => pageActions.current.getBookPages(),
    onGrammarCheck: (...a) => pageActions.current.onGrammarCheck(...a),
    onExport: () => pageActions.current.onExport(),
  }), [pageActions]);
  const editorToggles = useMemo(() => ({
    pdfview: { on: sidebars.showPrintPdfSidebar, toggle: () => pageActions.current.togglePdf() },
    freemode: { on: freeMode, toggle: () => pageActions.current.toggleFreeMode() },
    focusmode: { on: isFocusMode, toggle: () => pageActions.current.toggleFocusMode() },
  }), [pageActions, sidebars.showPrintPdfSidebar, freeMode, isFocusMode]);

  const presence = work.presence;
  const presenceBanner = presence.lost && !presence.freed
    ? { tone: 'amber', text: `${presence.holderEmail ?? 'Outro utilizador'} passou a editar este projeto e aqui já não se grava. O que faltava gravar ficou neste computador: recarrega a página quando o projeto estiver livre para o recuperar.` }
    : work.readOnly
    ? (presence.freed
      ? { tone: 'amber', text: 'Edição libertada — recarrega a página para começar a editar.' }
      : { tone: 'amber', text: presence.holderEmail && presence.holderEmail === user?.email
        ? 'Modo leitura — este projeto está aberto noutro separador ou computador com a tua conta. Fecha-o lá e recarrega esta página.'
        : `Modo leitura — ${presence.holderEmail ?? 'outro utilizador'} está a editar este projeto.` })
    : (presence.others.length > 0
      ? { tone: 'slate', text: `${presence.others.join(', ')} também está a ver este projeto.` }
      : null);

  const handleCleanIndex = () => {
    const isIndex = /[íi]ndice/i.test(work.chapters[work.activeChapterIndex]?.title ?? '');
    const plan = editorRef.current?.planIndexCleanup(isIndex);
    if (plan === 'no-scope') showNotification('info', 'Abre o capítulo do Índice Remissivo ou seleciona o texto a limpar.', 6000);
    else if (!plan) showNotification('info', 'Não há números de página para limpar.');
    else setConfirmation({
      title: 'Limpar o Índice Remissivo?',
      message: `Os números de página saem de ${plan.changed} ${plan.changed === 1 ? 'parágrafo' : 'parágrafos'}. Podes anular no editor.`,
      confirmLabel: 'Limpar',
      onConfirm: plan.apply,
    });
  };

  // Recuperar substitui o texto: se já houve edições desde que o livro abriu, pergunta primeiro.
  const handleRestoreDraft = () => {
    if (!work.unsaved && !work.lastSaved) { work.restoreDraft(); return; }
    setConfirmation({
      title: 'Substituir o texto atual?',
      message: 'O rascunho é anterior ao que escreveste desde que abriste o livro. O que já gravaste continua no Histórico; o que ainda não gravaste perde-se.',
      confirmLabel: 'Recuperar',
      onConfirm: work.restoreDraft,
    });
  };

  const toolsMenuProps: ToolsMenuProps = {
    onOpenComments: () => panels.toggle('comments'),
    unresolvedComments: comments.unresolvedCount,
    isLoading: work.isLoading,
    onFetchHistory: work.fetchHistory,
    onFileSelect: handleFileUpload,
    onOpenCompare: openCompare,
    onShowStats: () => setShowStats(true),
    onShowStyleEditor: () => setShowStyleEditor(true),
    onShowFonts: () => setShowFonts(true),
    onCleanIndex: handleCleanIndex,
    onConversions: () => setShowConversions(true),
    onCompressImages: () => setShowCompressImages(true),
    onUpdatePageList: () => setShowPagelistUpdate(true),
    onLinkIndiceEntries: () => setShowIndiceLinks(true),
    onFormatIndex: handleFormatIndex,
    onEditToc: () => setShowToc(true),
    readOnly: work.readOnly,
  };

  return (
    <div className="flex flex-col min-h-screen bg-bg-color">
      {/* banner+navbar juntos num único sticky — ver headerRef acima: os painéis fixos à
          direita alinham com o fundo REAL deste bloco, banner incluído quando visível. */}
      <div ref={headerRef} className={isFocusMode ? undefined : 'sticky top-0 z-50'}>
      {presenceBanner && (
        <div className={`w-full px-6 py-2 text-sm font-semibold text-center ${presenceBanner.tone === 'amber'
            ? 'bg-amber-100 text-amber-800 border-b border-amber-200'
            : 'bg-slate-100 text-slate-700 border-b border-slate-200'
          }`}>
          {presenceBanner.text}
        </div>
      )}
      {work.draft && !work.readOnly && (
        <div className="w-full px-6 py-2 text-sm font-semibold text-center bg-amber-100 text-amber-800 border-b border-amber-200">
          Há um rascunho por recuperar, de {new Date(work.draft.ts).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' })}.{' '}
          <button className="underline mx-2" onClick={handleRestoreDraft}>Recuperar</button>
          <button className="underline mr-2" onClick={() => panels.compareWithDraft(work.draft!)}>Ver alterações</button>
          <button className="underline" onClick={() => {
            if (work.versionDiff.labels?.draft) work.versionDiff.close(); // o diff do rascunho deixa de ter objeto
            work.discardDraft();
          }}>Descartar</button>
        </div>
      )}
      {!isFocusMode && (
        <WorkToolbar
          title={work.title}
          onShowShortcuts={openShortcuts}
          editorRightInset={panels.reserveSpace ? panels.rightPad : undefined}
          // Margem do <main> (px-12 ou px-6 centrado) + metade da Estrutura (330px).
          structureCenter={!sidebars.isSidebarOpen ? undefined
            : anySidebarOpen || panels.reserveSpace ? 'calc(3rem + 165px)' : 'calc(max(0px, (100vw - 1800px) / 2) + 1.5rem + 165px)'}
        />
      )}
      </div>

      {isFocusMode && (
        <FocusModeBar
          title={work.title}
          lastSaved={work.lastSaved}
          isLoading={work.isLoading}
          hasContent={!!work.htmlContent}
          onSave={work.saveContent}
          onExit={handleToggleFocusMode}
        />
      )}

      <main
        aria-label="Editor do livro"
        className={`flex-1 w-full ${isFocusMode
          ? 'py-16 max-w-[1400px] mx-auto px-8'
          : (anySidebarOpen || panels.reserveSpace)
            ? `py-8 max-w-none ml-0 ${sidebars.isSidebarOpen ? 'px-12' : 'pl-4 pr-12'}` // sem Estrutura: o editor ganha o espaço da esquerda
            : (sidebars.isSidebarOpen ? 'py-8 max-w-[1800px] mx-auto px-6' : 'py-8 max-w-[1800px] mx-auto pl-3 pr-6')
        }`}
        style={!isFocusMode && panels.rightPad !== undefined ? { paddingRight: panels.rightPad } : undefined}
      >
        {showPreview && currentFile ? (
          <ErrorBoundary><Suspense fallback={<ModalLoadingFallback />}>
            <MarginPreview
              file={currentFile}
              onConfirm={(h, f, settings) => { setShowPreview(false); work.handleImportPdf(currentFile, h, f, settings, importOptions ?? { indentAllParagraphs: false, topOnBoldParagraphs: false, noIndentAfterBold: false, wrapBoldWithNext: false, convertListsToDialogue: false }); setCurrentFile(null); setImportOptions(null); }}
              onCancel={() => { setShowPreview(false); setCurrentFile(null); setImportOptions(null); }}
            />
          </Suspense></ErrorBoundary>
        ) : (
          <div className="flex gap-4 items-start relative">
            <ChapterSidebar
              chapters={work.chapters}
              activeChapterIndex={work.activeChapterIndex}
              isFocusMode={isFocusMode}
              isSidebarOpen={sidebars.isSidebarOpen}
              onToggleSidebar={handleToggleSidebar}
              onSelectChapter={handleSelectChapter}
              actions={work.chapterActions}
              readOnly={work.readOnly}
            />

            <div className="min-w-0 flex-1 relative">
              {!isFocusMode && panels.editorHandle && <PanelResizeHandle side="right" armDelay={500} {...panels.editorHandle} />}
              {work.isImporting && <BusyOverlay message={work.importStep ?? 'A importar e processar o documento…'} />}
              {work.isLoadingChapter && (
                <div className="absolute inset-0 bg-white/80 backdrop-blur-sm z-50 flex items-center justify-center rounded-2xl">
                  <div className="flex flex-col items-center gap-3">
                    <Loader2 size={32} className="animate-spin text-primary" />
                    <p className="text-sm font-semibold text-slate-600">A carregar capítulo...</p>
                  </div>
                </div>
              )}
              <WorkEditor
                ref={editorRef}
                isbn={isbn}
                title={work.title}
                toggles={editorToggles}
                onVisiblePageChange={setEditorVisiblePage}
                onLinkIndiceEntry={work.handleLinkIndiceEntryManual}
                getIndiceTargets={work.getIndiceTargets}
                onAddComment={editorActions.onAddComment}
                onOpenPanel={editorActions.onOpenPanel}
                textPanelOpen={sidebars.showTextSidebar}
                onBlockChange={setBlockInfo}
                onSelectedBlock={setSelectedBlock}
                aiOpen={aiOpen}
                htmlContent={work.htmlContent}
                setHtmlContent={work.setHtmlContent}
                activeChapterIndex={work.activeChapterIndex}
                chapters={work.chapters}
                onCountInWholeBook={work.countInWholeBook}
                onReplaceInWholeBook={work.handleReplaceInWholeBook}
                isDragOver={isDragOver}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={editorActions.onDrop}
                getBookPages={editorActions.getBookPages}
                onGrammarCheck={editorActions.onGrammarCheck}
                onGrammarClick={setSelectedGrammarIndex}
                onSave={work.saveContent}
                onExport={editorActions.onExport}
                grammarCache={work.grammarCache}
                onImageUploaded={refreshGallery}
                readOnly={work.readOnly}
                editorFont={editorFont}
                editorFontSize={editorFontSize}
              />
            </div>
            {!isFocusMode && <StylesRail active={sidebars.activePanel} readOnly={work.readOnly} onToggle={(panel) => {
              if (panel === 'box') setBlockTab((t) => ({ tab: 'caixa', n: (t?.n ?? 0) + 1 })); // abre no separador Caixa (fora de uma caixa mostra o bloco)
              if (panel === 'imageGallery') setGalleryTab('images');
              panels.toggle(panel);
            }} painter={{
              on: !!formatPainter.painter, canLoad: formatPainter.canLoad, onToggle: formatPainter.toggle,
              label: formatPainter.label,
            }} preview={{
              disabled: work.isLoading || !work.htmlContent, onPreview: work.handlePreview,
            }} assistant={assistant(true)} aiOpen={aiOpen} tools={<>
              <ToolsMenu {...toolsMenuProps} />
              <ValidationMenu
                onValidate={work.handleValidate}
                onValidateEpub={work.handleValidateEpub}
                onValidateAccessibility={work.handleValidateAccessibility}
                onValidateLinks={work.handleValidateLinks}
                onToggleGrammar={handleGrammarValidation}
                grammarAvailable={grammarAvailable}
                readOnly={work.readOnly}
              />
              <ExportButton
                onExport={requestExport}
                isLoading={work.isLoading}
                htmlContent={work.htmlContent}
              />
            </>} save={{
              disabled: work.isLoading || !work.htmlContent || work.readOnly, lastSaved: work.lastSaved, unsaved: work.unsaved, onSave: work.saveContent,
            }} />}
          </div>
        )}
      </main>

      {sidebars.showGrammarSidebar && (
        <GrammarSidebar
          issues={work.grammarIssues}
          onClose={panels.close}
          onGoToIssue={handleGoToIssue}
          onRecheck={() => { }}
          onClearHighlights={() => editorRef.current?.grammar.hide()}
          onResolveIssue={handleResolveIssue}
          onApplySuggestion={handleApplySuggestion}
          onResolveMultiple={handleResolveMultiple}
          filter={grammarFilter}
          onFilterChange={setGrammarFilter}
          selectedErrorIndex={selectedGrammarIndex}
          {...panels.frame}
        />
      )}

      {sidebars.showCommentsSidebar && user && (
        <CommentSidebar
          threads={commentSync.threads}
          unresolvedCount={comments.unresolvedCount}
          draftAnchorId={commentSync.draftAnchorId}
          onCancelDraft={commentSync.cancelDraft}
          onSubmitDraft={commentSync.submitDraft}
          onReply={commentSync.reply}
          onResolve={commentSync.resolve}
          onDelete={commentSync.remove}
          onGoTo={commentSync.goTo}
          currentUserId={user.id}
          currentUserRole={user.role}
          onClose={panels.close}
          {...panels.frame}
        />
      )}

      {sidebars.showBoxSidebar && (
        <BlockSidebar
          key={blockTab?.n ?? 0}
          initialTab={blockTab?.tab}
          info={blockInfo}
          css={getCurrentCss()}
          onEdit={(edit) => editorRef.current?.editBlock(edit)}
          styles={styles}
          onClose={panels.close}
          {...panels.frame}
        />
      )}

      {sidebars.showTableSidebar && (
        <BlockSidebar
          tableOnly
          info={blockInfo}
          css={getCurrentCss()}
          onEdit={(edit) => editorRef.current?.editBlock(edit)}
          styles={styles}
          onClose={panels.close}
          {...panels.frame}
        />
      )}

      {sidebars.showParagraphSidebar && (
        <ParagraphStylesSidebar
          info={blockInfo}
          css={getCurrentCss()}
          html={work.fullHtmlContent}
          onEdit={(edit) => editorRef.current?.editBlock(edit)}
          onTextStyle={handleTextStyle}
          styles={styles}
          onClose={panels.close}
          {...panels.frame}
        />
      )}

      {aiOpen && (
        <AiSidebar ai={ai} chapterTitles={work.chapters.map((c) => c.title)} onGoTo={handleGoToAiLocation} onGoToPdf={handleGoToAiPdfPage} onGoToPlace={handleGoToAiPlace} onGenerateAlt={handleGenerateAltFromAi} onEditCover={() => { if (work.ebook) void cover.open(work.ebook); }} isbn={isbn ?? ''} readOnly={work.readOnly} onClearScope={() => editorRef.current?.clearAiSelection()} onClose={() => setAiOpen(false)} />
      )}
      {/* No modo foco não há barra lateral: o botão volta a flutuar. */}
      {!aiOpen && isFocusMode && assistant()}

      {sidebars.showTextSidebar && (
        <TextSidebar
          info={blockInfo}
          css={getCurrentCss()}
          html={work.fullHtmlContent}
          onEdit={(edit) => editorRef.current?.editBlock(edit)}
          styles={styles}
          onClose={panels.close}
          {...panels.frame}
        />
      )}

      {work.versionDiff.open ? (
        <DiffSidebar
          items={work.versionDiff.diffItems}
          fileName={work.versionDiff.labels?.draft ? 'Rascunho local ↔ atual' : work.versionDiff.labels ? `${formatTimestamp(work.versionDiff.labels.history)} → atual` : 'Histórico'}
          isLoading={work.versionDiff.isLoading}
          isUpdating={false}
          onClose={work.versionDiff.close}
          onGoToItem={handleGoToVersionDiffItem}
          labelInsert="Atual"
          labelDelete={work.versionDiff.labels?.draft ? 'Rascunho' : 'Histórico'}
          formatOnly={work.versionDiff.labels?.formatOnly}
          {...panels.frame}
        />
      ) : diff.showDiffSidebar && (
        <DiffSidebar
          items={diff.diffItems}
          fileName={diff.diffFileName}
          isLoading={diff.isDiffLoading}
          isUpdating={diff.isDiffUpdating}
          onClose={diff.closeDiffSidebar}
          onGoToItem={(editorIndex) => editorRef.current?.scrollToParagraph(editorIndex)}
          {...panels.frame}
        />
      )}

      {work.showHistory && (
        <ErrorBoundary><Suspense fallback={<ModalLoadingFallback />}>
          <HistoryModal
            files={work.historyFiles}
            epubFiles={work.epubFiles}
            onClose={() => work.setShowHistory(false)}
            onLoad={work.loadHistoryFile}
            onSetLabel={work.setHistoryLabel}
            onDownloadEpub={work.downloadEpubFile}
            formatTimestamp={formatTimestamp}
          />
        </Suspense></ErrorBoundary>
      )}

      {showCompare && (
        <ErrorBoundary><Suspense fallback={<ModalLoadingFallback />}>
          <CompareModal
            files={work.historyFiles}
            formatTimestamp={formatTimestamp}
            onCompareFile={panels.compareFile}
            onCompareHistory={panels.compareHistory}
            onClose={() => setShowCompare(false)}
          />
        </Suspense></ErrorBoundary>
      )}

      {showMetadata && work.ebook && <MetadataModal ebook={work.ebook} onClose={() => setShowMetadata(false)} onSave={(data) => updateMetadata.mutate(data)} lockIsbn />}
      {cover.element}
      {showShortcuts && (
        <ErrorBoundary><Suspense fallback={<ModalLoadingFallback />}>
          <ShortcutsModal onClose={() => setShowShortcuts(false)} />
        </Suspense></ErrorBoundary>
      )}

      {showCompressImages && isbn && (
        <ErrorBoundary><Suspense fallback={<ModalLoadingFallback />}>
          <CompressImagesModal isbn={isbn} onDone={refreshGallery} onClose={() => setShowCompressImages(false)} />
        </Suspense></ErrorBoundary>
      )}
      {showStats && (
        <ErrorBoundary><Suspense fallback={<ModalLoadingFallback />}>
          <StatisticsModal stats={work.getStats()} onClose={() => setShowStats(false)} />
        </Suspense></ErrorBoundary>
      )}

      {sidebars.showValidationSidebar && (work.validationResults || work.footnoteValidation || work.linkValidation) && (
        <ValidationSidebar
          results={work.validationResults}
          footnoteResults={work.footnoteValidation}
          linkResults={work.linkValidation}
          onClose={() => { panels.close(); work.setValidationResults(null); work.setFootnoteValidation(null); work.setLinkValidation(null); }}
          onGoToIssue={handleGoToValidationIssue}
          onFixLinks={work.handleFixLinks}
          {...panels.frame}
        />
      )}

      {sidebars.showImageGallerySidebar && (
        <ImageGallerySidebar
          isbn={isbn!}
          bookHtml={work.fullHtmlContent}
          onClose={panels.close}
          editorRef={editorRef}
          onRenameImage={work.handleRenameImage}
          onRemoveImages={work.handleRemoveImages}
          onGoToImage={handleGoToImage}
          refreshKey={galleryRefreshKey}
          workspace={workspace}
          readOnly={work.readOnly}
          tab={galleryTab}
          altAsk={altAsk}
          onAltAsked={() => setAltAsk(false)}
          onTabChange={setGalleryTab}
          {...panels.frame}
        />
      )}

      {sidebars.showPrintPdfSidebar && (
        <PrintPdfSidebar
          key={pdfVersion}
          isbn={isbn!}
          onClose={panels.close}
          syncFolio={editorVisiblePage}
          getEditorFolio={() => editorRef.current?.getCurrentFolio() ?? null}
          onPageClick={handleGoToPdfPage}
          jump={pdfJump}
          freeMode={freeMode}
          onPdfUploaded={work.handleGeneratePageList}
          {...panels.frame}
        />
      )}

      {work.previewBlob && (
        <ErrorBoundary><Suspense fallback={<ModalLoadingFallback />}>
          <EpubPreviewModal epubBlob={work.previewBlob} onClose={work.closePreview} title={work.title} />
        </Suspense></ErrorBoundary>
      )}

      {resume.pending && (
        <ResumeModal
          chapterTitle={resume.pending.chapter === -1 ? 'Documento completo' : work.chapters[resume.pending.chapter]?.title || `Capítulo ${resume.pending.chapter + 1}`}
          onResume={resume.resume}
          onDismiss={() => { resume.dismiss(); work.setActiveChapterIndex(-1); }}
        />
      )}

      {showStyleEditor && (
        <ErrorBoundary><Suspense fallback={<ModalLoadingFallback />}>
          <StyleEditorModal isbn={isbn!} onClose={() => setShowStyleEditor(false)} />
        </Suspense></ErrorBoundary>
      )}

      {showFonts && (
        <ErrorBoundary><Suspense fallback={<ModalLoadingFallback />}>
          <FontModal
            value={editorFont}
            onChange={(id) => { setEditorFont(id); storeFont(id); }}
            sizeValue={editorFontSize}
            onChangeSize={(id) => { setEditorFontSize(id); storeFontSize(id); }}
            onClose={() => setShowFonts(false)}
          />
        </Suspense></ErrorBoundary>
      )}

      {exportWarning && (
        <ExportWarningModal
          {...exportWarning}
          onClose={() => setExportWarning(null)}
          onReview={() => { if (exportWarning.notes) work.handleValidate(); else void work.handleValidateLinks(); setExportWarning(null); }}
          onExport={() => { setExportWarning(null); void work.handleExportEpub(); }}
        />
      )}

      {showConversions && (
        <ConversionsModal
          onApply={(options) => editorRef.current?.applyConversions(options)}
          onApplyDropCaps={work.handleApplyDropCaps}
          onClose={() => setShowConversions(false)}
          chapter={work.activeChapterIndex === -1 ? null : work.chapters[work.activeChapterIndex]?.title ?? ''}
        />
      )}

      {showPagelistUpdate && (
        <PagelistUpdateModal
          isbn={isbn!}
          onGenerate={handlePagelistUpdated}
          onClose={() => setShowPagelistUpdate(false)}
        />
      )}

      {showIndiceLinks && (
        <IndiceLinksModal
          isbn={isbn!}
          styles={work.getParagraphStyles()}
          onConfirm={work.handleLinkIndiceEntries}
          onClose={() => setShowIndiceLinks(false)}
        />
      )}

      {showToc && (
        <TocModal
          chapters={work.chapters}
          actions={work.chapterActions}
          onClose={() => setShowToc(false)}
        />
      )}

      {epubMapping && (
        <EpubMappingModal
          fileName={epubMapping.file.name}
          classes={epubMapping.classes}
          onConfirm={(mapping) => {
            // Mapeamento já definido → nada mais a decidir (EPUB não tem conversões próprias,
            // ver isEpub em ImportOptionsModal); importa direto, sem mostrar esse modal a seguir.
            work.handleImportDocument(epubMapping.file, {
              indentAllParagraphs: false, topOnBoldParagraphs: false, noIndentAfterBold: false,
              wrapBoldWithNext: false, convertListsToDialogue: false, detectParagraphSpacing: false,
            }, undefined, mapping);
            setEpubMapping(null);
          }}
          onClose={() => setEpubMapping(null)}
        />
      )}

      {confirmation && <ConfirmModal {...confirmation} onClose={() => setConfirmation(null)} />}
      {pendingImportFile && (
        <ImportOptionsModal
          file={pendingImportFile}
          fileName={pendingImportFile.name}
          isbn={aiEnabled ? isbn : undefined}
          onConfirm={handleImportConfirm}
          onClose={() => setPendingImportFile(null)}
        />
      )}

      {grammarChoiceOpen && (
        <div className="fixed inset-0 z-[2000] flex items-center justify-center">
          <div className="absolute inset-0 bg-black/50" onClick={() => setGrammarChoiceOpen(false)} />
          <div ref={grammarDialogRef} className="relative bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full mx-4 space-y-4">
            <h3 className="text-lg font-bold text-slate-700">Revisão Gramatical</h3>
            <p className="text-sm text-text-muted">Existe uma revisão anterior. O que pretende fazer?</p>
            <div className="flex gap-3">
              <button
                className="flex-1 py-2 px-4 border border-border rounded-xl text-sm font-medium hover:bg-slate-50 transition-colors"
                onClick={() => { setGrammarChoiceOpen(false); panels.open('grammar'); }}
              >
                Carregar anterior
              </button>
              <button
                className="flex-1 py-2 px-4 bg-slate-700 text-white rounded-xl text-sm font-bold hover:bg-slate-600 transition-colors"
                onClick={() => { setGrammarChoiceOpen(false); panels.open('grammar'); editorRef.current?.triggerGrammarCheck(); }}
              >
                Nova revisão
              </button>
            </div>
          </div>
        </div>
      )}

      {work.presence.freed && !freedDismissed && (
        <div className="fixed inset-0 z-[2000] flex items-center justify-center">
          <div className="absolute inset-0 bg-black/50" onClick={() => setFreedDismissed(true)} />
          <div ref={freedDialogRef} className="relative bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full mx-4 space-y-4">
            <h3 className="text-lg font-bold text-slate-700">Edição libertada</h3>
            <p className="text-sm text-text-muted">O outro utilizador saiu do projeto. Quer atualizar a página para passar a editar? As alterações dele serão carregadas.</p>
            <div className="flex gap-3">
              <button
                className="flex-1 inline-flex items-center justify-center gap-2 bg-slate-100 hover:bg-slate-200 text-slate-600 px-4 h-9 rounded-lg font-bold text-xs transition-all shadow-sm active:scale-95"
                onClick={() => setFreedDismissed(true)}
              >
                Não
              </button>
              <button
                className="flex-1 inline-flex items-center justify-center gap-2 bg-slate-100 hover:bg-slate-200 text-slate-600 px-4 h-9 rounded-lg font-bold text-xs transition-all shadow-sm active:scale-95"
                onClick={() => window.location.reload()}
              >
                Atualizar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

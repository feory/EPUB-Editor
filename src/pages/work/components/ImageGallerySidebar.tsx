import React, { useState, useRef, useEffect, useMemo } from 'react';
import { scanImages } from '../../../utils/image-alt-scan';
import { needsAlt } from '../../../utils/image-alt';
import { VirtuosoGrid } from 'react-virtuoso';
import { X, Image as ImageIcon, Upload, Loader2 } from 'lucide-react';
import type { WorkEditorRef } from './WorkEditor';
import { useImageGallery } from './images/useImageGallery';
import { BatchActionsBar } from './images/BatchActionsBar';
import { ImageToolbar } from './images/ImageToolbar';
import { ImageCard } from './images/ImageCard';
import { ImageLightbox } from './images/ImageLightbox';
import { ImageCropModal } from './images/ImageCropModal';
import { PanelResizeHandle } from './PanelResizeHandle';
import { AltReview } from './AltReview';
import { useEditorFrame } from '../hooks/useEditorFrame';
import { useAltReview } from '../ai/useAltReview';
import type { AiWorkspace } from '../ai/aiWorkspace';

export type GalleryTab = 'images' | 'alt';

interface ImageGallerySidebarProps {
    isbn: string;
    /** O livro inteiro, não só o capítulo aberto: é com ele que se sabe se uma imagem está em uso. */
    bookHtml: string;
    onClose: () => void;
    editorRef: React.RefObject<WorkEditorRef | null>;
    onRenameImage: (oldId: string, newId: string) => void;
    onRemoveImages: (ids: readonly string[]) => void;
    onGoToImage?: (imageId: string) => boolean;
    refreshKey?: number;
    workspace: AiWorkspace;
    readOnly: boolean;
    tab: GalleryTab;
    /** Sobe quando o assistente pede para gerar o texto alternativo: lê o livro e abre a confirmação. */
    altAsk?: boolean;
    onAltAsked?: () => void;
    onTabChange: (tab: GalleryTab) => void;
    width: number;
    onResize: (width: number) => void;
}

const ImageGallerySidebarComponent: React.FC<ImageGallerySidebarProps> = ({
    isbn, bookHtml, onClose, editorRef, onRenameImage, onRemoveImages, onGoToImage, refreshKey, workspace, readOnly, tab, altAsk = false, onAltAsked, onTabChange, width, onResize,
}) => {
    // Estado próprio (não o do assistente): abrir um não descarta os rascunhos do outro.
    const alt = useAltReview({ isbn, workspace });
    // Ao entrar no separador (clique, ou atalho do assistente) lê o livro; com rascunhos ou a gerar não os descarta.
    useEffect(() => {
        if (tab === 'alt' && alt.phase === 'idle' && alt.dirtyCount === 0) alt.load();
        // só ao mudar de separador: os rascunhos e a fase não voltam a disparar a leitura
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tab]);
    useEffect(() => {
        if (!altAsk) return;
        onAltAsked?.();
        if (!readOnly && alt.phase === 'idle') { if (alt.dirtyCount === 0) alt.load(); alt.askGenerate(); }
        // só quando o assistente pede
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [altAsk]);
    const { cancel: cancelAlt } = alt;
    useEffect(() => cancelAlt, [cancelAlt]); // fechar a galeria pára a geração: os textos seguintes perdiam-se
    const frame = useEditorFrame(); // mesma moldura dos outros painéis
    // com texto (ou decorativas), no livro inteiro como a lista do separador; bookHtml é o que muda quando se edita ou grava
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const withAlt = useMemo(() => scanImages(workspace.parts()).filter((im) => !needsAlt(im.alt, im.decorative)).length, [workspace, bookHtml]);
    const gallery = useImageGallery({ isbn, bookHtml, getBookHtml: () => workspace.parts().join(''), editorRef, onRenameImage, onRemoveImages, onGoToImage, refreshKey });

    const [isDragging, setIsDragging] = useState(false);
    const dragDepth = useRef(0);

    const handleDragEnter = (e: React.DragEvent) => {
        if (!Array.from(e.dataTransfer.types).includes('Files')) return;
        dragDepth.current += 1;
        setIsDragging(true);
    };
    const handleDragLeave = () => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setIsDragging(false);
    };
    const handleDrop = (e: React.DragEvent) => {
        dragDepth.current = 0;
        setIsDragging(false);
        gallery.handleDrop(e);
    };

    return (
        <>
            <aside
                style={{ width, ...frame }}
                className="fixed right-4 top-[var(--wp-header-h,57px)] bottom-8 bg-surface rounded-2xl border border-border shadow-sm overflow-hidden flex flex-col z-40"
                onDragEnter={handleDragEnter}
                onDragOver={gallery.handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
            >
                <PanelResizeHandle width={width} onResize={onResize} />
                <div className="px-6 h-[47px] shrink-0 border-b border-border flex items-center justify-between bg-slate-50/50">
                    <h3 className="text-xs font-bold text-text-muted uppercase tracking-widest">Galeria</h3>
                    <button
                        onClick={onClose}
                        aria-label="Fechar"
                        className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-500 hover:text-slate-700 transition-all"
                    >
                        <X size={16} />
                    </button>
                </div>

                <div className="px-4 py-2 border-b border-border">
                    <div role="tablist" className="flex rounded-lg border border-border p-0.5 bg-slate-50">
                        {([['images', 'Imagens', gallery.images.size], ['alt', 'Texto alternativo', withAlt]] as const).map(([id, label, count]) => (
                            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => onTabChange(id)}
                                className={`flex-1 px-2 py-1.5 rounded-md text-xs font-bold transition-colors ${tab === id ? 'bg-white shadow-sm text-slate-800' : 'text-text-muted hover:text-slate-700'}`}>{label} ({count})</button>
                        ))}
                    </div>
                </div>

                {tab === 'alt' ? (
                    <div className="flex-1 min-h-0 flex flex-col"><AltReview isbn={isbn} alt={alt} readOnly={readOnly} /></div>
                ) : (
                    <>
                <ImageToolbar
                    imagesCount={gallery.images.size}
                    usedCount={gallery.usedImageCount}
                    unusedCount={gallery.unusedImageCount}
                    filter={gallery.filter}
                    onFilterChange={gallery.setFilter}
                    activeDropdown={gallery.activeDropdown}
                    onToggleDropdown={(d) => gallery.setActiveDropdown(gallery.activeDropdown === d ? null : d)}
                    filterMenuRef={gallery.filterMenuRef}
                    exportMenuRef={gallery.exportMenuRef}
                    searchExpanded={gallery.searchExpanded}
                    onSearchExpand={() => gallery.setSearchExpanded(true)}
                    searchQuery={gallery.searchQuery}
                    onSearchChange={gallery.setSearchQuery}
                    onSearchClose={() => { gallery.setSearchQuery(''); gallery.setSearchExpanded(false); }}
                    searchInputRef={gallery.searchInputRef}
                    isUploading={gallery.isUploading}
                    isExporting={gallery.isExporting}
                    onFileUpload={gallery.handleFileUpload}
                    onExportZip={gallery.handleExportZip}
                />

                {gallery.selectedIds.size > 0 && (
                    <BatchActionsBar
                        selectedCount={gallery.selectedIds.size}
                        totalCount={gallery.filteredImages.length}
                        isExporting={gallery.isExporting}
                        onSelectAll={gallery.selectAll}
                        onExportSelected={gallery.handleExportSelected}
                        confirmingDelete={gallery.confirmDeleteSelected}
                        onRequestDeleteSelected={gallery.requestDeleteSelected}
                        onConfirmDeleteSelected={gallery.handleDeleteSelected}
                        onCancelDeleteSelected={gallery.cancelDeleteSelected}
                        onClearSelection={gallery.clearSelection}
                    />
                )}

                <div className="flex-1 overflow-hidden bg-slate-50/50">
                    {gallery.filteredImages.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-full text-text-muted gap-3 px-10 text-center">
                            <ImageIcon size={48} className="text-slate-300" />
                            <h4 className="font-bold text-slate-900">Nenhuma imagem</h4>
                            <p className="text-sm leading-relaxed">
                                {gallery.images.size === 0
                                    ? 'Carrega imagens ou importa um documento com imagens.'
                                    : 'Nenhuma imagem corresponde à sua pesquisa.'}
                            </p>
                        </div>
                    ) : (
                        <VirtuosoGrid
                            style={{ height: '100%' }}
                            data={gallery.filteredImages}
                            listClassName="grid grid-cols-2 gap-3 p-4"
                            itemContent={(_i, image) => (
                                <ImageCard
                                    image={image}
                                    isbn={isbn}
                                    isSelected={gallery.selectedIds.has(image.id)}
                                    isRenaming={gallery.renamingId === image.id}
                                    newName={gallery.newName}
                                    onNewNameChange={gallery.setNewName}
                                    onToggleSelect={gallery.toggleSelection}
                                    onInsert={gallery.handleInsertAtCursor}
                                    onLocate={gallery.handleLocateImage}
                                    onView={gallery.setLightboxImage}
                                    onDelete={gallery.handleDeleteImage}
                                    confirmingDelete={gallery.confirmDeleteId === image.id}
                                    onRequestDelete={gallery.requestDeleteImage}
                                    onCancelDelete={gallery.cancelDeleteImage}
                                    onReplaceImage={gallery.handleReplaceImage}
                                    onCropImage={gallery.handleOpenCrop}
                                    onStartRename={gallery.startRename}
                                    onConfirmRename={gallery.handleRenameImage}
                                    onCancelRename={gallery.cancelRename}
                                    onVisible={gallery.loadImage}
                                />
                            )}
                        />
                    )}
                </div>
                    </>
                )}

                {(isDragging || gallery.isUploading) && (
                    <div className="absolute inset-0 z-50 p-4 bg-white/90 backdrop-blur-sm flex items-center justify-center pointer-events-none">
                        <div className="w-full h-full border-2 border-dashed border-slate-400 rounded-2xl bg-slate-50 flex flex-col items-center justify-center gap-3 text-slate-600">
                            {gallery.isUploading ? (
                                <>
                                    <Loader2 size={48} className="animate-spin text-slate-400" />
                                    <p className="font-bold">A carregar imagens…</p>
                                </>
                            ) : (
                                <>
                                    <Upload size={48} className="text-slate-400" />
                                    <p className="font-bold">Solte as imagens para carregar</p>
                                </>
                            )}
                        </div>
                    </div>
                )}
            </aside>

            {gallery.lightboxImage && (
                <ImageLightbox
                    image={gallery.lightboxImage}
                    isbn={isbn}
                    onClose={() => gallery.setLightboxImage(null)}
                />
            )}

            {gallery.cropImage && (
                <ImageCropModal
                    imageId={gallery.cropImage.id}
                    imageUrl={gallery.cropImage.url}
                    onSave={gallery.handleCropSave}
                    onCancel={gallery.handleCropCancel}
                />
            )}
        </>
    );
};

export const ImageGallerySidebar = React.memo(ImageGallerySidebarComponent);

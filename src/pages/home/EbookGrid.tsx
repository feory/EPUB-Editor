import React, { useState } from 'react';
import { useEbookRow, deleteLabels, ebookMenuItems } from './ebookRow';
import { OriginTag } from './OriginTag';
import { ImageIcon, Check, X, Loader2, Trash2, Download, RotateCcw, Info, FileInput } from 'lucide-react';
import type { Ebook } from '../../api/ebooks-api';
import { MetadataViewModal } from './CompletedTable';
import { OverflowMenu } from '../../components/OverflowMenu';

interface EbookGridProps {
    ebooks: Ebook[];
    onNavigate?: (isbn: string) => void;
    onOpenMetadata?: (e: React.MouseEvent, ebook: Ebook) => void;
    onOpenCover?: (e: React.MouseEvent, ebook: Ebook) => void;
    onComplete?: (e: React.MouseEvent, ebook: Ebook) => void;
    onShare?: (e: React.MouseEvent, ebook: Ebook) => void;
    onDelete?: (isbn: string) => void;
    ownerLabel?: (ebook: Ebook) => string | null;   // "Partilhado por X" / "De X" (null = é meu)
    isShared?: (ebook: Ebook) => boolean;   // partilhado comigo (não sou o dono): o botão remove a partilha em vez de eliminar
    isDeleting?: boolean;
    coverVersions?: Record<string, number>;
    onDownloadEpub: (isbn: string) => Promise<void>;
    onReopen?: (e: React.MouseEvent, ebook: Ebook) => void;
    onImport?: (ebook: Ebook) => void;   // livro da plataforma antiga sem conteúdo: em vez de Reabrir
    emptyMessage?: string;
}

export const EbookGrid: React.FC<EbookGridProps> = ({
    ebooks, onNavigate, onOpenMetadata, onOpenCover, onComplete, onShare, onDelete, isShared, ownerLabel, isDeleting, coverVersions, onDownloadEpub, onReopen, onImport, emptyMessage,
}) => {
    const row = useEbookRow();
    const [viewingEbook, setViewingEbook] = useState<Ebook | null>(null);

    if (ebooks.length === 0) {
        return <div className="flex-1 flex items-center justify-center text-text-muted italic">{emptyMessage ?? 'Sem ebooks.'}</div>;
    }

    return (
        <div className="p-4 grid grid-cols-5 auto-rows-fr gap-4">
            {ebooks.map((ebook) => {
                const isInProgress = ebook.status !== 'completed';
                // Com uma confirmação ou um descarregamento a meio, o painel não se esconde ao tirar o rato.
                const pinned = !row.idle(ebook.ebook_isbn) || row.downloading(ebook.ebook_isbn);
                return (
                    <div key={ebook.ebook_isbn} className="group flex flex-col w-full bg-white rounded-xl border border-border shadow-sm overflow-hidden hover:shadow-md transition-shadow">
                        {/* Cover */}
                        <div
                            className={`relative w-full bg-slate-100 flex items-center justify-center ${isInProgress && onNavigate ? 'cursor-pointer' : ''}`}
                            style={{ aspectRatio: '2/3' }}
                            onClick={() => isInProgress && onNavigate?.(ebook.ebook_isbn)}
                        >
                            <img
                                src={`/api/ebooks/${ebook.ebook_isbn}/cover?t=${coverVersions?.[ebook.ebook_isbn] ?? ebook.created_at}&thumbnail=true`}
                                alt=""
                                loading="lazy"
                                className="absolute inset-0 w-full h-full object-cover"
                                onLoad={(e) => { e.currentTarget.style.display = ''; const s = e.currentTarget.nextElementSibling as HTMLElement | null; if (s) s.style.display = 'none'; }}
                                onError={(e) => (e.currentTarget.style.display = 'none')}
                            />
                            {/* Sem capa: o título fica à vista (o onLoad da capa esconde isto). */}
                            <div className="flex flex-col items-center gap-2 px-4 text-center pointer-events-none">
                                <ImageIcon size={24} className="text-slate-300" />
                                <span className="text-sm font-semibold text-text-muted line-clamp-4">{ebook.title}</span>
                            </div>
                            <OriginTag ebook={ebook} className="absolute top-2 left-2 shadow-md" />
                        {/* Informação e botões: com o rato em cima, foco do teclado ou menu ⋯ aberto; sem rato (toque), sempre à vista. */}
                        <div className={`absolute inset-x-0 bottom-0 bg-white/95 transition-[opacity,translate] duration-300 ease-out motion-reduce:transition-none ${pinned ? '' : '[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:translate-y-3 group-hover:opacity-100 group-hover:translate-y-0 has-[:focus-visible]:opacity-100 has-[:focus-visible]:translate-y-0 has-[[aria-expanded=true]]:opacity-100 has-[[aria-expanded=true]]:translate-y-0'}`}>
                        {/* Info */}
                        <div className="flex flex-col px-3 pt-2 pb-1 gap-0.5">
                            {isInProgress && onNavigate
                                ? <button type="button" /* o clique sobe à capa, que abre o livro */ className="text-left font-semibold text-base text-text-muted group-hover:text-text-main transition-colors truncate leading-tight">{ebook.title}</button>
                                : <p className="font-semibold text-base text-text-muted group-hover:text-text-main transition-colors truncate leading-tight">{ebook.title}</p>}
                            <p className="text-xs text-text-muted truncate">{ebook.author}</p>
                            {ownerLabel?.(ebook) && <p className="text-[11px] text-text-muted truncate" title={ownerLabel(ebook)!}>{ownerLabel(ebook)}</p>}
                        </div>
                        {/* Actions */}
                        <div className="px-3 pb-3 pt-1 flex gap-1" onClick={e => e.stopPropagation()}>
                            {isInProgress ? (
                                <>
                                    {row.idle(ebook.ebook_isbn) && (
                                        <button
                                            className="flex-1 flex items-center justify-center p-2 rounded border border-border text-text-muted hover:border-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-all disabled:opacity-40"
                                            title="Descarregar EPUB"
                                            disabled={row.downloading(ebook.ebook_isbn)}
                                            onClick={async (e) => { e.stopPropagation(); await row.download(ebook.ebook_isbn, onDownloadEpub); }}>
                                            {row.downloading(ebook.ebook_isbn) ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                                        </button>
                                    )}
                                    {!row.deleting(ebook.ebook_isbn) && onComplete && (
                                        row.confirming(ebook.ebook_isbn) ? (
                                            <>
                                                <button className="flex-1 flex items-center justify-center p-2 rounded bg-emerald-500 hover:bg-emerald-600 text-white transition-colors"
                                                    onClick={(e) => { onComplete(e, ebook); row.cancel(); }} title="Confirmar conclusão">
                                                    <Check size={14} />
                                                </button>
                                                <button className="flex-1 flex items-center justify-center p-2 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 transition-colors"
                                                    onClick={(e) => { e.stopPropagation(); row.cancel(); }} title="Cancelar">
                                                    <X size={14} />
                                                </button>
                                            </>
                                        ) : (
                                            <button className="flex-1 flex items-center justify-center p-2 rounded border border-border text-text-muted hover:border-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-all"
                                                onClick={(e) => { e.stopPropagation(); row.askComplete(ebook.ebook_isbn); }} title="Concluir">
                                                <Check size={14} />
                                            </button>
                                        )
                                    )}
                                    {onDelete && (
                                        row.deleting(ebook.ebook_isbn) ? (
                                            <>
                                                <button className="flex-1 flex items-center justify-center p-2 rounded bg-rose-500 hover:bg-rose-600 text-white transition-colors disabled:opacity-50"
                                                    onClick={(e) => { e.stopPropagation(); onDelete(ebook.ebook_isbn); row.cancel(); }}
                                                    disabled={isDeleting} title={deleteLabels(!!isShared?.(ebook)).confirm}>
                                                    {isDeleting ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                                                </button>
                                                <button className="flex-1 flex items-center justify-center p-2 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 transition-colors"
                                                    onClick={(e) => { e.stopPropagation(); row.cancel(); }} title="Cancelar">
                                                    <X size={14} />
                                                </button>
                                            </>
                                        ) : !row.confirming(ebook.ebook_isbn) ? (
                                            <button className="flex-1 flex items-center justify-center p-2 rounded border border-border text-text-muted hover:border-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-all"
                                                onClick={(e) => { e.stopPropagation(); row.askDelete(ebook.ebook_isbn); }} title={deleteLabels(!!isShared?.(ebook)).ask}>
                                                <Trash2 size={14} />
                                            </button>
                                        ) : null
                                    )}
                                    {row.idle(ebook.ebook_isbn) && (onOpenMetadata || onOpenCover || (onShare && !isShared?.(ebook))) && (
                                        <OverflowMenu
                                            iconSize={14}
                                            direction="up"
                                            buttonClassName="flex-1 flex items-center justify-center p-2 rounded border border-border text-text-muted hover:border-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-all"
                                            items={ebookMenuItems(ebook, !!isShared?.(ebook), { onOpenMetadata, onOpenCover, onShare })}
                                        />
                                    )}
                                </>
                            ) : (
                                <>
                                    <button
                                        className="flex-1 flex items-center justify-center p-2 rounded border border-border text-text-muted hover:border-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-all"
                                        title="Metadados"
                                        onClick={(e) => { e.stopPropagation(); setViewingEbook(ebook); }}>
                                        <Info size={14} />
                                    </button>
                                    <button
                                        className="flex-1 flex items-center justify-center p-2 rounded border border-border text-text-muted hover:border-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-all disabled:opacity-40"
                                        title="Descarregar EPUB"
                                        disabled={row.downloading(ebook.ebook_isbn)}
                                        onClick={async (e) => { e.stopPropagation(); await row.download(ebook.ebook_isbn, onDownloadEpub); }}>
                                        {row.downloading(ebook.ebook_isbn) ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                                    </button>
                                    {ebook.needs_import && onImport ? (
                                        <button className="flex-1 flex items-center justify-center p-2 rounded border border-border text-text-muted hover:border-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-all"
                                            onClick={(e) => { e.stopPropagation(); onImport(ebook); }} title="Importar para o editor" aria-label="Importar para o editor">
                                            <FileInput size={14} />
                                        </button>
                                    ) : onReopen && (
                                        <button className="flex-1 flex items-center justify-center p-2 rounded border border-border text-text-muted hover:border-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-all"
                                            onClick={(e) => onReopen(e, ebook)} title="Reabrir">
                                            <RotateCcw size={14} />
                                        </button>
                                    )}
                                </>
                            )}
                        </div>
                        </div>
                        </div>
                    </div>
                );
            })}
            {viewingEbook && <MetadataViewModal ebook={viewingEbook} coverVersion={coverVersions?.[viewingEbook.ebook_isbn]} onClose={() => setViewingEbook(null)} />}
        </div>
    );
};

import React, { useState, useCallback, useMemo } from 'react';
import { OverflowMenu } from '../../../components/OverflowMenu';
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, PanelLeftClose, PanelLeftOpen, Search, Edit2, GripVertical, Trash2, Check, X, Copy, Eye, EyeOff, ArrowUp, ArrowDown } from 'lucide-react';
import { ModalCloseButton } from '../../../components/ModalCloseButton';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { chapterMoveTarget, subtreeRange } from '../../../utils/toc';
import { UNTITLED_RE, stripHidden, type ChapterLevel } from '../../../utils/chapters';
import type { ChapterActions } from '../chapterActions';
import { useDialog } from '../../../hooks/useDialog';
import { fold } from '../../../utils/fold';

// A procura só aparece em livros com muitas entradas.
const SEARCH_FROM = 20;

interface Chapter {
    title: string;
    level: ChapterLevel;
}

interface ChapterSidebarProps {
    chapters: Chapter[];
    activeChapterIndex: number;
    isFocusMode: boolean;
    isSidebarOpen: boolean;
    onToggleSidebar: () => void;
    onSelectChapter: (index: number) => void;
    actions: ChapterActions;
    readOnly?: boolean;
}

interface ChapterItemProps {
    chapter: Chapter;
    index: number;
    isActive: boolean;
    isDragging: boolean;
    dropBefore: boolean;
    confirmingDelete: boolean;
    childCount: number;
    /** Título 1 com entradas por baixo: recolhido ou aberto; `null` nos restantes. */
    collapsed: boolean | null;
    onToggleCollapse: (title: string) => void;
    /** Destino de "Mover para cima/baixo"; `null` nos extremos. */
    moveUp: number | null;
    moveDown: number | null;
    onMove: (from: number, to: number) => void;
    onSelectChapter: (index: number) => void;
    onRequestEdit: (index: number, currentTitle: string) => void;
    onRequestDuplicate: (index: number) => void;
    onToggleHidden: (index: number) => void;
    onRequestDelete: (index: number) => void;
    onConfirmDelete: (index: number) => void;
    onCancelDelete: () => void;
    onDragStart: (index: number) => void;
    onDragOverItem: (index: number) => void;
    onDropItem: (index: number) => void;
    onDragEnd: () => void;
    readOnly?: boolean;
}

// Recuo por nível: só o recuo e a linha guia fazem a hierarquia (sem encolher nem itálico, que desalinhavam).
const indentClass = (level: ChapterLevel, readOnly?: boolean) =>
    level === 'h2' ? 'pl-11' : level === 'h3' ? 'pl-[60px]' : readOnly ? 'pl-4' : 'pl-7';

// Título a mostrar no editor de nome (breaks sem título abrem vazios).
const editValue = (c: Chapter) => UNTITLED_RE.test(c.title) ? '' : c.title;

// Memoized so each item only re-renders when its own active state / title changes,
// not on every parent re-render (keystroke). Requires stable callback props.
const ChapterItem = React.memo<ChapterItemProps>(({
    chapter, index, isActive, isDragging, dropBefore, confirmingDelete, childCount, moveUp, moveDown, onMove, onSelectChapter, onRequestEdit,
    onRequestDuplicate, onToggleHidden, onRequestDelete, onConfirmDelete, onCancelDelete, onDragStart, onDragOverItem, onDropItem, onDragEnd, readOnly,
    collapsed, onToggleCollapse,
}) => (
    <div
        className={`relative group/item rounded-xl transition-opacity ${dropBefore ? 'border-t-2 border-slate-500' : 'border-t-2 border-transparent'} ${isDragging ? 'opacity-40' : ''}`}
        draggable={!readOnly}
        onDragStart={(e) => {
            // Fundo sólido de card no ghost de arraste (o snapshot nativo preencheria a branco).
            e.currentTarget.style.background = '#e2e8f0';
            e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,.12)';
            e.dataTransfer.effectAllowed = 'move';
            onDragStart(index);
        }}
        onDragOver={(e) => { e.preventDefault(); onDragOverItem(index); }}
        onDrop={(e) => { e.preventDefault(); onDropItem(index); }}
        onDragEnd={(e) => { e.currentTarget.style.background = ''; e.currentTarget.style.boxShadow = ''; onDragEnd(); }}
    >
        <button
            onClick={() => onSelectChapter(index)}
            onDoubleClick={readOnly ? undefined : () => onRequestEdit(index, editValue(chapter))}
            title={readOnly ? stripHidden(chapter.title) : `${stripHidden(chapter.title)}\nDuplo clique para editar o título`}
            aria-current={isActive ? 'true' : undefined}
            className={`w-full text-left ${indentClass(chapter.level, readOnly && collapsed === null)} ${confirmingDelete ? 'pr-16' : `pr-3 ${readOnly ? '' : 'group-hover/item:pr-16 group-focus-within/item:pr-16'}`} py-2 rounded-xl text-sm transition-colors flex items-center gap-2 ${
                isActive ? 'bg-slate-200 text-slate-800' : 'hover:bg-slate-50 text-text-muted'
            } ${chapter.level === 'break' ? 'opacity-60' : ''}`}
        >
            <span className={`flex-1 truncate ${chapter.level === 'h1' ? 'font-bold' : 'font-medium'}`}>
                {stripHidden(chapter.title)}
            </span>
            {collapsed && <span className="shrink-0 text-[11px] font-bold tabular-nums text-slate-400">{childCount}</span>}
            {chapter.level === 'break' && <EyeOff size={13} className="shrink-0 text-slate-400" aria-label="Escondido do Índice" />}
        </button>
        {/* Linhas guia da hierarquia (-top-1 tapa o intervalo entre entradas) e barra do capítulo aberto. */}
        {(chapter.level === 'h2' || chapter.level === 'h3') && <span aria-hidden className="absolute -top-1 bottom-0 left-8 w-px bg-border pointer-events-none" />}
        {chapter.level === 'h3' && <span aria-hidden className="absolute -top-1 bottom-0 left-12 w-px bg-border pointer-events-none" />}
        {isActive && <span aria-hidden className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full bg-slate-600 pointer-events-none" />}
        {collapsed !== null && (
            <button type="button" onClick={() => onToggleCollapse(chapter.title)} aria-expanded={!collapsed}
                aria-label={collapsed ? `Abrir ${stripHidden(chapter.title)}` : `Recolher ${stripHidden(chapter.title)}`}
                className="absolute left-1 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200">
                {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
            </button>
        )}
        {/* Onde há seta não há pega: a linha inteira continua a arrastar-se. */}
        {!readOnly && !confirmingDelete && collapsed === null && (
            <span className="absolute left-1.5 top-1/2 -translate-y-1/2 opacity-0 group-hover/item:opacity-100 text-slate-500 cursor-grab active:cursor-grabbing transition-all" title="Arrastar para reordenar">
                <GripVertical size={14} />
            </span>
        )}
        {!readOnly && (
            confirmingDelete ? (
                <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1 animate-in fade-in duration-150">
                    <button
                        onClick={(e) => { e.stopPropagation(); onConfirmDelete(index); }}
                        className="p-1.5 rounded-lg bg-rose-500 hover:bg-rose-600 text-white transition-colors"
                        title="Confirmar eliminação"
                    >
                        <Check size={14} />
                    </button>
                    <button
                        onClick={(e) => { e.stopPropagation(); onCancelDelete(); }}
                        className="p-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-600 transition-colors"
                        title="Cancelar"
                    >
                        <X size={14} />
                    </button>
                </div>
            ) : (
                <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-0.5 opacity-0 group-hover/item:opacity-100 focus-within:opacity-100">
                    <button
                        onClick={(e) => { e.stopPropagation(); onToggleHidden(index); }}
                        className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500 hover:text-slate-700 transition-all"
                        title={chapter.level === 'break' ? 'Mostrar no Índice' : 'Esconder do Índice'}
                    >
                        {chapter.level === 'break' ? <Eye size={14} /> : <EyeOff size={14} />}
                    </button>
                    <OverflowMenu
                        iconSize={14}
                        buttonClassName="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500 hover:text-slate-700 transition-all"
                        items={[
                            { icon: <Edit2 size={14} />, label: 'Editar título', onClick: () => onRequestEdit(index, editValue(chapter)) },
                            ...(moveUp !== null ? [{ icon: <ArrowUp size={14} />, label: 'Mover para cima', onClick: () => onMove(index, moveUp) }] : []),
                            ...(moveDown !== null ? [{ icon: <ArrowDown size={14} />, label: 'Mover para baixo', onClick: () => onMove(index, moveDown) }] : []),
                            { icon: <Copy size={14} />, label: childCount > 0 ? `Duplicar (+${childCount} sub)` : 'Duplicar', onClick: () => onRequestDuplicate(index) },
                            { icon: <Trash2 size={14} />, label: childCount > 0 ? `Eliminar (+${childCount} sub)` : 'Eliminar', onClick: () => onRequestDelete(index) },
                        ]}
                    />
                </div>
            )
        )}
    </div>
));
ChapterItem.displayName = 'ChapterItem';

interface EditTitleModalProps {
    initialValue: string;
    onConfirm: (value: string) => void;
    onClose: () => void;
}

export const EditTitleModal: React.FC<EditTitleModalProps> = ({ initialValue, onConfirm, onClose }) => {
    const dialogRef = useDialog(onClose);
    useBodyScrollLock();
    const [value, setValue] = useState(initialValue);
    return (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose}></div>
            <div ref={dialogRef} className="relative bg-surface rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in duration-200 flex flex-col" onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between p-6 border-b border-border bg-slate-50/50">
                    <h2 className="text-xl font-bold text-slate-700 flex items-center gap-2">
                        <Edit2 size={18} className="text-slate-500" />
                        Edição do nome do capítulo
                    </h2>
                    <ModalCloseButton onClick={onClose} />
                </div>

                <div className="p-6">
                    <input aria-label="Nome do capítulo"
                        autoFocus
                        value={value}
                        onChange={e => setValue(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') onConfirm(value); if (e.key === 'Escape') { e.preventDefault(); onClose(); } }}
                        placeholder="Nome do capítulo"
                        className="w-full text-sm text-slate-700 bg-white border border-border rounded-xl px-3 h-11 focus:outline-none focus:ring-2 focus:ring-slate-300"
                    />
                </div>

                <div className="p-6 border-t border-border bg-slate-50/50 flex gap-3 justify-end">
                    <button
                        className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl font-bold transition-all shadow-sm active:scale-95"
                        onClick={onClose}
                    >
                        Cancelar
                    </button>
                    <button
                        className="flex-1 py-2.5 bg-slate-700 hover:bg-slate-800 text-white rounded-xl font-bold transition-all shadow-sm active:scale-95"
                        onClick={() => onConfirm(value)}
                    >
                        Guardar
                    </button>
                </div>
            </div>
        </div>
    );
};

const ChapterSidebarComponent: React.FC<ChapterSidebarProps> = ({
    chapters, activeChapterIndex, isFocusMode, isSidebarOpen,
    onToggleSidebar, onSelectChapter, actions, readOnly,
}) => {
    const [editing, setEditing] = useState<{ index: number; value: string } | null>(null);
    const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
    const [dragIndex, setDragIndex] = useState<number | null>(null);
    const [overIndex, setOverIndex] = useState<number | null>(null);
    // Callbacks estáveis → ChapterItem memoizado não re-renderiza por keystroke
    const handleRequestEdit = useCallback((index: number, currentTitle: string) => {
        setEditing({ index, value: currentTitle });
    }, []);
    const handleRequestDuplicate = actions.duplicate;
    const handleToggleHidden = actions.toggleHidden;
    const handleRequestDelete = useCallback((index: number) => setConfirmDelete(index), []);
    const handleCancelDelete = useCallback(() => setConfirmDelete(null), []);
    const handleConfirmDelete = useCallback((index: number) => {
        actions.remove(index);
        setConfirmDelete(null);
    }, [actions]);
    const handleDragStart = useCallback((index: number) => setDragIndex(index), []);
    const handleDragOverItem = useCallback((index: number) => setOverIndex(index), []);
    const handleDragEnd = useCallback(() => { setDragIndex(null); setOverIndex(null); }, []);
    const handleDropItem = useCallback((index: number) => {
        // Ler do closure (não dentro do updater de setState: o StrictMode corre-o 2× → toast duplo).
        if (dragIndex !== null && dragIndex !== index) actions.reorder(dragIndex, index);
        setDragIndex(null);
        setOverIndex(null);
    }, [dragIndex, actions]);
    const childCounts = useMemo(() => {
        const levels = chapters.map(c => c.level);
        return chapters.map((_, index) => {
            const [s, e] = subtreeRange(levels, index);
            return e - s - 1;
        });
    }, [chapters]);

    // Partes recolhidas, pelo título (os índices mudam ao reordenar). shortcut: dois Títulos 1 com o mesmo nome recolhem juntos.
    const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
    const handleToggleCollapse = useCallback((title: string) => setCollapsed((prev) => {
        const next = new Set(prev);
        if (!next.delete(title)) next.add(title);
        return next;
    }), []);
    const isParent = (index: number) => chapters[index].level === 'h1' && childCounts[index] > 0;
    const parents = chapters.filter((_, i) => isParent(i)).map((c) => c.title);
    const allCollapsed = parents.length > 0 && parents.every((t) => collapsed.has(t));
    // A parte do capítulo aberto abre sozinha quando se muda de capítulo (ajuste durante o render, sem efeito).
    const [seenActive, setSeenActive] = useState<number | null>(null);
    if (seenActive !== activeChapterIndex && chapters.length > 0) {
        setSeenActive(activeChapterIndex);
        const owner = chapters.findIndex((c, i) => isParent(i) && i < activeChapterIndex && activeChapterIndex <= i + childCounts[i] && collapsed.has(c.title));
        if (owner >= 0) handleToggleCollapse(chapters[owner].title);
    }
    const [query, setQuery] = useState('');
    const [searching, setSearching] = useState(false);
    const closeSearch = () => { setSearching(false); setQuery(''); };
    const searchable = chapters.length > SEARCH_FROM;
    const needle = searchable && searching ? fold(query.trim()) : '';
    // A procurar, mostram-se as entradas que casam, mesmo dentro de partes recolhidas.
    const hidden = new Set<number>();
    chapters.forEach((c, i) => {
        if (needle) { if (!fold(stripHidden(c.title)).includes(needle)) hidden.add(i); return; }
        if (isParent(i) && collapsed.has(c.title)) for (let k = 1; k <= childCounts[i]; k++) hidden.add(i + k);
    });

    // Subtítulos (h2) e quebras escondidas não são capítulos; num livro só de h2 contam as entradas todas.
    const chapterCount = chapters.filter((c) => c.level === 'h1').length || chapters.length;

    return (
    <>
        <aside aria-label="Estrutura" data-structure={isSidebarOpen && !isFocusMode ? 'open' : undefined} className={`bg-surface rounded-2xl border border-border shadow-sm overflow-hidden sticky top-[calc(var(--wp-header-h,89px)_+_32px)] max-h-[calc(100vh-var(--wp-header-h,89px)-63px)] flex flex-col transition-opacity duration-300 ${
            isFocusMode ? 'w-0 opacity-0 -ml-8 pointer-events-none' : isSidebarOpen ? 'w-[330px] opacity-100 -mr-2 max-lg:fixed max-lg:left-4 max-lg:z-40 max-lg:shadow-xl' : 'w-0 opacity-0 -ml-8 pointer-events-none'
        }`}>
            <div className="px-6 h-[47px] shrink-0 border-b border-border bg-slate-50/50 flex items-center justify-between gap-2 whitespace-nowrap">
                {searchable && searching ? ( // o campo ocupa o lugar do título e da contagem
                    <input autoFocus type="search" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') closeSearch(); }}
                        placeholder="Procurar…" aria-label="Texto a procurar"
                        className="-ml-2 min-w-0 flex-1 h-8 rounded-lg border border-border bg-surface px-2 text-sm text-slate-700 outline-none focus:border-primary" />
                ) : (
                    <>
                        <span className="text-[11px] font-bold bg-slate-200 text-slate-700 px-1.5 py-0.5 rounded">
                            {chapterCount} {chapterCount === 1 ? 'Capítulo' : 'Capítulos'}
                        </span>
                    </>
                )}
                <span className="flex items-center gap-1 -mr-2">
                {searchable && (
                    <button type="button" onClick={() => (searching ? closeSearch() : setSearching(true))} title="Procurar" aria-label="Procurar na Estrutura" aria-expanded={searching}
                        className={`p-1.5 rounded-lg transition-all ${searching ? 'bg-slate-200 text-slate-800' : 'text-text-muted hover:text-slate-700 hover:bg-slate-100'}`}>
                        <Search size={18} />
                    </button>
                )}
                {parents.length > 0 && !needle && (
                    <button type="button" onClick={() => setCollapsed(new Set(allCollapsed ? [] : parents))}
                        title={allCollapsed ? 'Abrir todas as partes' : 'Recolher todas as partes'} aria-label={allCollapsed ? 'Abrir todas as partes' : 'Recolher todas as partes'}
                        className="p-1.5 rounded-lg text-text-muted hover:text-slate-700 hover:bg-slate-100 transition-all">
                        {allCollapsed ? <ChevronsUpDown size={18} /> : <ChevronsDownUp size={18} />}
                    </button>
                )}
                <button onClick={onToggleSidebar} title="Ocultar Estrutura" aria-label="Ocultar Estrutura" className="p-1.5 rounded-lg text-text-muted hover:text-slate-700 hover:bg-slate-100 transition-all">
                    <PanelLeftClose size={18} />
                </button>
                </span>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1 text-slate-600">
                <button
                    onClick={() => onSelectChapter(-1)}
                    className={`w-full text-left px-4 min-h-[40px] rounded-xl text-sm font-bold transition-all flex items-center gap-3 ${
                        activeChapterIndex === -1
                            ? 'bg-slate-200 text-slate-800 shadow-sm'
                            : 'hover:bg-slate-100'
                    }`}
                >
                    Documento Completo
                </button>

                <div className="pt-2 pb-1 px-3">
                    <div className="h-px bg-border w-full" />
                </div>

                {chapters.map((chapter, index) => {
                    if (hidden.has(index)) return null;
                    return (
                        <ChapterItem
                            key={index}
                            chapter={chapter}
                            index={index}
                            isActive={activeChapterIndex === index}
                            isDragging={dragIndex === index}
                            dropBefore={dragIndex !== null && overIndex === index && dragIndex !== index}
                            confirmingDelete={confirmDelete === index}
                            childCount={childCounts[index] ?? 0}
                            collapsed={!needle && isParent(index) ? collapsed.has(chapter.title) : null}
                            onToggleCollapse={handleToggleCollapse}
                            moveUp={chapterMoveTarget(chapters.map((c) => c.level), index, 'up')}
                            moveDown={chapterMoveTarget(chapters.map((c) => c.level), index, 'down')}
                            onMove={actions.reorder}
                            onSelectChapter={onSelectChapter}
                            onRequestEdit={handleRequestEdit}
                            onRequestDuplicate={handleRequestDuplicate}
                            onToggleHidden={handleToggleHidden}
                            onRequestDelete={handleRequestDelete}
                            onConfirmDelete={handleConfirmDelete}
                            onCancelDelete={handleCancelDelete}
                            onDragStart={handleDragStart}
                            onDragOverItem={handleDragOverItem}
                            onDropItem={handleDropItem}
                            onDragEnd={handleDragEnd}
                            readOnly={readOnly}
                        />
                    );
                })}
                {needle && hidden.size === chapters.length && <p className="px-4 py-2 text-sm text-text-muted">Nenhuma entrada encontrada.</p>}
                {!readOnly && !needle && chapters.length > 0 && (
                    <div
                        onDragOver={(e) => { e.preventDefault(); setOverIndex(chapters.length); }}
                        onDrop={(e) => { e.preventDefault(); handleDropItem(chapters.length); }}
                        className={`h-6 rounded-xl ${dragIndex !== null && overIndex === chapters.length ? 'border-t-2 border-slate-500' : ''}`}
                    />
                )}
            </div>
        </aside>

        <div className={`sticky top-[calc(var(--wp-header-h,89px)_+_32px)] z-10 transition-all duration-300 ${isFocusMode || isSidebarOpen ? 'hidden' : 'translate-x-[9px]'}`}>
            <button
                onClick={onToggleSidebar}
                className="w-8 h-[47px] rounded-full flex items-center justify-center text-text-muted hover:text-slate-700 transition-all"
                title="Mostrar Estrutura"
                aria-label="Mostrar Estrutura"
            >
                <PanelLeftOpen size={20} />
            </button>
        </div>

        {editing && (
            <EditTitleModal
                initialValue={editing.value}
                onConfirm={(value) => { actions.rename(editing.index, value); setEditing(null); }}
                onClose={() => setEditing(null)}
            />
        )}
    </>
    );
};

export const ChapterSidebar = React.memo(ChapterSidebarComponent);

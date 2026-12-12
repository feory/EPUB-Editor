import React, { useState, useCallback } from 'react';
import { ListTree, GripVertical, Check, Info, Plus, Edit2, Trash2, X, Copy } from 'lucide-react';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { ModalCloseButton } from '../../../components/ModalCloseButton';
import { UNTITLED_RE, type ChapterLevel } from '../../../utils/chapters';
import type { ChapterActions } from '../chapterActions';
import { useDialog } from '../../../hooks/useDialog';

interface Chapter {
    title: string;
    level: ChapterLevel;
}

interface TocModalProps {
    chapters: Chapter[];
    actions: ChapterActions;
    onClose: () => void;
}

const LEVEL_LABEL: Record<Chapter['level'], string> = { h1: 'Título 1', h2: 'Título 2', h3: 'Título 3', break: 'Quebra' };
const LEVEL_INDENT: Record<Chapter['level'], string> = { h1: '', h2: 'ml-6', h3: 'ml-10', break: '' };
const LEVEL_OPTIONS = Object.keys(LEVEL_LABEL) as Chapter['level'][];

const TocModalComponent: React.FC<TocModalProps> = ({ chapters, actions, onClose }) => {
    useBodyScrollLock();
    const dialogRef = useDialog(onClose);
    const [dragIndex, setDragIndex] = useState<number | null>(null);
    const [overIndex, setOverIndex] = useState<number | null>(null);
    const [editing, setEditing] = useState<{ index: number; value: string } | null>(null);
    const [confirmDelete, setConfirmDelete] = useState<number | null>(null);

    // Ler do closure (não dentro do updater de setState: o StrictMode corre-o 2× → toast duplo).
    const drop = useCallback((index: number) => {
        if (dragIndex !== null && dragIndex !== index) actions.reorder(dragIndex, index);
        setDragIndex(null);
        setOverIndex(null);
    }, [dragIndex, actions]);

    const commitEdit = useCallback(() => {
        if (editing) actions.rename(editing.index, editing.value);
        setEditing(null);
    }, [editing, actions]);

    const startEdit = useCallback((index: number, title: string) => {
        setEditing({ index, value: UNTITLED_RE.test(title) ? '' : title });
    }, []);

    return (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
            <div ref={dialogRef} className="relative bg-surface rounded-2xl shadow-2xl w-full max-w-2xl max-h-[80vh] overflow-hidden flex flex-col" onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between p-6 border-b border-border bg-slate-50/50">
                    <h2 className="text-xl font-bold text-slate-700 flex items-center gap-2">
                        <ListTree size={18} className="text-slate-500" />
                        Editor do Índice
                        <span className="group relative inline-flex cursor-help">
                            <Info size={15} className="text-slate-400" />
                            <span className="pointer-events-none absolute left-1/2 top-full mt-2 -translate-x-1/2 w-64 rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-xs font-normal normal-case tracking-normal text-slate-700 opacity-0 shadow-lg transition-opacity group-hover:opacity-100 z-50">
                                Arrasta para reordenar.
                            </span>
                        </span>
                    </h2>
                    <div className="flex items-center gap-1">
                        <button
                            onClick={actions.add}
                            title="Novo capítulo"
                            className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition-all"
                        >
                            <Plus size={18} />
                        </button>
                        <ModalCloseButton onClick={onClose} />
                    </div>
                </div>

                <div className="flex-1 overflow-y-auto p-3 space-y-1">
                    {chapters.map((chapter, index) => (
                        <div
                            key={index}
                            draggable={editing?.index !== index && confirmDelete !== index}
                            onDragStart={(e) => {
                                // Fundo sólido de card no ghost de arraste (o snapshot nativo preencheria a branco).
                                e.currentTarget.style.background = '#e2e8f0';
                                e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,.12)';
                                e.dataTransfer.effectAllowed = 'move';
                                setDragIndex(index);
                            }}
                            onDragOver={(e) => { e.preventDefault(); setOverIndex(index); }}
                            onDrop={(e) => { e.preventDefault(); drop(index); }}
                            onDragEnd={(e) => { e.currentTarget.style.background = ''; e.currentTarget.style.boxShadow = ''; setDragIndex(null); setOverIndex(null); }}
                            className={`flex items-center gap-2 rounded-xl px-2 py-2 transition-opacity ${
                                dragIndex !== null && overIndex === index && dragIndex !== index ? 'border-t-2 border-slate-500' : 'border-t-2 border-transparent'
                            } ${LEVEL_INDENT[chapter.level]} ${dragIndex === index ? 'opacity-40' : 'hover:bg-slate-50'}`}
                        >
                            <GripVertical size={15} className="shrink-0 text-slate-300 cursor-grab active:cursor-grabbing" />
                            <select aria-label="Nível"
                                value={chapter.level}
                                onChange={e => actions.changeLevel(index, e.target.value as Chapter['level'])}
                                title="Nível"
                                className="shrink-0 text-[11px] font-bold uppercase tracking-wide text-slate-500 bg-transparent border border-transparent hover:border-slate-200 rounded-lg px-1 h-6 w-[72px] cursor-pointer focus:outline-none focus:ring-2 focus:ring-slate-300"
                            >
                                {LEVEL_OPTIONS.map(l => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
                            </select>
                            {editing?.index === index ? (
                                <input aria-label="Título do capítulo"
                                    autoFocus
                                    value={editing.value}
                                    onChange={e => setEditing({ index, value: e.target.value })}
                                    onKeyDown={e => { if (e.key === 'Enter') commitEdit(); if (e.key === 'Escape') { e.preventDefault(); setEditing(null); } }}
                                    onBlur={commitEdit}
                                    className="flex-1 text-sm text-slate-700 bg-white border border-slate-300 rounded-lg px-2 h-8 focus:outline-none focus:ring-2 focus:ring-slate-300"
                                />
                            ) : (
                                <button
                                    onClick={() => startEdit(index, chapter.title)}
                                    className={`flex-1 text-left truncate text-sm ${chapter.level === 'h1' ? 'font-bold text-slate-700' : 'font-medium italic text-slate-600'}`}
                                    title="Renomear"
                                >
                                    {chapter.title}
                                </button>
                            )}
                            {editing?.index === index ? (
                                <button aria-label="Confirmar título" title="Confirmar título" onMouseDown={(e) => e.preventDefault()} onClick={commitEdit} className="shrink-0 w-7 h-7 flex items-center justify-center rounded-lg bg-slate-700 hover:bg-slate-800 text-white">
                                    <Check size={14} />
                                </button>
                            ) : confirmDelete === index ? (
                                <>
                                    <button
                                        onClick={() => { actions.remove(index); setConfirmDelete(null); }}
                                        title="Confirmar eliminação"
                                        className="shrink-0 w-6 h-6 flex items-center justify-center rounded-lg bg-rose-500 hover:bg-rose-600 text-white transition-colors"
                                    >
                                        <Check size={13} />
                                    </button>
                                    <button
                                        onClick={() => setConfirmDelete(null)}
                                        title="Cancelar"
                                        className="shrink-0 w-6 h-6 flex items-center justify-center rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-600 transition-colors"
                                    >
                                        <X size={13} />
                                    </button>
                                </>
                            ) : (
                                <>
                                    <button
                                        onClick={() => startEdit(index, chapter.title)}
                                        title="Editar título"
                                        className="shrink-0 w-6 h-6 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200 hover:text-slate-700 transition-all"
                                    >
                                        <Edit2 size={13} />
                                    </button>
                                    <button
                                        onClick={() => actions.duplicate(index)}
                                        title="Duplicar capítulo"
                                        className="shrink-0 w-6 h-6 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200 hover:text-slate-700 transition-all"
                                    >
                                        <Copy size={13} />
                                    </button>
                                    <button
                                        onClick={() => setConfirmDelete(index)}
                                        title="Eliminar capítulo"
                                        className="shrink-0 w-6 h-6 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200 hover:text-rose-600 transition-all"
                                    >
                                        <Trash2 size={13} />
                                    </button>
                                </>
                            )}
                        </div>
                    ))}
                    {chapters.length > 0 && (
                        <div
                            onDragOver={(e) => { e.preventDefault(); setOverIndex(chapters.length); }}
                            onDrop={(e) => { e.preventDefault(); drop(chapters.length); }}
                            className={`h-8 rounded-xl ${dragIndex !== null && overIndex === chapters.length ? 'border-t-2 border-slate-500' : ''}`}
                        />
                    )}
                    {chapters.length === 0 && <p className="p-6 text-center text-sm text-slate-500">Sem capítulos.</p>}
                </div>
            </div>
        </div>
    );
};

export const TocModal = React.memo(TocModalComponent);

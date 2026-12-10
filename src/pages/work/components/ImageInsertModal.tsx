import React, { useEffect, useState } from 'react';
import { Upload } from 'lucide-react';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { ModalCloseButton } from '../../../components/ModalCloseButton';
import { ebooksApi } from '../../../api/ebooks-api';
import { imageSrc } from '../../../utils/book-image';

// Inserir imagem (o "+", a grelha, o "/" e a barra): endereço, ficheiro novo ou uma da galeria do livro.
// Editar uma imagem que já existe continua no diálogo do TinyMCE.
export type ImageChoice = { kind: 'url'; src: string; alt: string } | { kind: 'file'; file: File; alt: string } | { kind: 'gallery'; id: string; alt: string };

type Tab = 'geral' | 'upload' | 'galeria';
const TABS: Array<[Tab, string]> = [['upload', 'Upload'], ['galeria', 'Galeria'], ['geral', 'Externo']];

export const ImageInsertModal: React.FC<{ isbn: string; onInsert: (choice: ImageChoice) => Promise<void>; onClose: () => void }> = ({ isbn, onInsert, onClose }) => {
    useBodyScrollLock();
    const [tab, setTab] = useState<Tab>('upload');
    const [url, setUrl] = useState('');
    const [file, setFile] = useState<File | null>(null);
    const [picked, setPicked] = useState<string | null>(null);
    const [alt, setAlt] = useState('');
    const [images, setImages] = useState<Array<{ id: string; filename: string }> | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        if (tab !== 'galeria' || images) return;
        ebooksApi.listImages(isbn)
            .then((r) => setImages(r.data.images.map(({ id, filename }) => ({ id, filename }))))
            .catch(() => { setImages([]); setError('Não foi possível ler a galeria.'); });
    }, [tab, images, isbn]);

    // Com o diálogo aberto os mini-menus do editor (.tox-pop) ficam desligados (index.css).
    useEffect(() => {
        document.body.classList.add('ps-image-modal');
        return () => document.body.classList.remove('ps-image-modal');
    }, []);

    useEffect(() => {
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', esc);
        return () => document.removeEventListener('keydown', esc);
    }, [onClose]);

    const choice: ImageChoice | null =
        tab === 'geral' ? (url.trim() ? { kind: 'url', src: url.trim(), alt } : null)
        : tab === 'upload' ? (file ? { kind: 'file', file, alt } : null)
        : picked ? { kind: 'gallery', id: picked, alt } : null;

    const insert = async () => {
        if (!choice || busy) return;
        setBusy(true); setError('');
        try { await onInsert(choice); onClose(); }
        catch { setError('Não foi possível inserir a imagem.'); setBusy(false); }
    };

    return (
        <div className="fixed inset-0 z-[1350] flex items-center justify-center p-4">{/* acima da .tox-tinymce-aux (1300): mini-menu e barras do editor ficam por trás */}
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
            <div role="dialog" aria-label="Inserir imagem" className={`relative bg-surface rounded-2xl shadow-2xl w-full ${tab === 'galeria' ? 'max-w-4xl' : 'max-w-2xl'} overflow-hidden flex flex-col transition-[max-width]`}>
                <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-slate-50/50">
                    <h2 className="text-lg font-bold text-slate-700">Inserir imagem</h2>
                    <ModalCloseButton onClick={onClose} />
                </div>
                <div className="flex min-h-[340px]">
                    <nav className="w-36 shrink-0 border-r border-border p-2 flex flex-col gap-0.5" role="tablist">
                        {TABS.map(([k, label]) => (
                            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => { setTab(k); setError(''); }}
                                className={`text-left px-3 py-2 rounded-lg text-sm ${tab === k ? 'bg-slate-100 font-semibold text-slate-800' : 'text-text-muted hover:bg-slate-50'}`}>{label}</button>
                        ))}
                    </nav>
                    <div className="flex-1 min-w-0 p-5 flex flex-col gap-4">
                        {tab === 'geral' && (
                            <label className="flex flex-col gap-1.5 text-sm font-medium text-text-main">
                                <span>Endereço da imagem</span>
                                <input autoFocus value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" onKeyDown={(e) => { if (e.key === 'Enter') void insert(); }}
                                    className="h-9 rounded-lg border border-border px-2 text-sm outline-none focus:border-primary" />
                            </label>
                        )}
                        {tab === 'upload' && (
                            <label onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f?.type.startsWith('image/')) setFile(f); }}
                                className="flex-1 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border text-sm text-text-muted cursor-pointer hover:bg-slate-50">
                                <Upload size={22} />
                                {file ? <span className="text-slate-700 font-medium">{file.name}</span> : <span>Arrasta uma imagem para aqui ou clica para escolher</span>}
                                <input type="file" accept="image/*" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                            </label>
                        )}
                        {tab === 'galeria' && (
                            images === null ? <p className="text-sm text-text-muted">A carregar…</p>
                            : images.length === 0 ? <p className="text-sm text-text-muted">O livro ainda não tem imagens.</p>
                            : (
                                <div className="grid grid-cols-4 gap-2 overflow-y-auto max-h-[60vh] pr-1">
                                    {images.map(({ id, filename }) => (
                                        <button key={id} type="button" title={filename} aria-pressed={picked === id} onClick={() => setPicked(id)} onDoubleClick={() => { setPicked(id); void insert(); }}
                                            className={`flex flex-col gap-1 p-1 rounded-lg border-2 ${picked === id ? 'border-slate-700' : 'border-transparent hover:border-slate-200'}`}>
                                            <img src={`${imageSrc(isbn, id)}?thumbnail=true`} alt="" loading="lazy" className="w-full aspect-square object-contain bg-slate-50 rounded" />
                                            <span className="text-[11px] text-text-muted truncate">{filename}</span>
                                        </button>
                                    ))}
                                </div>
                            )
                        )}
                        <label className="flex flex-col gap-1.5 text-sm font-medium text-text-main mt-auto">
                            <span>Texto alternativo</span>
                            <input value={alt} onChange={(e) => setAlt(e.target.value)} placeholder="Descreve a imagem (acessibilidade)"
                                className="h-9 rounded-lg border border-border px-2 text-sm outline-none focus:border-primary" />
                        </label>
                        {error && <p className="text-xs text-rose-600">{error}</p>}
                    </div>
                </div>
                <div className="flex justify-end gap-2 px-6 py-4 border-t border-border">
                    <button type="button" onClick={onClose} className="h-9 px-4 rounded-lg border border-border text-sm hover:bg-slate-50">Cancelar</button>
                    <button type="button" onClick={() => void insert()} disabled={!choice || busy}
                        className="h-9 px-4 rounded-lg bg-slate-700 text-white text-sm hover:bg-slate-800 disabled:opacity-40">{busy ? 'A inserir…' : 'Inserir'}</button>
                </div>
            </div>
        </div>
    );
};

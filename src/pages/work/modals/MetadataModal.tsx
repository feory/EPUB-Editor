import React, { useState } from 'react';
import { Save } from 'lucide-react';
import type { Ebook } from '../../../api/ebooks-api';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { ModalCloseButton } from '../../../components/ModalCloseButton';
import { useDialog } from '../../../hooks/useDialog';

interface MetadataModalProps {
    ebook: Ebook;
    onClose: () => void;
    onSave: (data: Partial<Ebook>) => void;
    /** No editor: mudar o E-ISBN muda o endereço do livro e as gravações seguintes falhavam. */
    lockIsbn?: boolean;
}

const MetadataModalComponent: React.FC<MetadataModalProps> = ({ ebook, onClose, onSave, lockIsbn = false }) => {
    useBodyScrollLock();
    const dialogRef = useDialog(onClose);
    const [formData, setFormData] = useState({
        title: ebook.title || '',
        author: ebook.author || '',
        description: ebook.description || '',
        publisher: ebook.publisher || '',
        language: ebook.language || 'pt',
        subjects: ebook.subjects || '', // sem campo no formulário, mas o servidor grava todas as colunas: omitido = apagado
        pub_date: ebook.pub_date || new Date().toISOString().split('T')[0],
        physical_isbn: ebook.physical_isbn || '',
        ebook_isbn: ebook.ebook_isbn || '',
    });

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
        setFormData(prev => ({ ...prev, [e.target.name]: e.target.value }));
    };

    return (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose}></div>
            <div ref={dialogRef} className="relative bg-surface rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden animate-in fade-in zoom-in duration-200 flex flex-col h-[80vh]" onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between p-6 border-b border-border bg-slate-50/50">
                    <h2 className="text-xl font-bold text-slate-700 flex items-center gap-2">
                        Informações do Livro
                    </h2>
                    <div className="flex items-center gap-1">
                        <button
                            onClick={() => onSave(formData)}
                            title="Guardar Metadados"
                            className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-500 hover:text-slate-700 transition-all"
                        >
                            <Save size={20} />
                        </button>
                        <ModalCloseButton onClick={onClose} />
                    </div>
                </div>

                <div className="overflow-y-auto overscroll-none p-8 space-y-6">
                    <div className="grid grid-cols-2 gap-6">
                        <div className="space-y-1.5">
                            <label htmlFor="meta-isbn-livro-fisico" className="text-xs font-black text-text-muted uppercase tracking-wider ml-1">ISBN Livro Físico</label>
                            <input id="meta-isbn-livro-fisico" name="physical_isbn" value={formData.physical_isbn} onChange={handleChange} placeholder="978-972-..." className="w-full px-4 py-2 rounded-xl border border-border focus:border-primary outline-none transition-all" />
                        </div>
                        <div className="space-y-1.5">
                            <label htmlFor="meta-e-isbn" className="text-xs font-black text-text-muted uppercase tracking-wider ml-1">E-ISBN</label>
                            <input id="meta-e-isbn" name="ebook_isbn" value={formData.ebook_isbn} onChange={handleChange} readOnly={lockIsbn} aria-describedby={lockIsbn ? 'meta-e-isbn-nota' : undefined} placeholder="978-972-..." className="w-full px-4 py-2 rounded-xl border border-border focus:border-primary outline-none transition-all read-only:bg-slate-100 read-only:text-text-muted" />
                            {lockIsbn && <p id="meta-e-isbn-nota" className="text-xs text-text-muted ml-1">Muda-se na página inicial.</p>}
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-6">
                        <div className="space-y-1.5">
                            <label htmlFor="meta-titulo" className="text-xs font-black text-text-muted uppercase tracking-wider ml-1">Título</label>
                            <input id="meta-titulo" name="title" value={formData.title} onChange={handleChange} className="w-full px-4 py-2 rounded-xl border border-border focus:border-primary outline-none transition-all" />
                        </div>
                        <div className="space-y-1.5">
                            <label htmlFor="meta-autor" className="text-xs font-black text-text-muted uppercase tracking-wider ml-1">Autor</label>
                            <input id="meta-autor" name="author" value={formData.author} onChange={handleChange} className="w-full px-4 py-2 rounded-xl border border-border focus:border-primary outline-none transition-all" />
                        </div>
                    </div>

                    <div className="space-y-1.5">
                        <label htmlFor="meta-sinopse-descricao" className="text-xs font-black text-text-muted uppercase tracking-wider ml-1">Sinopse / Descrição</label>
                        <textarea id="meta-sinopse-descricao" name="description" value={formData.description} onChange={handleChange} rows={3} className="w-full px-4 py-2 rounded-xl border border-border focus:border-primary outline-none transition-all resize-none" />
                    </div>

                    <div className="grid grid-cols-3 gap-6">
                        <div className="space-y-1.5">
                            <label htmlFor="meta-editora" className="text-xs font-black text-text-muted uppercase tracking-wider ml-1">Editora</label>
                            <select id="meta-editora" name="publisher" value={formData.publisher} onChange={handleChange} className="w-full px-4 py-2 rounded-xl border border-border focus:border-primary outline-none transition-all bg-white">
                                <option value="">Selecionar editora…</option>
                                <option value="Almedina">Almedina</option>
                                <option value="Actual Editora">Actual Editora</option>
                                <option value="Edições 70">Edições 70</option>
                                <option value="Minotauro">Minotauro</option>
                            </select>
                        </div>
                        <div className="space-y-1.5">
                            <label htmlFor="meta-data-de-publicacao" className="text-xs font-black text-text-muted uppercase tracking-wider ml-1">Data de Publicação</label>
                            <input id="meta-data-de-publicacao" type="date" name="pub_date" value={formData.pub_date} onChange={handleChange} className="w-full px-4 py-2 rounded-xl border border-border focus:border-primary outline-none transition-all" />
                        </div>
                        <div className="space-y-1.5">
                            <label htmlFor="meta-idioma" className="text-xs font-black text-text-muted uppercase tracking-wider ml-1">Idioma</label>
                            <select id="meta-idioma" name="language" value={formData.language} onChange={handleChange} className="w-full px-4 py-2 rounded-xl border border-border focus:border-primary outline-none transition-all bg-white">
                                <option value="pt">Português</option>
                                <option value="en">Inglês</option>
                                <option value="es">Espanhol</option>
                                <option value="fr">Francês</option>
                            </select>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export const MetadataModal = React.memo(MetadataModalComponent);

import React from 'react';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { useDialog } from '../../../hooks/useDialog';
import { ModalCloseButton } from '../../../components/ModalCloseButton';

interface Props {
    notes: number;
    links: number;
    onReview: () => void;
    onExport: () => void;
    onClose: () => void;
}

export const ExportWarningModal: React.FC<Props> = ({ notes, links, onReview, onExport, onClose }) => {
    useBodyScrollLock();
    const dialogRef = useDialog(onClose);
    return (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
            <div ref={dialogRef} className="relative bg-surface rounded-2xl shadow-2xl w-full max-w-md p-6 flex flex-col gap-4 animate-in fade-in zoom-in duration-200">
                <div className="flex items-center justify-between gap-3">
                    <h2 className="text-xl font-bold text-slate-700">O livro tem problemas por resolver</h2>
                    <ModalCloseButton onClick={onClose} />
                </div>
                <ul className="text-sm text-slate-700 list-disc pl-5">
                    {notes > 0 && <li>{notes} em notas de rodapé</li>}
                    {links > 0 && <li>{links} em ligações</li>}
                </ul>
                <div className="flex gap-3">
                    <button type="button" onClick={onExport} className="flex-1 py-3 border border-border text-slate-700 rounded-xl font-bold hover:bg-slate-100">Exportar mesmo assim</button>
                    <button type="button" onClick={onReview} className="flex-1 py-3 bg-slate-700 hover:bg-slate-800 text-white rounded-xl font-bold shadow-md">Ver problemas</button>
                </div>
            </div>
        </div>
    );
};

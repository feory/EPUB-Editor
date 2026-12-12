import React from 'react';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { useDialog } from '../../../hooks/useDialog';
import { ModalCloseButton } from '../../../components/ModalCloseButton';

export interface Confirmation {
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
}

/** Confirmar antes de uma ação que substitui texto. */
export const ConfirmModal: React.FC<Confirmation & { onClose: () => void }> = ({ title, message, confirmLabel, onConfirm, onClose }) => {
    useBodyScrollLock();
    const dialogRef = useDialog(onClose);
    return (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
            <div ref={dialogRef} className="relative bg-surface rounded-2xl shadow-2xl w-full max-w-md p-6 flex flex-col gap-4 animate-in fade-in zoom-in duration-200">
                <div className="flex items-center justify-between gap-3">
                    <h2 className="text-xl font-bold text-slate-700">{title}</h2>
                    <ModalCloseButton onClick={onClose} />
                </div>
                <p className="text-sm text-slate-700">{message}</p>
                <div className="flex gap-3">
                    <button type="button" onClick={onClose} className="flex-1 py-3 border border-border text-slate-700 rounded-xl font-bold hover:bg-slate-100">Cancelar</button>
                    <button type="button" onClick={() => { onClose(); onConfirm(); }} className="flex-1 py-3 bg-slate-700 hover:bg-slate-800 text-white rounded-xl font-bold shadow-md">{confirmLabel}</button>
                </div>
            </div>
        </div>
    );
};

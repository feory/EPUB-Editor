import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Loader2, Sparkles, X } from 'lucide-react';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { imageSrc } from '../../../utils/book-image';
import { isDirty, isPending, type useAltReview } from '../ai/useAltReview';

type Alt = ReturnType<typeof useAltReview>;

const BTN = 'inline-flex items-center gap-1.5 px-3 h-8 rounded-lg text-xs font-bold disabled:opacity-50';
const MAX_ALT = 125; // acima disto os leitores de ecrã começam a cansar: só avisa, não impede

/** A imagem em grande (clicar fora, Esc ou × fecham). */
const Zoom: React.FC<{ src: string; onClose: () => void }> = ({ src, onClose }) => {
    useBodyScrollLock();
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose]);
    return createPortal(
        <div className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-8" onClick={onClose}>
            <button onClick={onClose} aria-label="Fechar" className="absolute top-4 right-4 p-3 bg-white/10 hover:bg-white/20 rounded-full text-white"><X size={24} /></button>
            <img src={src} alt="" onClick={(e) => e.stopPropagation()} className="max-w-full max-h-full object-contain rounded-lg shadow-2xl" />
        </div>, document.body);
};

/** Todas as imagens do livro com o texto alternativo, editável. A IA preenche as que faltam; "Guardar" grava as alterações. */
export const AltReview: React.FC<{ isbn: string; alt: Alt; readOnly: boolean }> = ({ isbn, alt, readOnly }) => {
    const [onlyPending, setOnlyPending] = useState(false);
    const [zoomId, setZoomId] = useState<string | null>(null);
    const shown = onlyPending ? alt.items.filter(isPending) : alt.items;

    if (alt.phase === 'confirm') {
        const n = alt.generateCount;
        return (
            <div className="p-5 flex flex-col gap-3 text-sm">
                <p>Gerar o texto de <b>{n}</b> {n === 1 ? 'imagem sem texto alternativo' : 'imagens sem texto alternativo'}.</p>
                <div className="flex gap-2">
                    <button onClick={() => void alt.generate()} className={`${BTN} bg-primary hover:bg-primary-hover text-white`}>Enviar e gerar</button>
                    <button onClick={alt.cancelConfirm} className={`${BTN} bg-slate-100 hover:bg-slate-200 text-slate-600`}>Cancelar</button>
                </div>
            </div>
        );
    }
    if (alt.items.length === 0) return <p className="p-5 text-sm text-text-muted">Este livro não tem imagens.</p>;

    return (
        <>
        <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-3 text-sm [&>*]:shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p><b>{alt.items.length}</b> {alt.items.length === 1 ? 'imagem' : 'imagens'} · <span className={alt.pendingCount ? 'font-bold' : 'text-text-muted'}>{alt.pendingCount} sem texto</span></p>
                <label className="inline-flex items-center gap-1.5 text-xs text-text-muted"><input type="checkbox" checked={onlyPending} onChange={(e) => setOnlyPending(e.target.checked)} />Só as sem texto</label>
            </div>
            <div className="flex flex-wrap gap-2">
                {alt.phase === 'running' && (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 border border-border px-3 py-2">
                    <p className="flex items-center gap-2"><Loader2 size={14} className="animate-spin" />A gerar… {alt.done} de {alt.generateCount}</p>
                    <button onClick={alt.cancel} className={`${BTN} bg-slate-100 hover:bg-slate-200 text-slate-600`}>Parar</button>
                </div>
            )}
            {alt.generateCount > 0 && alt.phase !== 'running' && (
                    <button onClick={() => alt.askGenerate()} disabled={readOnly || alt.phase !== 'idle'} className={`${BTN} bg-slate-100 hover:bg-slate-200 text-slate-700`}><Sparkles size={14} />Gerar com IA</button>
                )}
            </div>
            {alt.message && <p className={alt.message.startsWith('Não') ? 'text-rose-600' : 'text-emerald-700'}>{alt.message}</p>}

            <ul className="flex flex-col gap-3">
                {shown.map((it) => {
                    const dirty = isDirty(it);
                    return (
                        <li key={it.id} className={`rounded-xl border p-3 flex gap-3 ${dirty ? 'border-emerald-300 bg-emerald-50/40' : isPending(it) ? 'border-dashed border-slate-400' : 'border-border'}`}>
                            <button type="button" onClick={() => setZoomId(it.id)} aria-label="Ver imagem em grande" title="Ver em grande" className="shrink-0 cursor-zoom-in">
                                <img src={`${imageSrc(isbn, it.id)}?thumbnail=true`} alt="" loading="lazy" className="w-20 h-20 object-contain rounded bg-slate-100" />
                            </button>
                            <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                                <p className="text-[11px] text-text-muted truncate">
                                    {it.chapter} · {it.count > 1 ? `${it.count} usos` : '1 uso'}
                                    {isPending(it) && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-800 text-white font-semibold">sem texto</span>}
                                    {dirty && <span className="ml-1.5 text-emerald-700 font-semibold">alterada</span>}
                                </p>
                                <textarea rows={2} aria-label="Texto alternativo" value={it.draftDecorative ? '' : it.draftAlt} disabled={it.draftDecorative} readOnly={readOnly}
                                    placeholder={it.draftDecorative ? 'Decorativa (sem texto)' : 'Descreve a imagem para leitores de ecrã'}
                                    onChange={(e) => alt.patch(it.id, { draftAlt: e.target.value })}
                                    className="w-full resize-none rounded-lg border border-border bg-white px-2 py-1.5 text-xs outline-none focus:border-slate-400 disabled:bg-slate-50" />
                                {it.error && <p className="text-xs text-rose-600">{it.error}</p>}
                                {it.mixed && <p className="text-[11px] text-text-muted">Os usos têm textos diferentes; guardar uniformiza-os.</p>}
                                <div className="flex items-center justify-between gap-2 text-xs">
                                    <button type="button" onClick={() => void alt.generateOne(it.id)} disabled={readOnly || alt.busyIds.includes(it.id) || alt.phase !== 'idle'}
                                        title="Envia esta imagem e o texto à volta ao fornecedor de IA"
                                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 disabled:opacity-50">
                                        {alt.busyIds.includes(it.id) ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}Gerar
                                    </button>
                                    <label className="inline-flex items-center gap-1"><input type="checkbox" checked={it.draftDecorative} disabled={readOnly} onChange={(e) => alt.patch(it.id, { draftDecorative: e.target.checked })} />Decorativa</label>
                                    {!it.draftDecorative && <span className={it.draftAlt.length > MAX_ALT ? 'text-rose-600' : 'text-text-muted'}>{it.draftAlt.length}/{MAX_ALT}</span>}
                                </div>
                            </div>
                        </li>
                    );
                })}
            </ul>

            {zoomId && <Zoom src={imageSrc(isbn, zoomId)} onClose={() => setZoomId(null)} />}
        </div>

        {alt.dirtyCount > 0 && (
            <div className="shrink-0 px-5 py-3 bg-slate-50 border-t border-border flex items-center gap-2 text-xs">
                <button onClick={alt.discard} disabled={alt.phase === 'saving'} className={`${BTN} hover:bg-slate-200 text-slate-600`}>Descartar</button>
                <button onClick={() => void alt.save()} disabled={alt.phase !== 'idle' || readOnly} title={readOnly ? 'Modo leitura — outro utilizador está a editar' : undefined}
                    className={`${BTN} bg-primary hover:bg-primary-hover text-white`}><Check size={14} />Guardar</button>
                <span className="text-text-muted">{alt.dirtyCount} {alt.dirtyCount === 1 ? 'alteração' : 'alterações'} por guardar</span>
            </div>
        )}
        </>
    );
};

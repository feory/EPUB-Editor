import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { X, Send, Trash2, Paperclip, Check, AlertTriangle, Download } from 'lucide-react';
import { ebooksApi } from '../../api/ebooks-api';
import { createIndesignAssistant } from './assistant';
import { browserIndesignApi } from './browserApi';
import type { AltSuggestion } from './tools';

// O painel não é markdown: só se desenham **negrito** e `código` (as listas numeradas já leem bem em texto).
const bold = (text: string) => text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((part, i) =>
    part.startsWith('**') && part.length > 4 ? <strong key={i}>{part.slice(2, -2)}</strong>
        : part.startsWith('`') && part.length > 2 ? <code key={i}>{part.slice(1, -1)}</code> : part);

const MAX_ALT = 300; // como na revisão do skill; o aviso é aos 125

/** Revisão dos textos alternativos sugeridos: editar, marcar como decorativa, aprovar. Só o aprovado segue. */
const AltReviewList: React.FC<{ suggestions: AltSuggestion[]; disabled: boolean; onApprove: (approved: AltSuggestion[]) => void }> = ({ suggestions, disabled, onApprove }) => {
    const [rows, setRows] = useState(() => suggestions.map((s) => ({ ...s, approved: !s.error })));
    const edit = (i: number, patch: Partial<(typeof rows)[number]>) => setRows((all) => all.map((r, k) => (k === i ? { ...r, ...patch } : r)));
    const approved = rows.filter((r) => r.approved && (r.decorative || r.alt.trim()));
    return (
        <div className="rounded-xl border border-border p-3 flex flex-col gap-3">
            <p className="font-bold text-slate-700">Texto alternativo: {suggestions.length} {suggestions.length === 1 ? 'imagem' : 'imagens'}</p>
            {rows.map((r, i) => (
                <div key={r.path} className="flex gap-3 text-xs">
                    <img src={r.url} alt="" className="w-20 h-20 object-contain shrink-0 rounded border border-border bg-slate-50" />
                    <div className="flex-1 min-w-0 flex flex-col gap-1">
                        <p className="font-semibold text-slate-700 truncate" title={r.path}>{r.path}</p>
                        {r.chapter && <p className="text-text-muted truncate">{r.chapter}</p>}
                        {r.error && <p className="text-rose-600">{r.error}</p>}
                        <textarea aria-label={`Texto alternativo de ${r.path}`} value={r.alt} maxLength={MAX_ALT} rows={2} disabled={disabled || r.decorative}
                            onChange={(e) => edit(i, { alt: e.target.value })}
                            className="w-full resize-y rounded border border-border px-2 py-1 outline-none focus:border-slate-400 disabled:bg-slate-50" />
                        {r.alt.length > 125 && <p className="text-amber-700">{r.alt.length} caracteres (recomendado até 125)</p>}
                        <div className="flex gap-3">
                            <label className="flex items-center gap-1"><input type="checkbox" checked={r.decorative} disabled={disabled} onChange={(e) => edit(i, { decorative: e.target.checked })} />Decorativa</label>
                            <label className="flex items-center gap-1 font-semibold"><input type="checkbox" checked={r.approved} disabled={disabled} onChange={(e) => edit(i, { approved: e.target.checked })} />Aprovar</label>
                        </div>
                    </div>
                </div>
            ))}
            <button onClick={() => onApprove(approved)} disabled={disabled}
                className="self-start inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50">
                <Check size={14} />Guardar {approved.length} {approved.length === 1 ? 'aprovada' : 'aprovadas'}
            </button>
        </div>
    );
};

const ICON = 'p-1.5 hover:bg-slate-100 rounded-lg text-slate-500 hover:text-text-main transition-all';

/** O assistente da página inicial: responde a qualquer pergunta; com um .epub anexado (📎) faz a Importação InDesign a pedido. */
export const IndesignAssistantPanel: React.FC<{ importing: boolean; onImport: (file: File) => void; onClose: () => void }> = ({ importing, onImport, onClose }) => {
    const [ai] = useState(() => createIndesignAssistant({ chat: async (messages, signal) => (await ebooksApi.aiIndesignChat(messages, signal)).data, api: browserIndesignApi }));
    const state = useSyncExternalStore(ai.subscribe, ai.state);
    useEffect(() => ai.reset, [ai]); // ao fechar: cancela o pedido em curso e liberta as imagens
    const [text, setText] = useState('');
    const fileRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    useEffect(() => { const el = listRef.current; if (el) el.scrollTop = el.scrollHeight; }, [state.lines, state.alts, state.converted, state.cleanPlan, state.choices, state.busy, state.error]);

    const load = async (file: File | undefined) => {
        if (!file) return;
        if (/\.epub$/i.test(file.name)) ai.attach(file, new Uint8Array(await file.arrayBuffer()));
        else if (file.type.startsWith('image/')) ai.attachImage(file, new Uint8Array(await file.arrayBuffer()));
    };
    const submit = () => { const sent = text; if (sent.trim()) { void ai.send(sent).then((ok) => { if (!ok) setText((now) => now || sent); }); setText(''); } };
    const importNow = () => { const file = ai.convertedFile(); if (file) onImport(file); };
    const download = () => {
        const file = ai.convertedFile();
        if (!file) return;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(file);
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 0);
    };
    const blocked = !!state.converted?.problems.length;

    return (
        <aside aria-label="Bruno" className="fixed right-6 bottom-6 w-[460px] max-w-[calc(100vw-3rem)] h-[680px] max-h-[calc(100vh-6rem)] bg-surface rounded-2xl border border-border shadow-2xl overflow-hidden flex flex-col z-50"
            onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (!state.busy) void load(e.dataTransfer.files[0]); }}>
            <div className="flex items-center justify-between px-5 py-3 border-b border-border">
                <span className="text-sm font-bold text-slate-700 truncate">Bruno{state.fileName && <span className="font-normal text-text-muted"> · 📎 {state.fileName}</span>}</span>
                <div className="flex gap-1">
                    <button onClick={ai.reset} title="Nova conversa" aria-label="Nova conversa" className={ICON}><Trash2 size={16} /></button>
                    <button onClick={onClose} aria-label="Fechar" className={ICON}><X size={16} /></button>
                </div>
            </div>
            <input type="file" accept=".epub,image/*" hidden ref={fileRef} onChange={(e) => { void load(e.target.files?.[0]); e.target.value = ''; }} />

            <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-3 text-sm">
                {state.lines.length === 0 && <p className="text-text-muted">O que posso ajudar?</p>}
                {state.lines.map((l, i) => (
                    <div key={i} className={l.role === 'user' ? 'self-end max-w-[85%] rounded-xl bg-slate-700 text-white px-3 py-2 whitespace-pre-wrap' : 'self-start max-w-[90%] rounded-xl bg-slate-100 text-slate-800 px-3 py-2 whitespace-pre-wrap'}>{l.role === 'user' ? l.text : bold(l.text)}</div>
                ))}
                {state.busy && <p className="text-text-muted flex items-center gap-2">{state.step || 'A trabalhar…'} <button onClick={ai.stop} className="px-2 h-6 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold">Parar</button></p>}
                {state.error && <p className="text-rose-600">{state.error}</p>}
                {!state.busy && state.choices.length > 0 && (
                    <div className="flex flex-col gap-2">
                        <p className="text-text-muted">O que queres fazer com o EPUB?</p>
                        <div className="flex flex-wrap gap-2">
                            {state.choices.map((c) => (
                                <button key={c.label} onClick={() => void ai.choose(c)}
                                    className="px-3 h-8 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold">{c.label}</button>
                            ))}
                        </div>
                    </div>
                )}

                {state.cleanPlan && !state.busy && (
                    <div className="rounded-xl border border-border p-3 flex flex-col gap-2">
                        <p className="font-bold text-slate-700">Optimização proposta</p>
                        <ul className="text-xs text-slate-600 list-disc pl-5">{state.cleanPlan.plan.map((l, i) => <li key={i}>{l}</li>)}</ul>
                        <p className="text-xs text-text-muted">Nada foi alterado. Para mudar alguma coisa, escreve ao Bruno.</p>
                        <button onClick={ai.approveClean}
                            className="self-start inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold">
                            <Check size={14} />Aprovar e optimizar
                        </button>
                    </div>
                )}

                {state.alts && <AltReviewList key={state.alts[0]?.url} suggestions={state.alts} disabled={state.busy} onApprove={ai.approveAlts} />}

                {state.converted && !state.busy && (
                    <div className={`rounded-xl border p-3 flex flex-col gap-2 ${blocked ? 'border-rose-300' : 'border-border'}`}>
                        {blocked ? <>
                            <p className="font-bold text-rose-700 flex items-center gap-1.5"><AlertTriangle size={15} />A verificação encontrou conteúdo perdido</p>
                            <ul className="text-xs text-rose-700 list-disc pl-5">{state.converted.problems.map((p, i) => <li key={i}>{p.message}</li>)}</ul>
                        </> : <p className="font-bold text-slate-700">{{ clean: 'EPUB optimizado e verificado', adapt: 'EPUB adaptado ao editor e verificado', fix: 'EPUB corrigido', alt: 'EPUB com o texto alternativo', notes: 'EPUB com as notas movidas' }[state.converted.kind]}</p>}
                        {state.converted.warnings.length > 0 && <ul className="text-xs text-slate-600 list-disc pl-5">{state.converted.warnings.map((w, i) => <li key={i}>{w.message}</li>)}</ul>}
                        <div className="flex gap-2">
                            {state.converted.kind === 'adapt' && (
                                <button onClick={importNow} disabled={importing}
                                    className={`inline-flex items-center gap-1.5 px-3 h-8 rounded-lg text-white text-xs font-bold disabled:opacity-50 ${blocked ? 'bg-rose-600 hover:bg-rose-700' : 'bg-emerald-600 hover:bg-emerald-700'}`}>
                                    <Check size={14} />{importing ? 'A importar…' : blocked ? 'Importar mesmo assim' : 'Importar'}
                                </button>
                            )}
                            <button onClick={download}
                                className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold">
                                <Download size={14} />{blocked ? 'Descarregar mesmo assim' : 'Descarregar'}
                            </button>
                        </div>
                    </div>
                )}
            </div>

            <div className="p-3 border-t border-border flex gap-2">
                <textarea aria-label="Mensagem para o Bruno" value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder={state.fileName ? 'O que queres fazer com o EPUB?' : 'Pergunta ao Bruno…'}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }}
                    className="flex-1 max-h-36 resize-none rounded-lg border border-border px-3 py-2 text-sm outline-none focus:border-slate-400" />
                <button onClick={() => fileRef.current?.click()} disabled={state.busy} title="Anexar EPUB ou imagem" aria-label="Anexar EPUB ou imagem"
                    className="shrink-0 w-11 flex items-center justify-center rounded-lg border border-border bg-white hover:bg-slate-50 text-slate-600 disabled:opacity-50"><Paperclip size={15} /></button>
                <button onClick={submit} disabled={state.busy || !text.trim()} aria-label="Enviar" className="shrink-0 w-11 flex items-center justify-center rounded-lg bg-slate-700 hover:bg-slate-800 text-white disabled:opacity-50"><Send size={15} /></button>
            </div>
        </aside>
    );
};

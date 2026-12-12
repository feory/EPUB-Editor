import React, { useMemo, useState } from 'react';
import { AlertTriangle, FileUp, Info, Loader2, WrapText } from 'lucide-react';
import { OWN_STYLE, type BookMap, type LineBreakSummary } from '../services/indesign/commands';
import type { Endnotes } from '../services/indesign/endnotes';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { ModalCloseButton } from '../components/ModalCloseButton';
import { MANY_CHAPTERS } from '../../shared/indesign-rules.js';
import { useDialog } from '../hooks/useDialog';

interface IndesignImportModalProps {
    fileName: string;
    map: BookMap;
    lineBreaks: LineBreakSummary[];   // <br/> do paginador por tipo — o utilizador decide se junta
    endnotes: Endnotes | null;        // notas no fim do livro — o utilizador decide se vão para os capítulos
    pending: boolean;
    onConfirm: (map: BookMap, force: boolean, joinLineBreaks: boolean, moveEndnotes: boolean) => void;   // force = importar mesmo com erros na verificação
    onClose: () => void;
}

// Alvos do mapa (ver src/services/indesign/translate.ts). "" = automático pelo CSS original.
const PARAGRAPH_OPTIONS: { value: string; label: string }[] = [
    { value: '', label: 'Automático' },
    { value: OWN_STYLE, label: 'Estilo próprio (igual ao original)' },
    { value: 'h1', label: 'Capítulo (h1)' },
    { value: 'h2', label: 'Sub-capítulo (h2)' },
    { value: 'h3', label: 'Subtítulo (h3)' },
    { value: 'p-legendas', label: 'Legenda' },
    { value: 'p-quote', label: 'Citação' },
    { value: 'alinea', label: 'Alínea' },
    { value: 'p-small', label: 'Pequeno' },
    { value: 'p-bold', label: 'Parágrafo a negrito' },
    { value: '__remove__', label: 'Remover (apaga o texto)' },
];
const SPAN_OPTIONS: { value: string; label: string }[] = [
    { value: '', label: 'Sem formatação' },
    { value: 'i', label: 'Itálico' },
    { value: 'b', label: 'Negrito' },
    { value: 'b i', label: 'Negrito + itálico' },
    { value: 'u', label: 'Sublinhado' },
    { value: 'sup', label: 'Elevado' },
    { value: 'sub', label: 'Inferior' },
    { value: 'small-caps', label: 'Versaletes' },
    { value: 'drop-cap', label: 'Capitular' },
    { value: '__remove__', label: 'Remover (apaga o texto)' },
];

// Casos que pedem confirmação humana (no skill, são as perguntas ao utilizador).
function doubtOf(key: string, target: string, count: number): string {
    if (target.split(/\s+/).includes('__remove__')) return 'Remove o elemento e o texto — confirmar.';
    if (key.startsWith('p.') && /\bh[12]\b/.test(target) && count >= MANY_CHAPTERS) {
        return `${count} capítulos com este estilo — são mesmo capítulos ou subtítulos (h3)?`;
    }
    return '';
}

const IndesignImportModalComponent: React.FC<IndesignImportModalProps> = ({ fileName, map, lineBreaks, endnotes, pending, onConfirm, onClose }) => {
    useBodyScrollLock();
    const dialogRef = useDialog(() => { if (!pending) onClose(); });
    const [targets, setTargets] = useState<Record<string, string>>(
        () => Object.fromEntries(Object.entries(map.classes).map(([k, e]) => [k, e.target])),
    );
    const rows = useMemo(() => {
        const all = Object.entries(map.classes).map(([key, e]) => ({ key, e, doubt: doubtOf(key, targets[key] ?? e.target, e.count ?? 0) }));
        return [...all.filter(r => r.doubt), ...all.filter(r => !r.doubt)]; // dúvidas no topo
    }, [map, targets]);
    const doubts = rows.filter(r => r.doubt).length;
    const [force, setForce] = useState(false);
    const [joinBreaks, setJoinBreaks] = useState(false); // nunca por omissão: perguntar sempre
    const [moveNotes, setMoveNotes] = useState(false); // nunca por omissão: perguntar sempre
    const breakTotal = lineBreaks.reduce((n, l) => n + l.count, 0);

    const confirm = () => onConfirm({
        classes: Object.fromEntries(Object.entries(map.classes).map(([k, e]) => {
            const target = targets[k] ?? e.target;
            return [k, target === e.target ? e : { ...e, target, origem: 'revisto' }];
        })),
    }, force, joinBreaks, moveNotes);

    return (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={pending ? undefined : onClose}></div>
            <div ref={dialogRef} className="relative bg-surface rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                <div className="p-6 border-b border-border flex items-center justify-between">
                    <h2 className="text-xl font-bold text-slate-700 flex items-center gap-2">
                        <FileUp size={20} />
                        Importação InDesign
                        <span className="group relative inline-flex cursor-help">
                            <Info size={15} className="text-slate-400" />
                            <span className="pointer-events-none absolute left-1/2 top-full mt-2 -translate-x-1/2 w-72 rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-xs font-normal normal-case tracking-normal text-slate-700 opacity-0 shadow-lg transition-opacity group-hover:opacity-100 z-50">
                                O EPUB é optimizado para os estilos do editor. Alinhamentos, recuos, espaços e negrito/itálico vêm do CSS original; aqui decide só o que o CSS não diz: títulos, formatação dos caracteres e o que remover.
                            </span>
                        </span>
                    </h2>
                    {!pending && <ModalCloseButton onClick={onClose} />}
                </div>

                <div className="p-6 flex flex-col gap-4">
                    <p className="text-sm text-text-muted">
                        Importar <span className="font-bold text-text-main">{fileName}</span> · {rows.length} estilos.
                    </p>
                    {doubts > 0 && (
                        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
                            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                            <span>{doubts === 1 ? '1 estilo precisa' : `${doubts} estilos precisam`} de confirmação (no topo da lista).</span>
                        </div>
                    )}

                    <div className="flex flex-col gap-2 max-h-[28rem] overflow-y-auto pr-1">
                        {rows.map(({ key, e, doubt }) => {
                            const isSpan = key.startsWith('span.');
                            const options = isSpan ? SPAN_OPTIONS : PARAGRAPH_OPTIONS;
                            const value = targets[key] ?? e.target;
                            const hasOption = options.some(o => o.value === value);
                            return (
                                <div key={key} className={`flex items-center gap-3 p-2.5 rounded-xl border ${doubt ? 'border-amber-300 bg-amber-50/60' : 'border-border bg-slate-50/50'}`}>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-2">
                                            <span className="shrink-0 text-[11px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-200 text-text-muted">{isSpan ? 'Carácter' : 'Parágrafo'}</span>
                                            <span className="text-sm font-medium text-text-main truncate">{key.slice(key.indexOf('.') + 1)}</span>
                                            <span className="shrink-0 text-xs px-1.5 py-0.5 rounded-full bg-slate-200 text-text-muted">{e.count}</span>
                                        </div>
                                        {e.sample && <p className="text-xs text-text-muted truncate">{e.sample}</p>}
                                        {doubt && <p className="text-xs text-amber-800 mt-0.5">{doubt}</p>}
                                    </div>
                                    <select aria-label={`Destino de ${key.slice(key.indexOf('.') + 1)}`}
                                        value={value}
                                        disabled={pending}
                                        onChange={ev => setTargets(prev => ({ ...prev, [key]: ev.target.value }))}
                                        className="shrink-0 text-sm rounded-lg border border-border bg-white px-2 py-1.5 text-text-main"
                                    >
                                        {!hasOption && <option value={value}>{value}</option>}
                                        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                                    </select>
                                </div>
                            );
                        })}
                    </div>
                </div>

                {breakTotal > 0 && (
                    <section className={`mx-6 mb-4 rounded-xl border p-4 transition-colors ${joinBreaks ? 'border-emerald-300 bg-emerald-50/50' : 'border-amber-200 bg-amber-50/60'}`}>
                        <div className="flex items-start gap-2">
                            <WrapText size={16} className="mt-0.5 shrink-0 text-amber-700" />
                            <div>
                                <h3 className="text-sm font-bold text-text-main">
                                    Quebras de linha da paginação <span className="ml-1 rounded-full bg-amber-200 px-2 py-0.5 text-xs text-amber-900">{breakTotal}</span>
                                </h3>
                                <p className="mt-0.5 text-xs text-text-muted">
                                    O InDesign partiu linhas à mão (&lt;br/&gt;) para a versão impressa. No ebook o texto ajusta-se ao ecrã,
                                    por isso estas quebras ficam a meio das frases. Os títulos não são alterados.
                                </p>
                            </div>
                        </div>

                        <ul className="mt-3 flex flex-col divide-y divide-amber-100 rounded-lg border border-amber-100 bg-white">
                            {lineBreaks.map(l => (
                                <li key={l.kind} className="flex gap-3 px-3 py-2">
                                    <span className="w-10 shrink-0 text-right text-sm font-bold tabular-nums text-text-main">{l.count}</span>
                                    <div className="min-w-0 flex-1">
                                        <p className="text-sm text-text-main">{l.type} <span className="text-text-muted">→ {l.action}</span></p>
                                        <div className="mt-1 grid grid-cols-[3.5rem_1fr] gap-x-2 gap-y-0.5 text-xs">
                                            <span className="text-text-muted">Antes</span>
                                            <span className="truncate font-serif text-text-main">
                                                …{l.left}<span className="mx-0.5 rounded bg-rose-100 px-1 font-sans font-bold text-rose-700" title="quebra de linha (&lt;br/&gt;)">↵</span>{l.right}…
                                            </span>
                                            <span className="text-text-muted">Depois</span>
                                            <span className="truncate font-serif text-text-main">
                                                …{l.left.slice(0, -1)}<mark className="rounded-sm bg-emerald-100 text-emerald-900">{l.left.slice(-1)}{l.glue}{l.rest.slice(0, 1)}</mark>{l.rest.slice(1)}…
                                            </span>
                                        </div>
                                    </div>
                                </li>
                            ))}
                        </ul>

                        <label className="mt-3 flex items-center gap-2 text-sm font-medium text-text-main cursor-pointer select-none">
                            <input type="checkbox" checked={joinBreaks} disabled={pending} onChange={ev => setJoinBreaks(ev.target.checked)} className="h-4 w-4 accent-emerald-700" />
                            Juntar as {breakTotal} quebras de linha
                            <span className="font-normal text-text-muted">{joinBreaks ? '— vão ser juntadas' : '— ficam como no original'}</span>
                        </label>
                    </section>
                )}

                {endnotes && (
                    <section className="mx-6 mb-4 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
                        <h3 className="text-sm font-bold text-text-main">Notas no fim do livro</h3>
                        {endnotes.ok ? (
                            <>
                                {endnotes.recovered && (
                                    <p className="mt-0.5 text-xs text-text-muted">Chamadas sem expoente que passam a chamada: {endnotes.recovered.join(', ')}.</p>
                                )}
                                {endnotes.unlinked.length > 0 && (
                                    <p className="mt-0.5 text-xs text-amber-800">Sem chamada no texto: {endnotes.unlinked.join(', ')}.</p>
                                )}
                                <label className="mt-2 flex items-center gap-2 text-sm font-medium text-text-main cursor-pointer select-none">
                                    <input type="checkbox" checked={moveNotes} disabled={pending} onChange={ev => setMoveNotes(ev.target.checked)} className="h-4 w-4 accent-emerald-700" />
                                    Mover as {endnotes.notes} notas para o fim de cada capítulo
                                </label>
                            </>
                        ) : (
                            <p className="mt-0.5 text-xs text-text-muted">Não é possível movê-las automaticamente: {endnotes.reason}.</p>
                        )}
                    </section>
                )}

                <label className="mx-6 mb-4 flex items-start gap-2 text-sm text-text-muted cursor-pointer select-none">
                    <input
                        type="checkbox"
                        checked={force}
                        disabled={pending}
                        onChange={ev => setForce(ev.target.checked)}
                        className="mt-0.5 accent-slate-700"
                    />
                    <span>
                        Importação forçada
                        <span className="block text-xs">Se faltar texto, imagens, notas ou quebras de página face ao original, importa na mesma e avisa.</span>
                    </span>
                </label>

                <div className="p-6 bg-slate-50 border-t border-border flex gap-3">
                    <button
                        className="flex-1 py-3 border border-border text-text-main rounded-xl font-bold transition-all hover:bg-slate-100 active:scale-95 disabled:opacity-50"
                        onClick={onClose}
                        disabled={pending}
                    >
                        Cancelar
                    </button>
                    <button
                        className="flex-1 py-3 bg-slate-700 hover:bg-slate-800 text-white rounded-xl font-bold transition-all shadow-md active:scale-95 disabled:opacity-60 inline-flex items-center justify-center gap-2"
                        onClick={confirm}
                        disabled={pending}
                    >
                        {pending && <Loader2 size={16} className="animate-spin" />}
                        {pending ? 'A optimizar e verificar…' : 'Optimizar e importar'}
                    </button>
                </div>
            </div>
        </div>
    );
};

export const IndesignImportModal = React.memo(IndesignImportModalComponent);

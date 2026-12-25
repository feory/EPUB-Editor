import React, { useMemo, useState } from 'react';
import { ChevronRight, FileUp, Info } from 'lucide-react';
import type { EpubClassInfo } from '../services/import/epub-importer';
import { groupClasses } from '../services/import/epub-class-styles';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { ModalCloseButton } from '../components/ModalCloseButton';
import { useDialog } from '../hooks/useDialog';

interface EpubMappingModalProps {
    fileName: string;
    classes: EpubClassInfo[];
    onConfirm: (mapping: Record<string, string>) => void;
    onClose: () => void;
}

// Subconjunto curado de NEW_CLASSES + Manter/Remover. Valores = alvos que adaptLegacyClasses aceita.
const TARGET_OPTIONS: { value: string; label: string }[] = [
    { value: '__keep__', label: 'Manter' },
    { value: 'h1', label: 'Título 1' },
    { value: 'h2', label: 'Título 2' },
    { value: 'h3', label: 'Título 3' },
    { value: 'p-indent', label: 'Com indentação' },
    { value: 'p-non-indent', label: 'Sem indentação' },
    { value: 'p-top', label: 'Espaço acima' },
    { value: 'p-small', label: 'Pequeno' },
    { value: 'p-center', label: 'Centrado' },
    { value: 'p-quote', label: 'Citação' },
    { value: 'p-bold', label: 'Negrito' },
    { value: 'p-italic', label: 'Itálico' },
    { value: 'p-bold-italic', label: 'Negrito + Itálico' },
    { value: 'p-legendas', label: 'Legenda' },
    { value: 'footnote', label: 'Nota de rodapé' },
    { value: 'noBreak', label: 'União' },
    { value: 'drop-cap', label: 'Capitular' },
    { value: 'underline', label: 'Sublinhado' },
    { value: '__drop__', label: 'Remover' },
];

// Alvo combinado (ex. "p-top p-non-indent") → "Espaço acima + Sem indentação".
const targetLabel = (value: string) => value.split(' ').map(v => TARGET_OPTIONS.find(o => o.value === v)?.label ?? v).join(' + ');

// `value` '' = as classes do grupo têm destinos diferentes.
const TargetSelect: React.FC<{ label: string; value: string; onChange: (target: string) => void }> = ({ label, value, onChange }) => (
    <select aria-label={label} value={value} onChange={e => onChange(e.target.value)}
        className="shrink-0 max-w-56 text-sm rounded-lg border border-border bg-white px-2 py-1.5 text-text-main">
        {value === '' && <option value="" disabled>Vários</option>}
        {value !== '' && !TARGET_OPTIONS.some(o => o.value === value) && <option value={value}>{targetLabel(value)}</option>}
        {TARGET_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
);

const EpubMappingModalComponent: React.FC<EpubMappingModalProps> = ({ fileName, classes, onConfirm, onClose }) => {
    useBodyScrollLock();
    const dialogRef = useDialog(onClose);
    const [mapping, setMapping] = useState<Record<string, string>>(
        () => Object.fromEntries(classes.map(c => [c.name, c.suggested])),
    );
    const setTargets = (names: string[], target: string) => setMapping(prev => ({ ...prev, ...Object.fromEntries(names.map(n => [n, target])) }));
    const groups = useMemo(() => groupClasses(classes), [classes]);
    const [openGroups, setOpenGroups] = useState<Set<string>>(new Set()); // pelo nome da 1.ª classe
    const toggleGroup = (key: string) => setOpenGroups(prev => { const next = new Set(prev); if (!next.delete(key)) next.add(key); return next; });
    const displayName = (name: string) => /^h[1-3]$/.test(name) ? `Título ${name[1]} (${name})` : name;

    return (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose}></div>
            <div ref={dialogRef} className="relative bg-surface rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto animate-in fade-in zoom-in duration-200" onClick={e => e.stopPropagation()}>
                <div className="p-6 border-b border-border flex items-center justify-between">
                    <h2 className="text-xl font-bold text-slate-700 flex items-center gap-2">
                        <FileUp size={20} />
                        Mapeamento de Estilos
                        <span className="group relative inline-flex cursor-help">
                            <Info size={15} className="text-slate-400" />
                            <span className="pointer-events-none absolute left-1/2 top-full mt-2 -translate-x-1/2 w-64 rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-xs font-normal normal-case tracking-normal text-slate-700 opacity-0 shadow-lg transition-opacity group-hover:opacity-100 z-50">
                                Escolhe para que estilo do editor mapear cada classe do EPUB antigo. As classes com o mesmo aspeto vêm juntas: abre o grupo para mudares só uma.
                            </span>
                        </span>
                    </h2>
                    <ModalCloseButton onClick={onClose} />
                </div>

                <div className="p-6 flex flex-col gap-4">
                    <p className="text-sm text-text-muted">
                        Importar <span className="font-bold text-text-main">{fileName}</span>.
                    </p>

                    <div className="flex flex-col gap-2 max-h-96 overflow-y-auto pr-1">
                        {groups.map(({ classes: members, count }) => {
                            const [first] = members;
                            const several = members.length > 1;
                            const open = openGroups.has(first.name);
                            const title = !several ? displayName(first.name)
                                : first.group === '' ? `${members.length} classes sem estilo` : `${first.name} + ${members.length - 1} ${members.length === 2 ? 'igual' : 'iguais'}`;
                            const value = members.every(c => mapping[c.name] === mapping[first.name]) ? mapping[first.name] : '';
                            const sample = members.find(c => c.sample)?.sample;
                            return (
                                <div key={first.name} className="p-2.5 rounded-xl border border-border bg-slate-50/50">
                                    <div className="flex items-center gap-3">
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center gap-2">
                                                {several ? (
                                                    <button type="button" onClick={() => toggleGroup(first.name)} aria-expanded={open} title={open ? 'Esconder as classes' : 'Ver as classes'}
                                                        className="flex items-center gap-1 min-w-0 text-sm font-medium text-text-main hover:text-primary">
                                                        <ChevronRight size={14} className={`shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} />
                                                        <span className="truncate">{title}</span>
                                                    </button>
                                                ) : <span className="text-sm font-medium text-text-main truncate">{title}</span>}
                                                <span className="shrink-0 text-xs px-1.5 py-0.5 rounded-full bg-slate-200 text-text-muted">{count}</span>
                                            </div>
                                            {sample && <p className="text-xs text-text-muted truncate">{sample}</p>}
                                        </div>
                                        <TargetSelect label={`Destino de ${title}`} value={value} onChange={t => setTargets(members.map(c => c.name), t)} />
                                    </div>
                                    {several && open && (
                                        <div className="mt-2 pl-4 border-l-2 border-border flex flex-col gap-1.5">
                                            {members.map(c => (
                                                <div key={c.name} className="flex items-center gap-3">
                                                    <div className="flex-1 min-w-0">
                                                        <span className="text-xs font-medium text-text-main">{c.name}</span>
                                                        <span className="ml-2 text-xs text-text-muted">{c.count}</span>
                                                        {c.sample && <p className="text-xs text-text-muted truncate">{c.sample}</p>}
                                                    </div>
                                                    <TargetSelect label={`Destino de ${c.name}`} value={mapping[c.name]} onChange={t => setTargets([c.name], t)} />
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>

                <div className="p-6 bg-slate-50 border-t border-border flex gap-3">
                    <button
                        className="flex-1 py-3 border border-border text-text-main rounded-xl font-bold transition-all hover:bg-slate-100 active:scale-95"
                        onClick={onClose}
                    >
                        Cancelar
                    </button>
                    <button
                        className="flex-1 py-3 bg-slate-700 hover:bg-slate-800 text-white rounded-xl font-bold transition-all shadow-md active:scale-95"
                        onClick={() => onConfirm(mapping)}
                    >
                        Importar
                    </button>
                </div>
            </div>
        </div>
    );
};

export const EpubMappingModal = React.memo(EpubMappingModalComponent);

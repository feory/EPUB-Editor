import React, { useEffect, useState } from 'react';
import { FileUp, Info, Loader2, RotateCcw, Sparkles } from 'lucide-react';
import type { ImportOptions } from '../../../utils/html-cleaner';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { ModalCloseButton } from '../../../components/ModalCloseButton';
import { CONVERSION_OPTIONS } from './conversionOptions';
import { scanDocxStyles } from '../../../services/import/document-importer';
import { scanIdmlStyles } from '../../../services/import/idml/importer';
import type { DocxStyleInfo, DocxStyleTarget, DocxStyleMapping, CharStyleTarget } from '../../../services/import/document-importer';
import { customCharStyle } from '../../../services/import/idml/char-styles';
import { applyIdmlSuggestions, changedBySuggestion, importEstimate } from '../../../services/import/idml/suggestions';
import { ebooksApi } from '../../../api/ebooks-api';
import { aiErrorMessage } from '../ai/aiError';
import { DEFAULT_CSS } from '../../../context/StyleContext';

interface ImportOptionsModalProps {
    file: File;
    fileName: string;
    /** Livro em que se importa: com ele, a importação IDML oferece "Sugerir com IA". */
    isbn?: string;
    onConfirm: (options: ImportOptions, styleMapping?: DocxStyleMapping) => void;
    onClose: () => void;
}

// Rótulos amigáveis para nomes de estilo Word (só display; o mapeamento usa o nome real)
const DISPLAY_NAMES: Record<string, string> = {
    'Body Text': 'texto',
    'List Paragraph': 'Listas',
};

function displayStyleName(name: string): string {
    if (DISPLAY_NAMES[name]) return DISPLAY_NAMES[name];
    const h = name.match(/^Heading (\d+)$/i);
    if (h) return `Título ${h[1]}`;
    return name;
}

const TARGET_OPTIONS: { value: DocxStyleTarget; label: string }[] = [
    { value: 'auto', label: 'Automático' },
    { value: 'h1', label: 'Título 1' },
    { value: 'h2', label: 'Título 2' },
    { value: 'h3', label: 'Título 3' },
    { value: 'p', label: 'Parágrafo' },
    { value: 'p-indent', label: 'Com indentação' },
    { value: 'p-center', label: 'Centrado' },
    { value: 'p-small', label: 'Pequeno' },
    { value: 'p-bold', label: 'Negrito' },
    { value: 'p-italic', label: 'Itálico' },
    { value: 'p-bold-italic', label: 'Negrito + Itálico' },
    { value: 'p-quote', label: 'Citação' },
    { value: 'p-legendas', label: 'Legenda' },
    { value: 'p-uppercase', label: 'Maiúsculas' },
    { value: 'footnote', label: 'Nota de rodapé' },
];

const CUSTOM = '__custom__'; // valor do <select> para o estilo novo sugerido pela IA

// Estilos de carácter do IDML: "auto" é o que a importação já fazia (itálico/negrito/versaletes/expoente pelo aspeto).
const CHAR_OPTIONS: { value: CharStyleTarget; label: string }[] = [
    { value: 'auto', label: 'Automático (como no InDesign)' },
    { value: 'plain', label: 'Sem formatação' },
    { value: 'em', label: 'Itálico' },
    { value: 'strong', label: 'Negrito' },
    { value: 'small-caps', label: 'Versaletes' },
    { value: 'sup', label: 'Expoente' },
    { value: 'sub', label: 'Índice' },
];

const ImportOptionsModalComponent: React.FC<ImportOptionsModalProps> = ({ file, fileName, isbn, onConfirm, onClose }) => {
    useBodyScrollLock();
    const [options, setOptions] = useState<ImportOptions>({
        indentAllParagraphs: false,
        topOnBoldParagraphs: false,
        noIndentAfterBold: false,
        wrapBoldWithNext: false,
        convertListsToDialogue: false,
        detectParagraphSpacing: true,
    });

    const isDocx = fileName.toLowerCase().endsWith('.docx');
    const isIdml = /\.(idml|zip)$/.test(fileName.toLowerCase());
    const isEpub = fileName.toLowerCase().endsWith('.epub');
    const isMapping = isDocx || isIdml; // formatos com mapeamento de estilos
    const [scanning, setScanning] = useState(isMapping);
    const [styles, setStyles] = useState<DocxStyleInfo[]>([]);
    const [charStyles, setCharStyles] = useState<DocxStyleInfo[]>([]); // só IDML; o mapeamento vai no mesmo `mapping`
    const [mapping, setMapping] = useState<DocxStyleMapping>({});
    const [tab, setTab] = useState<'mapping' | 'conversions'>(isMapping ? 'mapping' : 'conversions');
    // Sugestão da IA (só IDML): estilos novos propostos, motivo e erro por estilo, e o estado do pedido.
    // `before`: o mapeamento antes da sugestão (para assinalar o que mudou e para "Repor"). `busy`: o pedido em curso
    // (true = todos os estilos; o id de um estilo = sugestão só dessa linha). `doubts`: onde a IA disse ter dúvidas.
    const NO_AI = { busy: false as boolean | string, error: '', customs: {} as Record<string, { cls: string; body: string }>, why: {} as Record<string, string>, errors: {} as Record<string, string>, doubts: [] as string[], before: null as DocxStyleMapping | null };
    const [ai, setAi] = useState(NO_AI);
    const [onlyDoubts, setOnlyDoubts] = useState(false);
    const [hint, setHint] = useState<{ id: string; text: string } | null>(null); // linha com o campo de indicação aberto
    const changed = ai.before ? changedBySuggestion(ai.before, mapping) : new Set<string>();
    const estimate = importEstimate(styles, mapping);
    const resetSuggestion = () => {
        if (ai.before) setMapping(ai.before);
        setAi(NO_AI);
        setOnlyDoubts(false);
    };

    /** Sem `only`: sugere todos os estilos. Com `only`: só esse (com a indicação do utilizador), mantendo o resto da sugestão. */
    const suggest = async (only?: { id: string; text: string }) => {
        if (!isbn || ai.busy) return;
        setAi(prev => ({ ...prev, busy: only ? only.id : true, error: '' }));
        try {
            const sent = only ? styles.filter(s => s.styleId === only.id) : styles;
            const res = await ebooksApi.aiIdmlStyles(isbn, sent.map(s => ({ name: s.styleId, count: s.count, sample: s.sample, css: s.css ?? {}, ...s.context })), only?.text);
            const before = ai.before ?? mapping; // segunda sugestão: "Repor" volta ao de antes da primeira
            if (!only) {
                const r = applyIdmlSuggestions(mapping, res.data.styles, DEFAULT_CSS);
                setMapping(r.mapping);
                setAi({ busy: false, error: '', customs: r.customs, why: r.why, errors: r.errors, doubts: [...r.doubts], before });
                return;
            }
            const r = applyIdmlSuggestions(mapping, res.data.styles, DEFAULT_CSS, Object.values(ai.customs));
            const errors = { ...ai.errors };
            delete errors[only.id];
            setMapping(r.mapping);
            setAi({
                busy: false, error: '', before,
                customs: { ...ai.customs, ...r.customs }, why: { ...ai.why, ...r.why }, errors: { ...errors, ...r.errors },
                doubts: [...ai.doubts.filter(d => d !== only.id), ...r.doubts],
            });
            setHint(null);
        } catch (e) {
            setAi(prev => ({ ...prev, busy: false, error: aiErrorMessage(e) }));
        }
    };

    useEffect(() => {
        if (!isMapping) return;
        let cancelled = false;
        (async () => {
            try {
                if (isIdml) {
                    const { styles: scanned, charStyles: chars } = await scanIdmlStyles(file);
                    if (cancelled) return;
                    scanned.sort((a, b) => displayStyleName(a.name).localeCompare(displayStyleName(b.name), 'pt'));
                    setStyles(scanned);
                    setCharStyles(chars);
                    setMapping(Object.fromEntries([
                        ...scanned.map(s => [s.styleId, { target: s.suggested, centered: s.suggestedCentered }]),
                        ...chars.map(c => [c.styleId, { target: 'auto', char: 'auto' }]),
                    ]));
                } else {
                    const scanned = await scanDocxStyles(await file.arrayBuffer());
                    if (cancelled) return;
                    scanned.sort((a, b) => displayStyleName(a.name).localeCompare(displayStyleName(b.name), 'pt'));
                    setStyles(scanned);
                    setMapping(Object.fromEntries(scanned.map(s => [s.styleId, { target: s.suggested, centered: s.suggestedCentered }])));
                }
            } finally {
                if (!cancelled) setScanning(false);
            }
        })();
        return () => { cancelled = true; };
    }, [file, isMapping, isIdml]);

    const toggle = (key: keyof ImportOptions) => setOptions(prev => ({ ...prev, [key]: !prev[key] }));
    // CUSTOM volta a pôr o estilo novo sugerido; qualquer outro destino tira-o.
    const setTarget = (styleId: string, value: string) =>
        setMapping(prev => ({ ...prev, [styleId]: value === CUSTOM
            ? { ...prev[styleId], custom: ai.customs[styleId] }
            : { ...prev[styleId], target: value as DocxStyleTarget, custom: undefined } }));
    // Estilo de carácter: CUSTOM cria o estilo novo c-… com o aspeto do InDesign; os outros destinos tiram-no.
    const setCharTarget = (c: DocxStyleInfo, value: string) =>
        setMapping(prev => ({ ...prev, [c.styleId]: value === CUSTOM
            ? { target: 'auto', char: 'auto', custom: customCharStyle(c.styleId, c.css ?? {}) ?? undefined }
            : { target: 'auto', char: value as CharStyleTarget } }));
    const setCentered = (styleId: string, centered: boolean) =>
        setMapping(prev => ({ ...prev, [styleId]: { ...prev[styleId], centered } }));
    const setTop = (styleId: string, top: boolean) =>
        setMapping(prev => ({ ...prev, [styleId]: { ...prev[styleId], top } }));

    const optionList = CONVERSION_OPTIONS;

    return (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose}></div>
            <div className={`relative bg-surface rounded-2xl shadow-2xl w-full ${isEpub ? 'max-w-md' : 'max-w-6xl'} max-h-[95vh] overflow-y-auto animate-in fade-in zoom-in duration-200`} onClick={e => e.stopPropagation()}>
                <div className="p-6 border-b border-border flex items-center justify-between">
                    <h2 className="text-xl font-bold text-slate-700 flex items-center gap-2">
                        <FileUp size={20} />
                        Opções de Importação
                        <span className="relative group shrink-0" tabIndex={0} aria-label={`Importar ${fileName} substituirá o conteúdo atual.`}>
                            <Info size={16} className="text-text-muted hover:text-primary transition-colors" />
                            <span className="absolute left-0 top-full mt-2 w-64 p-2.5 rounded-lg bg-slate-900 text-white text-xs font-normal leading-relaxed opacity-0 group-hover:opacity-100 group-focus:opacity-100 transition-opacity pointer-events-none z-10 shadow-lg">
                                Importar <span className="font-bold">{fileName}</span> substituirá o conteúdo atual.
                            </span>
                        </span>
                    </h2>
                    <ModalCloseButton onClick={onClose} />
                </div>

                {isDocx && (
                    <div className="px-6 pt-4 flex gap-1 border-b border-border">
                        <button
                            onClick={() => setTab('mapping')}
                            className={`px-4 py-2 text-sm font-bold rounded-t-lg transition-colors ${tab === 'mapping' ? 'bg-slate-100 text-text-main border-b-2 border-primary' : 'text-text-muted hover:text-text-main'}`}
                        >
                            Mapeamento de Estilos
                        </button>
                        <button
                            onClick={() => setTab('conversions')}
                            className={`px-4 py-2 text-sm font-bold rounded-t-lg transition-colors ${tab === 'conversions' ? 'bg-slate-100 text-text-main border-b-2 border-primary' : 'text-text-muted hover:text-text-main'}`}
                        >
                            Conversões
                        </button>
                    </div>
                )}

                <div className="p-6 flex flex-col gap-4">
                    {isMapping && tab === 'mapping' && !scanning && styles.length > 0 && (
                        <div className="flex items-center justify-between gap-3">
                            {/* Estimativa: o que o mapeamento dá ao importar (os "auto" decide a importação, ficam de fora). */}
                            <p className="text-xs text-text-muted" title="Parágrafos por destino, sem contar os «auto» (a importação decide)">
                                Ao importar: <b className="text-text-main">{estimate.h1}</b> títulos de capítulo (h1) · <b className="text-text-main">{estimate.h2}</b> h2 · <b className="text-text-main">{estimate.h3}</b> h3 · <b className="text-text-main">{estimate.news}</b> {estimate.news === 1 ? 'estilo novo' : 'estilos novos'}
                            </p>
                            {isIdml && isbn && (
                                <div className="shrink-0 flex items-center gap-3">
                                <button onClick={() => void suggest()} disabled={!!ai.busy}
                                    className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-slate-700 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-60">
                                    {ai.busy === true ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                                    {ai.busy === true ? 'A analisar os estilos…' : 'Sugerir com IA'}
                                </button>
                                {ai.before && !ai.busy && (
                                    <button onClick={resetSuggestion} title="Voltar ao mapeamento de antes da sugestão da IA"
                                        className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg border border-border bg-white hover:bg-slate-50 text-text-main text-xs font-bold">
                                        <RotateCcw size={14} /> Repor
                                    </button>
                            )}
                            <span className="relative group shrink-0">
                                <Info size={16} className="text-text-muted hover:text-primary transition-colors" />
                                <span className="absolute right-0 bottom-full mb-2 w-64 p-2.5 rounded-lg bg-slate-900 text-white text-xs leading-relaxed opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-10 shadow-lg">
                                    A IA escolhe um estilo do editor para cada estilo do InDesign, ou propõe um estilo novo. Revê antes de importar.
                                </span>
                            </span>
                            </div>
                            )}
                        </div>
                    )}

                    {isEpub && (
                        <p className="text-sm text-text-muted">
                            O EPUB é importado preservando a sua estrutura (capítulos, notas, imagens e marcadores de página). Sem conversões a aplicar.
                        </p>
                    )}

                    {isMapping && tab === 'mapping' && (
                        <div className="flex flex-col gap-2">
                            {scanning ? (
                                <div className="flex items-center gap-2 text-sm text-text-muted py-4">
                                    <Loader2 size={16} className="animate-spin" /> A analisar estilos…
                                </div>
                            ) : styles.length === 0 ? (
                                <p className="text-sm text-text-muted py-2">Nenhum estilo de parágrafo detetado.</p>
                            ) : (
                                <>
                                {ai.error && <p className="text-sm text-rose-600">{ai.error}</p>}
                                {ai.doubts.length > 0 && (
                                    <label className="self-end flex items-center gap-1.5 text-xs text-text-muted cursor-pointer">
                                        <input type="checkbox" checked={onlyDoubts} onChange={e => setOnlyDoubts(e.target.checked)} className="accent-primary" />
                                        Só por rever ({ai.doubts.length})
                                    </label>
                                )}
                                {estimate.suspicious.length > 0 && (
                                    <p className="text-xs text-rose-600">
                                        {estimate.suspicious.map(id => `${displayStyleName(styles.find(s => s.styleId === id)?.name ?? id)} (${styles.find(s => s.styleId === id)?.count})`).join(', ')}: {estimate.suspicious.length === 1 ? 'é título' : 'são títulos'} em muitos parágrafos. São mesmo capítulos ou subtítulos?
                                    </p>
                                )}
                                <div className="grid grid-cols-2 gap-2">
                                    {styles.filter(s => !onlyDoubts || ai.doubts.includes(s.styleId)).map(s => (
                                        <div key={s.styleId} className={`flex items-center gap-3 p-2.5 rounded-xl border ${changed.has(s.styleId) ? 'border-slate-400 bg-white' : 'border-border bg-slate-50/50'}`}>
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2">
                                                    <span className="text-sm font-medium text-text-main truncate">{displayStyleName(s.name)}</span>
                                                    <span className="shrink-0 text-xs px-1.5 py-0.5 rounded-full bg-slate-200 text-text-muted">{s.count}</span>
                                                    {changed.has(s.styleId) && <span className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-slate-700 text-white" title="Mudado pela sugestão da IA">IA</span>}
                                                    {ai.doubts.includes(s.styleId) && <span className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded-full border border-slate-400 text-slate-700" title="A IA não tem a certeza: revê esta escolha">dúvida</span>}
                                                </div>
                                                {s.sample && <p className="text-xs text-text-muted truncate">{s.sample}</p>}
                                                {mapping[s.styleId]?.custom && <p className="text-xs text-emerald-700 truncate" title={mapping[s.styleId]!.custom!.body}>.{mapping[s.styleId]!.custom!.cls} {'{'} {mapping[s.styleId]!.custom!.body} {'}'}</p>}
                                                {ai.why[s.styleId] && <p className="text-xs text-text-muted italic truncate" title={ai.why[s.styleId]}>IA: {ai.why[s.styleId]}</p>}
                                                {ai.errors[s.styleId] && <p className="text-xs text-rose-600 truncate" title={ai.errors[s.styleId]}>Estilo novo recusado: {ai.errors[s.styleId]}</p>}
                                                {hint?.id === s.styleId && (
                                                    <form className="mt-1.5 flex items-center gap-1.5" onSubmit={e => { e.preventDefault(); void suggest(hint); }}>
                                                        <input autoFocus value={hint.text} onChange={e => setHint({ id: s.styleId, text: e.target.value })} maxLength={200}
                                                            placeholder="Indicação para a IA (opcional), ex.: é a assinatura do autor"
                                                            className="flex-1 min-w-0 text-xs rounded-md border border-border bg-white px-2 py-1" />
                                                        <button type="submit" disabled={!!ai.busy} className="shrink-0 text-xs font-bold px-2 py-1 rounded-md bg-slate-700 hover:bg-slate-800 text-white disabled:opacity-60">
                                                            {ai.busy === s.styleId ? <Loader2 size={12} className="animate-spin" /> : 'Pedir'}
                                                        </button>
                                                        <button type="button" onClick={() => setHint(null)} className="shrink-0 text-xs px-1.5 py-1 text-text-muted hover:text-text-main">Cancelar</button>
                                                    </form>
                                                )}
                                            </div>
                                            {mapping[s.styleId]?.target !== 'p-center' && (
                                                <label className="shrink-0 flex items-center gap-1.5 text-xs text-text-muted cursor-pointer" title="Centrar o parágrafo/título">
                                                    <input
                                                        type="checkbox"
                                                        checked={mapping[s.styleId]?.centered ?? false}
                                                        onChange={e => setCentered(s.styleId, e.target.checked)}
                                                        className="accent-primary"
                                                    />
                                                    Centrado
                                                </label>
                                            )}
                                            {isIdml && (
                                                <label className="shrink-0 flex items-center gap-1.5 text-xs text-text-muted cursor-pointer" title="Espaço acima do parágrafo/título (p-top)">
                                                    <input
                                                        type="checkbox"
                                                        checked={mapping[s.styleId]?.top ?? false}
                                                        onChange={e => setTop(s.styleId, e.target.checked)}
                                                        className="accent-primary"
                                                    />
                                                    Topo
                                                </label>
                                            )}
                                            {isIdml && isbn && (
                                                <button type="button" onClick={() => setHint(hint?.id === s.styleId ? null : { id: s.styleId, text: '' })} disabled={!!ai.busy}
                                                    title="Pedir à IA uma sugestão só para este estilo" aria-label="Pedir à IA uma sugestão só para este estilo"
                                                    className="shrink-0 p-1 rounded-md text-text-muted hover:text-text-main hover:bg-slate-200 disabled:opacity-50">
                                                    <Sparkles size={14} />
                                                </button>
                                            )}
                                            <select
                                                value={mapping[s.styleId]?.custom ? CUSTOM : mapping[s.styleId]?.target ?? 'auto'}
                                                onChange={e => setTarget(s.styleId, e.target.value)}
                                                className="shrink-0 text-sm rounded-lg border border-border bg-white px-2 py-1.5 text-text-main"
                                            >
                                                {ai.customs[s.styleId] && <option value={CUSTOM}>✚ novo: {ai.customs[s.styleId].cls}</option>}
                                                {TARGET_OPTIONS.map(o => (
                                                    <option key={o.value} value={o.value}>{o.label}</option>
                                                ))}
                                            </select>
                                        </div>
                                    ))}
                                </div>
                                {charStyles.length > 0 && !onlyDoubts && (
                                    <>
                                    <h3 className="mt-3 text-sm font-bold text-text-main">Estilos de caractere</h3>
                                    <div className="grid grid-cols-2 gap-2">
                                        {charStyles.map(c => {
                                            const entry = mapping[c.styleId];
                                            const novo = customCharStyle(c.styleId, c.css ?? {});
                                            return (
                                                <div key={c.styleId} className="flex items-center gap-3 p-2.5 rounded-xl border border-border bg-slate-50/50">
                                                    <div className="flex-1 min-w-0">
                                                        <div className="flex items-center gap-2">
                                                            <span className="text-sm font-medium text-text-main truncate">{displayStyleName(c.name)}</span>
                                                            <span className="shrink-0 text-xs px-1.5 py-0.5 rounded-full bg-slate-200 text-text-muted">{c.count}</span>
                                                        </div>
                                                        {c.sample && <p className="text-xs text-text-muted truncate">{c.sample}</p>}
                                                        {entry?.custom && <p className="text-xs text-emerald-700 truncate" title={entry.custom.body}>.{entry.custom.cls} {'{'} {entry.custom.body} {'}'}</p>}
                                                    </div>
                                                    <select
                                                        value={entry?.custom ? CUSTOM : entry?.char ?? 'auto'}
                                                        onChange={e => setCharTarget(c, e.target.value)}
                                                        className="shrink-0 text-sm rounded-lg border border-border bg-white px-2 py-1.5 text-text-main"
                                                    >
                                                        {CHAR_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                                                        {novo && <option value={CUSTOM}>✚ novo: {novo.cls}</option>}
                                                    </select>
                                                </div>
                                            );
                                        })}
                                    </div>
                                    </>
                                )}
                                </>
                            )}
                        </div>
                    )}

                    {tab === 'conversions' && !isEpub && (
                        <div className="grid grid-cols-2 gap-3">
                            {optionList.map(({ key, label, description }) => (
                                <label key={key} className="flex items-start gap-3 p-3 rounded-xl border border-border bg-slate-50/50 cursor-pointer hover:border-primary transition-colors">
                                    <input
                                        type="checkbox"
                                        checked={options[key]}
                                        onChange={() => toggle(key)}
                                        className="mt-0.5 accent-primary"
                                    />
                                    <span className="text-sm text-text-main flex-1">{label}</span>
                                    <span className="relative group shrink-0">
                                        <Info size={16} className="text-text-muted hover:text-primary transition-colors" />
                                        <span className="absolute right-0 bottom-full mb-2 w-64 p-2.5 rounded-lg bg-slate-900 text-white text-xs leading-relaxed opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-10 shadow-lg">
                                            {description}
                                        </span>
                                    </span>
                                </label>
                            ))}
                        </div>
                    )}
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
                        onClick={() => onConfirm(options, isMapping ? mapping : undefined)}
                    >
                        Importar
                    </button>
                </div>
            </div>
        </div>
    );
};

export const ImportOptionsModal = React.memo(ImportOptionsModalComponent);

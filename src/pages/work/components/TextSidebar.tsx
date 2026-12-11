import React, { useMemo, useState } from 'react';
import { X, Check, Eraser, Plus, Bold, Italic, Underline, Strikethrough, Superscript, Subscript } from 'lucide-react';
import { PanelResizeHandle } from './PanelResizeHandle';
import { Row, Select, Section, Color, LenInput } from './panelFields';
import { useUserStyleActions } from './userStyleActions';
import { FONT_FAMILIES, INLINE_FORMATS, EMPTY_SELECTION, UNDERLINE_STYLES, TRANSFORMS, WEIGHTS, selectionToCss, cssToSelection, type SelectionProps, type SelectionInfo } from '../editor/selectionProps';
import { readCustomStyle } from '../../../utils/book-css';
import { useStyleDraft, type StyleCodec } from './useStyleDraft';
import { charStyles, countClassUses } from '../../../utils/user-styles';
import { StyleList } from './StyleList';
import { previewStyle } from '../../../utils/css-rule';
import type { StyleCatalogue } from '../hooks/useStyleCatalogue';
import { useEditorFrame } from '../hooks/useEditorFrame';
import type { BlockInfo, BlockEdit } from '../editor/blockEditing';

interface TextSidebarProps {
    info: BlockInfo;                                  // só interessa o texto selecionado
    css: string;                                      // CSS atual do livro (estilos de caracteres existentes)
    html: string;                                     // livro inteiro: nº de usos de cada estilo
    onEdit: (edit: BlockEdit) => void;
    styles: StyleCatalogue;                                      // criar / guardar / apagar estilos (usa `styles.char`)
    onClose: () => void;
    width: number;
    onResize: (width: number) => void;
}

const ICONS: Record<string, React.ReactNode> = {
    bold: <Bold size={15} />, italic: <Italic size={15} />, underline: <Underline size={15} />, strikethrough: <Strikethrough size={15} />,
    superscript: <Superscript size={15} />, subscript: <Subscript size={15} />,
    'small-caps': <span className="text-[11px] font-semibold">Sc</span>, 'small-text': <span className="text-[10px] font-semibold">a</span>, uppercase: <span className="text-[11px] font-semibold">AA</span>,
};

// Os controlos de formato e aspeto: servem a seleção do texto (escrevem no editor) e o editor de um estilo (escrevem num rascunho).
const TABS = [['formato', 'Formato'], ['aspeto', 'Aspeto'], ['sublinhado', 'Sublinhado'], ['caixa', 'Bordas']] as const;

const FormatFields: React.FC<{ value: SelectionInfo; onToggle: (format: string) => void; onChange: (patch: Partial<SelectionProps>) => void }> = ({ value, onToggle, onChange }) => {
    const [tab, setTab] = useState<(typeof TABS)[number][0]>('formato');
    return (
    <>
        <div className="flex rounded-lg border border-border p-0.5 bg-slate-50" role="tablist">
            {TABS.map(([t, label]) => (
                <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                    className={`flex-1 px-2 py-1.5 rounded-md text-xs font-bold transition-colors ${tab === t ? 'bg-white shadow-sm text-slate-800' : 'text-text-muted hover:text-slate-700'}`}>{label}</button>
            ))}
        </div>
        {tab === 'formato' && (
        <Section>
            <div className="flex flex-wrap gap-2">
                {INLINE_FORMATS.map(([format, label]) => {
                    const on = value.formats.includes(format);
                    return (
                        <button key={format} type="button" title={label} aria-label={label} aria-pressed={on} onClick={() => onToggle(format)}
                            className={`h-9 w-9 rounded-lg border text-xs flex items-center justify-center transition-colors ${on ? 'bg-slate-700 border-slate-700 text-white' : 'border-border text-text-main hover:bg-slate-50'}`}>
                            {ICONS[format]}
                        </button>
                    );
                })}
            </div>
        </Section>
        )}
        {tab === 'aspeto' && (
        <Section>
            <Row label="Cor do texto"><Color value={value.color} fallback="#000000" onChange={(v) => onChange({ color: v })} /></Row>
            <Row label="Cor de fundo"><Color value={value.background} fallback="#ffffff" onChange={(v) => onChange({ background: v })} /></Row>
            <Row label="Tamanho"><LenInput value={value.fontSize} minEm={0.5} maxEm={4} stepEm={0.05} onChange={(v) => onChange({ fontSize: v })} /></Row>
            <Row label="Espaço entre letras"><LenInput value={value.letterSpacing} minEm={-0.2} maxEm={1} stepEm={0.01} onChange={(v) => onChange({ letterSpacing: v })} /></Row>
            <Row label="Tipo de letra"><Select value={value.fontFamily} options={FONT_FAMILIES} onChange={(v) => onChange({ fontFamily: v })} /></Row>
            <Row label="Maiúsculas"><Select value={value.transform} options={TRANSFORMS} onChange={(v) => onChange({ transform: v })} /></Row>
            <Row label="Peso"><Select value={value.weight} options={WEIGHTS} onChange={(v) => onChange({ weight: v })} /></Row>
        </Section>
        )}
        {tab === 'sublinhado' && (
        <Section>
            <Row label="Tipo"><Select value={value.underlineStyle} options={UNDERLINE_STYLES} onChange={(v) => onChange({ underlineStyle: v })} /></Row>
            <Row label="Cor"><Color value={value.underlineColor} fallback="#000000" onChange={(v) => onChange({ underlineColor: v, ...(v && !value.underlineStyle ? { underlineStyle: 'double' } : {}) })} /></Row>
            <Row label="Espessura"><LenInput value={value.underlineThickness} minEm={0.02} maxEm={0.3} stepEm={0.01} onChange={(v) => onChange({ underlineThickness: v, ...(v && !value.underlineStyle ? { underlineStyle: 'double' } : {}) })} /></Row>
        </Section>
        )}
        {tab === 'caixa' && (
        <Section>
            <Row label="Cor do contorno"><Color value={value.borderColor} fallback="#000000" onChange={(v) => onChange({ borderColor: v, ...(v && !value.borderWidth ? { borderWidth: { n: 1, u: 'px' } } : {}) })} /></Row>
            <Row label="Espessura"><LenInput value={value.borderWidth} placeholder={{ n: 1, u: 'px' }} minEm={0} maxEm={0.5} stepEm={0.01} onChange={(v) => onChange({ borderWidth: v })} /></Row>
            <Row label="Cantos arredondados"><LenInput value={value.radius} minEm={0} maxEm={2} stepEm={0.05} onChange={(v) => onChange({ radius: v })} /></Row>
            {([['Espaço em cima', 'padTop'], ['Espaço à direita', 'padRight'], ['Espaço em baixo', 'padBottom'], ['Espaço à esquerda', 'padLeft']] as const).map(([label, key]) => (
                <Row key={key} label={label}><LenInput value={value[key]} minEm={0} maxEm={1} stepEm={0.05} onChange={(v) => onChange({ [key]: v })} /></Row>
            ))}
            {([['Margem em cima', 'marginTop'], ['Margem à direita', 'marginRight'], ['Margem em baixo', 'marginBottom'], ['Margem à esquerda', 'marginLeft']] as const).map(([label, key]) => (
                <Row key={key} label={label}><LenInput value={value[key]} minEm={0} maxEm={2} stepEm={0.05} onChange={(v) => onChange({ [key]: v })} /></Row>
            ))}
        </Section>
        )}
    </>
    );
};

const PanelHeader: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <div className="px-6 py-4 min-h-[64px] border-b border-border bg-slate-50/50 flex items-center justify-between whitespace-nowrap">
        <h3 className="text-xs font-bold text-text-muted uppercase tracking-widest">Estilos de Caracteres</h3>
        <div className="flex items-center gap-1">{children}</div>
    </div>
);
const HEADER_ICON = 'p-1.5 hover:bg-slate-100 rounded-lg text-slate-400 transition-all';

// Editar um estilo de caracteres: os mesmos controlos, sobre um rascunho lido das declarações do estilo. As declarações que os
// controlos não representam (`rest`) mantêm-se ao guardar.
const SELECTION_CODEC: StyleCodec<SelectionInfo> = {
    read: (decls) => { const { selection, rest } = cssToSelection(decls); return { value: selection, rest }; },
    write: selectionToCss,
};
const StyleEditor: React.FC<{
    cls: string; css: string; onSave: (body: string, newCls: string) => string | null; onCancel: () => void;
}> = ({ cls, css, onSave, onCancel }) => {
    const { name, setName, draft, update, error, save } = useStyleDraft(charStyles, SELECTION_CODEC, cls, css, onSave);
    const change = (patch: Partial<SelectionProps>) => update({ ...draft, ...patch });
    const toggle = (format: string) =>
        update({ ...draft, formats: draft.formats.includes(format) ? draft.formats.filter((f) => f !== format) : [...draft.formats, format] });
    return (
        <>
        <PanelHeader>
            <button onClick={save} title="Guardar" aria-label="Guardar" className={`${HEADER_ICON} hover:text-emerald-600`}><Check size={16} /></button>
            <button onClick={onCancel} title="Fechar a edição" aria-label="Fechar a edição" className={`${HEADER_ICON} hover:text-slate-700`}><X size={16} /></button>
        </PanelHeader>
        <div className="flex-1 min-h-0 overflow-y-auto p-6 flex flex-col gap-8">
            <Section title="Estilo">
                <Row label="Nome">
                    <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} aria-label="Nome do estilo"
                        className="flex-1 min-w-0 h-9 rounded-lg border border-border px-2 text-sm outline-none focus:border-primary" />
                </Row>
                {error && <div className="text-xs text-rose-600">{error}</div>}
            </Section>
            <FormatFields value={draft} onToggle={toggle} onChange={change} />
        </div>
        </>
    );
};

// Estilos de caracteres: classes `.c-nome` na secção de estilos do livro; aplicam-se à seleção como <span class>. Criar um
// estilo guarda o que a seleção tem agora (formatos + aspeto) e aplica-o à seleção. Sem seleção a lista só gere os estilos.
const CharStyles: React.FC<{
    selection: SelectionInfo | null; overridden: boolean; css: string; html: string; onEdit: (edit: BlockEdit) => void; onStartEdit: (cls: string) => void; onNew: () => void;
    onCreate: (cls: string, body: string) => string | null; onDelete: (cls: string) => void;
}> = ({ selection, overridden, css, html, onEdit, onStartEdit, onNew, onCreate, onDelete }) => {
    const actions = useUserStyleActions(charStyles, css, { create: onCreate, remove: onDelete });
    const counts = useMemo(() => countClassUses(html), [html]);
    const rows = charStyles.list(css).map((cls) => {
        const on = !!selection?.formats.includes(cls);
        return {
            key: cls, label: charStyles.label(cls), on, plus: on && overridden, count: counts.get(cls) ?? 0, preview: previewStyle(css, `.${cls}`),
            onClick: selection ? () => onEdit({ target: 'inlineFormat', format: cls }) : undefined,
            onEdit: () => onStartEdit(cls), menu: actions.menu(cls, false, () => onStartEdit(cls)),
        };
    });
    return (
        <Section>
            <StyleList groups={[{ title: 'Do livro', rows }]} toolbar={
                <button type="button" onClick={onNew}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full border border-dashed border-border text-xs text-text-muted hover:text-slate-700 hover:bg-slate-50">
                    <Plus size={12} /> Criar estilo…
                </button>
            } />
            <div className="flex flex-wrap">{actions.notices}</div>
        </Section>
    );
};

// Os campos da seleção mostram também o que os estilos de caracteres aplicados lhe dão (o valor próprio da seleção vence).
function withStyleValues(sel: SelectionInfo | null, css: string): SelectionInfo | null {
    if (!sel) return sel;
    const out: Record<string, unknown> = { ...sel };
    for (const cls of charStyles.list(css)) {
        if (!sel.formats.includes(cls)) continue;
        const from = cssToSelection(readCustomStyle(css, cls)).selection;
        for (const k of Object.keys(EMPTY_SELECTION) as (keyof SelectionProps)[]) {
            const own = sel[k];
            if ((own === '' || own === null) && from[k] !== '' && from[k] !== null) out[k] = from[k];
        }
    }
    return out as unknown as SelectionInfo;
}

// A seleção tem valores próprios (não vindos de um estilo de caracteres)? É o "+" da lista.
const hasOwnValues = (sel: SelectionInfo | null) => !!sel && (Object.keys(EMPTY_SELECTION) as (keyof SelectionProps)[]).some((k) => sel[k] !== '' && sel[k] !== null);

const EMPTY_DRAFT: SelectionInfo = { ...EMPTY_SELECTION, formats: [] };

// Painel "Editor de Texto": só os caracteres selecionados — formato (negrito, itálico…), cor, fundo, tamanho, espaço entre
// letras, tipo de letra e estilos de caracteres. O parágrafo é do Mini-menu e do painel do bloco.

export const TextSidebar: React.FC<TextSidebarProps> = ({ info, css, html, onEdit, styles, onClose, width, onResize }) => {
    const { create: onCreateStyle, save: onUpdateStyle, remove: onDeleteStyle } = styles.char;
    const frame = useEditorFrame();
    const selection = withStyleValues(info.selection, css);
    const [editingCls, setEditingCls] = useState<string | null>(null);
    const [newName, setNewName] = useState<string | null>(null); // a criar um estilo: nome em curso (null = não está a criar)
    const [newError, setNewError] = useState('');
    // Sem seleção, o estilo novo define-se num rascunho (os mesmos campos); com seleção guarda o que ela tem agora.
    const [newDraft, setNewDraft] = useState<SelectionInfo>(EMPTY_DRAFT);
    const create = () => {
        const cls = charStyles.classOf(newName ?? '');
        if (!cls) return setNewError('Dá um nome ao estilo.');
        const body = selectionToCss(selection ?? newDraft);
        if (!body) return setNewError(selection ? 'A seleção não tem formato nem aspeto para guardar.' : 'Define pelo menos um formato ou aspeto.');
        const err = onCreateStyle(cls, body);
        if (err) return setNewError(err);
        if (selection) onEdit({ target: 'inlineFormat', format: cls }); // aplica já à seleção
        setNewName(null); setNewError(''); setNewDraft(EMPTY_DRAFT);
    };
    const cancelCreate = () => { setNewName(null); setNewError(''); setNewDraft(EMPTY_DRAFT); };
    return (
        <aside style={{ width, ...frame }} className="fixed right-4 top-[var(--wp-header-h,57px)] bottom-8 bg-surface rounded-2xl border border-border shadow-sm overflow-hidden flex flex-col z-40">
            <PanelResizeHandle width={width} onResize={onResize} />
            {!editingCls && (
                <PanelHeader>
                    {newName !== null && <button onClick={create} title="Criar estilo" aria-label="Criar estilo" className={`${HEADER_ICON} hover:text-emerald-600`}><Check size={16} /></button>}
                    {hasOwnValues(info.selection) && newName === null && (
                        <button onClick={() => onEdit({ target: 'selection', patch: EMPTY_SELECTION })} title="Limpar alterações locais da seleção" aria-label="Limpar alterações locais da seleção" className={`${HEADER_ICON} hover:text-text-main`}><Eraser size={16} /></button>
                    )}
                    <button onClick={newName !== null ? cancelCreate : onClose} title={newName !== null ? 'Cancelar' : undefined} className={`${HEADER_ICON} hover:text-slate-700`}><X size={16} /></button>
                </PanelHeader>
            )}
            {editingCls ? (
                <StyleEditor key={editingCls} cls={editingCls} css={css}
                    onSave={(body, newCls) => { const err = onUpdateStyle(editingCls, body, newCls); if (!err) setEditingCls(null); return err; }}
                    onCancel={() => setEditingCls(null)} />
            ) : (
                <div className="flex-1 min-h-0 overflow-y-auto p-6 flex flex-col gap-8">
                    {newName === null ? (
                        <CharStyles selection={selection} overridden={hasOwnValues(info.selection)} css={css} html={html} onEdit={onEdit} onStartEdit={setEditingCls} onNew={() => setNewName('')} onCreate={onCreateStyle} onDelete={onDeleteStyle} />
                    ) : (
                        <Section title="Novo estilo">
                            <input autoFocus placeholder="Nome (ex.: Destaque)" value={newName} aria-label="Nome do estilo" onChange={(e) => { setNewName(e.target.value); setNewError(''); }}
                                onKeyDown={(e) => { if (e.key === 'Enter') create(); if (e.key === 'Escape') cancelCreate(); }}
                                className="h-9 rounded-lg border border-border px-2 text-sm outline-none focus:border-primary" />
                            {newError && <div className="text-xs text-rose-600">{newError}</div>}
                        </Section>
                    )}
                    {selection ? (
                        <FormatFields value={selection} onToggle={(format) => onEdit({ target: 'inlineFormat', format })} onChange={(patch) => onEdit({ target: 'selection', patch })} />
                    ) : newName !== null && (
                        <FormatFields value={newDraft} onChange={(patch) => { setNewDraft({ ...newDraft, ...patch }); setNewError(''); }}
                            onToggle={(f) => setNewDraft({ ...newDraft, formats: newDraft.formats.includes(f) ? newDraft.formats.filter((x) => x !== f) : [...newDraft.formats, f] })} />
                    )}
                </div>
            )}
        </aside>
    );
};

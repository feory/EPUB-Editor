import React, { useMemo, useState } from 'react';
import { X, Plus, Eraser, ChevronLeft } from 'lucide-react';
import { PanelResizeHandle } from './PanelResizeHandle';
import { Row, Section } from './panelFields';
import { TextFields } from './textFields';
import { StyleList, type StyleRow } from './StyleList';
import { useUserStyleActions } from './userStyleActions';
import { paragraphStyles, countClassUses } from '../../../utils/user-styles';
import { readCustomStyle } from '../../../utils/book-css';
import { readRule, previewStyle } from '../../../utils/css-rule';
import { EMPTY_TEXT, textPropsFrom, textPatchToDecls, textDefaults, type TextProps } from '../editor/textProps';
import { paragraphStyleVocabulary } from '../editor/blockStyles';
import type { BlockInfo, BlockEdit } from '../editor/blockEditing';
import type { StyleCatalogue } from '../hooks/useStyleCatalogue';
import { useEditorFrame } from '../hooks/useEditorFrame';

interface ParagraphStylesSidebarProps {
    info: BlockInfo;                                                       // só interessa o bloco de texto sob o cursor
    css: string;                                                           // CSS atual do livro
    html: string;                                                          // livro inteiro: nº de usos de cada estilo
    onEdit: (edit: BlockEdit) => void;                                     // liga/desliga estilos e limpa alterações do bloco
    onTextStyle: (selector: string, patch: Partial<TextProps>) => void;    // edita a regra de um estilo no CSS do livro
    styles: StyleCatalogue;                                                // criar / guardar / apagar estilos (`styles.paragraph`)
    onClose: () => void;
    width: number;
    onResize: (width: number) => void;
}

// "Criar estilo…": botão + formulário (nome + os campos de texto) que cria a classe no CSS do livro.
// Com o formulário aberto a lista esconde-se.
interface StyleDraft { name: string; props: TextProps; error: string }

const NewStyleButton: React.FC<{ onOpen: () => void }> = ({ onOpen }) => (
    <button type="button" onClick={onOpen}
        className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full border border-dashed border-border text-xs text-text-muted hover:text-slate-700 hover:bg-slate-50">
        <Plus size={12} /> Criar estilo…
    </button>
);

const NewStyleForm: React.FC<{
    draft: StyleDraft; setDraft: (d: StyleDraft | null) => void;
    onCreate: (cls: string, body: string) => string | null; onCreated: (cls: string) => void;
}> = ({ draft, setDraft, onCreate, onCreated }) => {
    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        const cls = paragraphStyles.classOf(draft.name);
        if (!cls) return setDraft({ ...draft, error: 'Dá um nome ao estilo.' });
        // !important como as restantes classes de parágrafo do livro (.p-center…).
        const body = textPatchToDecls(draft.props).flatMap(([n, v]) => v === null ? [] : [`${n}: ${v} !important;`]).join(' ');
        if (!body) return setDraft({ ...draft, error: 'Define pelo menos um campo.' });
        const error = onCreate(cls, body);
        if (error) return setDraft({ ...draft, error });
        onCreated(cls);
        setDraft(null);
    };
    return (
        <form onSubmit={submit} className="flex flex-col gap-2 p-3 rounded-lg border border-border bg-slate-50">
            <input aria-label="Nome do estilo" autoFocus placeholder="Nome (ex.: Epígrafe)" value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value, error: '' })}
                className="px-2 py-1.5 rounded-md border border-border bg-white text-sm" />
            <TextFields value={draft.props} onChange={(patch) => setDraft({ ...draft, props: { ...draft.props, ...patch }, error: '' })} />
            {draft.error && <div className="text-xs text-rose-600">{draft.error}</div>}
            <div className="flex gap-2 justify-end">
                <button type="button" onClick={() => setDraft(null)} className="px-3 py-1.5 rounded-md text-xs text-text-muted hover:bg-slate-100">Cancelar</button>
                <button type="submit" className="px-3 py-1.5 rounded-md text-xs font-bold bg-slate-700 text-white hover:bg-slate-600">Criar e aplicar</button>
            </div>
        </form>
    );
};

// Nome de um estilo de parágrafo criado pelo utilizador: renomear = nova classe no CSS e em todos os parágrafos que a têm.
const StyleNameField: React.FC<{ cls: string; onRename: (newCls: string) => string | null }> = ({ cls, onRename }) => {
    const [name, setName] = useState(paragraphStyles.label(cls));
    const [error, setError] = useState('');
    const commit = () => {
        if (name.trim() === paragraphStyles.label(cls)) return setError('');
        const newCls = paragraphStyles.classOf(name);
        if (!newCls) return setError('Dá um nome ao estilo.');
        setError(onRename(newCls) ?? '');
    };
    return (
        <>
            <Row label="Nome">
                <input value={name} onChange={(e) => { setName(e.target.value); setError(''); }} onBlur={commit} aria-label="Nome do estilo"
                    onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setName(paragraphStyles.label(cls)); setError(''); } }}
                    className="flex-1 min-w-0 h-9 rounded-lg border border-border px-2 text-sm outline-none focus:border-primary" />
            </Row>
            {error && <div className="text-xs text-rose-600">{error}</div>}
        </>
    );
};

const HEADER_ICON = 'p-1.5 hover:bg-slate-100 rounded-lg text-slate-500 transition-all';
const hasOwnValues = (inline: TextProps) => Object.values(inline).some((v) => v !== '' && v !== null);

// Painel "Estilos de Parágrafo" (à InDesign): lista dos estilos do livro com o do bloco marcado, "+" quando o bloco tem
// valores próprios por cima, nº de usos e pesquisa. Clicar liga/desliga o estilo no bloco (combináveis); o lápis edita a
// regra do estilo para todo o projeto. Os valores próprios do bloco são do painel Edição do Bloco.
export const ParagraphStylesSidebar: React.FC<ParagraphStylesSidebarProps> = ({ info, css, html, onEdit, onTextStyle, styles, onClose, width, onResize }) => {
    const frame = useEditorFrame();
    const text = info.text;
    const tag = text?.tag ?? 'p';
    const [editing, setEditing] = useState<string | null>(null); // seletor da regra em edição (`.p-quote`, `p`…)
    const [draft, setDraft] = useState<StyleDraft | null>(null);
    const actions = useUserStyleActions(paragraphStyles, css, { create: styles.paragraph.create, remove: styles.paragraph.remove });
    const counts = useMemo(() => countClassUses(html), [html]);
    const overridden = !!text && hasOwnValues(text.inline);
    const toggle = (cls: string, on: boolean) => onEdit({ target: 'class', cls, on });

    const row = (cls: string, label: string, extra?: Partial<StyleRow>): StyleRow => {
        const on = !!text?.classes.includes(cls);
        return {
            key: cls, label, on, plus: on && overridden, count: counts.get(cls) ?? 0, preview: previewStyle(css, `.${cls}`),
            onClick: text ? () => toggle(cls, !on) : undefined, onEdit: () => setEditing(`.${cls}`), ...extra,
        };
    };
    const vocab = paragraphStyleVocabulary(css);
    const userStyles = vocab.book;
    const known = new Set(vocab.all);
    const allLabel = tag === 'p' ? 'Todos os parágrafos' : `Todos os títulos ${tag.slice(1)}`;
    const groups = [
        { title: 'Básico', rows: [{ key: tag, label: allLabel, onEdit: () => setEditing(tag) }] },
        { title: 'Base', rows: vocab.base.map((cls) => row(cls, vocab.label(cls))) },
        { title: 'Do livro', rows: userStyles.map((cls) => row(cls, cls, { menu: actions.menu(cls, false, () => setEditing(`.${cls}`)) })) },
        // Classes do bloco sem estilo (p.ex. vindas da importação, ou com a regra perdida): sem linha não se tiram; o lápis (re)cria a regra.
        { title: 'Outras neste bloco', rows: (text?.classes ?? []).filter((c) => !known.has(c)).map((c) => row(c, c)) },
    ];

    const editingCls = editing?.startsWith('.') ? editing.slice(1) : null;
    const editingLabel = editing === tag ? allLabel : (editingCls ? vocab.label(editingCls) : '');
    return (
        <aside style={{ width, ...frame }} className="fixed right-4 top-[var(--wp-header-h,57px)] bottom-8 bg-surface rounded-2xl border border-border shadow-sm overflow-hidden flex flex-col z-40">
            <PanelResizeHandle width={width} onResize={onResize} />
            <div className="px-6 py-4 min-h-[64px] border-b border-border bg-slate-50/50 flex items-center justify-between whitespace-nowrap">
                <div className="flex items-center gap-2 min-w-0">
                    {editing && <button onClick={() => setEditing(null)} title="Voltar à lista" aria-label="Voltar à lista" className={`${HEADER_ICON} hover:text-text-main`}><ChevronLeft size={16} /></button>}
                    <h3 className="text-xs font-bold text-text-muted uppercase tracking-widest truncate">Estilos de Parágrafo</h3>
                </div>
                <div className="flex items-center gap-1">
                    {!editing && overridden && (
                        <button onClick={() => onEdit({ target: 'text', patch: EMPTY_TEXT })} title="Limpar alterações locais do bloco" aria-label="Limpar alterações locais do bloco"
                            className={`${HEADER_ICON} hover:text-text-main`}><Eraser size={16} /></button>
                    )}
                    <button onClick={onClose} aria-label="Fechar" className={`${HEADER_ICON} hover:text-slate-700`}><X size={16} /></button>
                </div>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-6 flex flex-col gap-6">
                {editing ? (
                    <Section title={editingLabel}>
                        {editingCls && userStyles.includes(editingCls) && (
                            <StyleNameField key={`nome-${editingCls}`} cls={editingCls} onRename={(newCls) => {
                                const err = styles.paragraph.save(editingCls, readCustomStyle(css, editingCls), newCls);
                                if (!err) setEditing(`.${newCls}`);
                                return err;
                            }} />
                        )}
                        <TextFields key={editing} value={textPropsFrom(readRule(css, editing))} defaults={textDefaults(css, tag)} onChange={(patch) => onTextStyle(editing, patch)} />
                    </Section>
                ) : draft ? (
                    <NewStyleForm draft={draft} setDraft={setDraft} onCreate={styles.paragraph.create} onCreated={(cls) => { if (text) toggle(cls, true); }} />
                ) : (
                    <>
                        {!text && <p className="text-xs text-text-muted">Põe o cursor num parágrafo ou título para aplicar estilos.</p>}
                        <StyleList groups={groups} toolbar={<NewStyleButton onOpen={() => setDraft({ name: '', props: EMPTY_TEXT, error: '' })} />} />
                        <div className="flex flex-wrap">{actions.notices}</div>
                    </>
                )}
            </div>
        </aside>
    );
};

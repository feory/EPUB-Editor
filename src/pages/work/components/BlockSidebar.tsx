import React, { useState } from 'react';
import { X, Check, RotateCcw, Grid2x2, Plus } from 'lucide-react';
import { PanelResizeHandle } from './PanelResizeHandle';
import { Row, Select, Section, Color, Num } from './panelFields';
import { TextFields } from './textFields';
import { useUserStyleActions } from './userStyleActions';
import { TableSection } from './TableSection';
import { BOX_VARIANTS, boxToCss, cssToBox, type BoxProps, type BoxBorderStyle } from '../editor/boxProps';
import { boxStyles } from '../../../utils/user-styles';
import type { StyleCatalogue, StyleSet } from '../hooks/useStyleCatalogue';
import { useEditorFrame } from '../hooks/useEditorFrame';
import { useStyleDraft, type StyleCodec } from './useStyleDraft';
import { EMPTY_TEXT, textDefaults } from '../editor/textProps';
import type { BlockInfo, BlockEdit } from '../editor/blockEditing';
import { GRID_RATIOS, EMPTY_GRID, type GridProps } from '../editor/gridProps';
import { IMAGE_ALIGNS, EMPTY_IMAGE, type ImageProps } from '../editor/imageProps';

interface BlockSidebarProps {
    initialTab?: 'bloco' | 'caixa';                   // separador com que abre (só conta dentro de uma caixa; o pai remonta o painel a cada pedido)
    tableOnly?: boolean;                              // painel "Tabela" (botão próprio na barra lateral): só a tabela sob o cursor
    info: BlockInfo;                                  // caixa / bloco de texto sob o cursor
    css: string;                                      // CSS atual do livro (estilos de caixa, valores herdados)
    onEdit: (edit: BlockEdit) => void;                                     // edita o que está sob o cursor
    styles: StyleCatalogue;                                                // criar / guardar / apagar estilos de caixa (`styles.box`)
    onClose: () => void;
    width: number;
    onResize: (width: number) => void;
}

// Sem valores próprios: a caixa volta ao que o CSS do livro define para .box.
const RESET: BoxProps = { variant: '', classes: [], background: '', color: '', borderColor: '', borderWidth: null, borderStyle: '', radius: null, padding: null, marginY: null, width: null };

const BORDER_STYLES: Array<[BoxBorderStyle, string]> = [['', 'Padrão'], ['solid', 'Sólido'], ['dashed', 'Tracejado'], ['dotted', 'Pontilhado']];

// Os controlos de aspeto da caixa: servem uma caixa do texto (escrevem no editor) e o editor de um estilo (escrevem num rascunho).
const BoxFields: React.FC<{ box: BoxProps; onChange: (patch: Partial<BoxProps>) => void; withVariant?: boolean }> = ({ box, onChange, withVariant = true }) => (
    <>
        {withVariant && <Row label="Tipo"><Select value={box.variant} options={BOX_VARIANTS} onChange={variant => onChange({ variant })} /></Row>}
        <Row label="Cor de fundo"><Color value={box.background} fallback="#ffffff" onChange={background => onChange({ background })} /></Row>
        <Row label="Cor do texto"><Color value={box.color} fallback="#000000" onChange={color => onChange({ color })} /></Row>
        <Row label="Cor do contorno"><Color value={box.borderColor} fallback="#000000" onChange={borderColor => onChange({ borderColor })} /></Row>
        <Row label="Espessura do contorno"><Num value={box.borderWidth} unit="px" min={0} max={10} onChange={borderWidth => onChange({ borderWidth })} /></Row>
        <Row label="Estilo do contorno"><Select value={box.borderStyle} options={BORDER_STYLES} onChange={borderStyle => onChange({ borderStyle })} /></Row>
        <Row label="Cantos arredondados"><Num value={box.radius} unit="px" min={0} max={40} onChange={radius => onChange({ radius })} /></Row>
        <Row label="Espaço interior"><Num value={box.padding} unit="em" min={0} max={5} step={0.1} onChange={padding => onChange({ padding })} /></Row>
        <Row label="Margem cima/baixo"><Num value={box.marginY} unit="em" min={0} max={5} step={0.1} onChange={marginY => onChange({ marginY })} /></Row>
        <Row label="Largura"><Num value={box.width} unit="%" min={30} max={100} onChange={width => onChange({ width })} /></Row>
    </>
);

// Valores próprios da caixa que passam para o estilo ao criá-lo (a caixa fica só com a classe).
const OWN_STYLE: Partial<BoxProps> = { background: '', color: '', borderColor: '', borderWidth: null, borderStyle: '', radius: null, padding: null, marginY: null, width: null };

// Estilos de caixa: classes `.b-nome` na secção de estilos do livro; aplicam-se à caixa como classe. Criar um estilo guarda o
// aspeto que a caixa tem agora e aplica-o à caixa.
const BoxStyles: React.FC<{
    box: BoxProps; css: string; onChange: (patch: Partial<BoxProps>) => void; onStartEdit: (cls: string) => void;
    onCreate: (cls: string, body: string) => string | null; onDelete: (cls: string) => void;
    canApply?: boolean; // false = sem caixa sob o cursor: os estilos só se criam/editam, não se aplicam
    draftFields?: React.ReactNode; // aspeto do estilo novo, mostrado só enquanto se cria
    onWrap?: (cls: string) => void; // sem caixa, com um bloco sob o cursor: clicar no estilo põe o bloco numa caixa com ele
}> = ({ box, css, onChange, onStartEdit, onCreate, onDelete, canApply = true, draftFields, onWrap }) => {
    const [name, setName] = useState<string | null>(null); // a criar: nome em curso (null = não está a criar)
    const [error, setError] = useState('');
    const actions = useUserStyleActions(boxStyles, css, { create: onCreate, remove: onDelete });
    const create = () => {
        const cls = boxStyles.classOf(name ?? '');
        if (!cls) return setError('Dá um nome ao estilo.');
        const body = boxToCss(box);
        if (!body) return setError(canApply ? 'A caixa não tem aspeto próprio para guardar.' : 'Define pelo menos um aspeto.');
        const err = onCreate(cls, body);
        if (err) return setError(err);
        onChange(canApply ? { ...OWN_STYLE, classes: [...box.classes, cls] } : OWN_STYLE); // sem caixa: só limpa o rascunho
        setName(null); setError('');
    };
    const toggle = (cls: string, on: boolean) => onChange({ classes: on ? box.classes.filter((c) => c !== cls) : [...box.classes, cls] });
    return (
        <Section title="Estilos">
            <div className="flex flex-wrap items-center gap-1.5">
                {boxStyles.list(css).map((cls) => {
                    const on = box.classes.includes(cls);
                    return (
                        <span key={cls} className={`relative inline-flex items-center h-8 rounded-full border text-xs transition-colors ${on ? 'bg-slate-700 border-slate-700 text-white' : 'border-border text-text-main hover:bg-slate-50'}`}>
                            <button type="button" aria-pressed={on} disabled={!canApply && !onWrap} onClick={() => (canApply ? toggle(cls, on) : onWrap?.(cls))}
                                title={canApply ? undefined : onWrap ? 'Pôr o bloco numa caixa com este estilo' : undefined}
                                className="h-full pl-3 pr-2 rounded-l-full disabled:cursor-default">{boxStyles.label(cls)}</button>
                            {actions.menu(cls, on, () => onStartEdit(cls))}
                        </span>
                    );
                })}
                {name === null && (
                    <button type="button" onClick={() => setName('')}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full border border-dashed border-border text-xs text-text-muted hover:text-slate-700 hover:bg-slate-50">
                        <Plus size={12} /> Criar estilo…
                    </button>
                )}
            </div>
            {name !== null && (
                <div className="flex gap-2">
                    <input autoFocus placeholder="Nome (ex.: Destaque)" value={name} aria-label="Nome do estilo" onChange={(e) => { setName(e.target.value); setError(''); }}
                        onKeyDown={(e) => { if (e.key === 'Enter') create(); if (e.key === 'Escape') { setName(null); setError(''); } }}
                        className="flex-1 min-w-0 h-9 rounded-lg border border-border px-2 text-sm outline-none focus:border-primary" />
                    <button type="button" onClick={create} title="Criar estilo" aria-label="Criar estilo" className="h-9 w-9 flex items-center justify-center rounded-lg border border-border text-slate-500 hover:text-emerald-600"><Check size={16} /></button>
                    <button type="button" onClick={() => { setName(null); setError(''); }} title="Cancelar" aria-label="Cancelar" className="h-9 w-9 flex items-center justify-center rounded-lg border border-border text-slate-500 hover:text-rose-500"><X size={16} /></button>
                </div>
            )}
            {name !== null && draftFields}
            <div className="flex flex-wrap">{actions.notices}</div>
            {error && <div className="text-xs text-rose-600">{error}</div>}
        </Section>
    );
};

// Editar um estilo de caixa: os mesmos controlos, sobre um rascunho (useStyleDraft: pré-visualização ao vivo, `rest` mantém-se).
const BOX_CODEC: StyleCodec<BoxProps> = {
    read: (decls) => { const { box, rest } = cssToBox(decls); return { value: box, rest }; },
    write: boxToCss,
};
const BoxStyleEditor: React.FC<{
    cls: string; css: string; onSave: (body: string, newCls: string) => string | null; onCancel: () => void;
}> = ({ cls, css, onSave, onCancel }) => {
    const { name, setName, draft, update, error, save } = useStyleDraft(boxStyles, BOX_CODEC, cls, css, onSave);
    return (
        <Section title="Editar estilo">
            <Row label="Nome">
                <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} aria-label="Nome do estilo"
                    className="flex-1 min-w-0 h-9 rounded-lg border border-border px-2 text-sm outline-none focus:border-primary" />
            </Row>
            <BoxFields box={draft} withVariant={false} onChange={(patch) => update({ ...draft, ...patch })} />
            {error && <div className="text-xs text-rose-600">{error}</div>}
            <div className="flex gap-2">
                <button type="button" onClick={save} className="h-8 px-3 rounded-lg bg-slate-700 text-white text-xs hover:bg-slate-800">Guardar</button>
                <button type="button" onClick={onCancel} className="h-8 px-3 rounded-lg border border-border text-xs hover:bg-slate-50">Cancelar</button>
            </div>
        </Section>
    );
};

const BoxSection: React.FC<{
    box: BoxProps; css: string; onChange: (patch: Partial<BoxProps>) => void;
    styles: StyleSet;
    standalone?: boolean; // sem caixa: `box` é o rascunho do aspeto de um estilo novo
    onWrap?: (cls: string) => void;
}> = ({ box, css, onChange, styles, standalone = false, onWrap }) => {
    const [editing, setEditing] = useState<string | null>(null);
    if (editing) {
        return <BoxStyleEditor key={editing} cls={editing} css={css} onCancel={() => setEditing(null)}
            onSave={(body, newCls) => { const err = styles.save(editing, body, newCls); if (!err) setEditing(null); return err; }} />;
    }
    return (
        <>
            <BoxStyles box={box} css={css} onChange={onChange} onStartEdit={setEditing} onCreate={styles.create} onDelete={styles.remove} canApply={!standalone} onWrap={onWrap}
                draftFields={standalone && <BoxFields box={box} withVariant={false} onChange={onChange} />} />
            {!standalone && <Section title="Caixa"><BoxFields box={box} onChange={onChange} /></Section>}
        </>
    );
};

const ImageSection: React.FC<{ image: ImageProps; onChange: (patch: Partial<ImageProps>) => void }> = ({ image, onChange }) => {
    const [alt, setAlt] = useState<string | null>(null); // rascunho: só grava ao sair/Enter (1 passo de undo)
    const commitAlt = () => { if (alt !== null && alt !== image.alt) onChange({ alt }); setAlt(null); };
    return (
        <Section title="Imagem">
            <Row label="Alinhamento"><Select value={image.align} options={IMAGE_ALIGNS} onChange={align => onChange({ align })} /></Row>
            <Row label="Largura"><Num value={image.width} unit="%" min={5} max={100} onChange={width => onChange({ width })} /></Row>
            <Row label="Margem em cima"><Num value={image.marginTop} unit="em" min={0} max={10} step={0.1} onChange={marginTop => onChange({ marginTop })} /></Row>
            <Row label="Margem em baixo"><Num value={image.marginBottom} unit="em" min={0} max={10} step={0.1} onChange={marginBottom => onChange({ marginBottom })} /></Row>
            <Row label="Deslocamento vertical"><Num value={image.offsetY} unit="px" min={-200} max={200} onChange={offsetY => onChange({ offsetY })} /></Row>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-text-main">
                <span>Texto alternativo</span>
                <textarea rows={2} value={alt ?? image.alt} placeholder="Descreve a imagem (acessibilidade)"
                    onChange={e => setAlt(e.target.value)} onBlur={commitAlt}
                    onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitAlt(); } }}
                    className="w-full rounded-lg border border-border px-2 py-1.5 text-sm outline-none focus:border-primary resize-none" />
            </label>
        </Section>
    );
};

const GridSection: React.FC<{
    grid: GridProps; onChange: (patch: Partial<GridProps>) => void; onApplyToCells: () => void;
}> = ({ grid, onChange, onApplyToCells }) => (
    <Section title="Grelha">
        <Row label="Proporção"><Select value={grid.ratio} options={GRID_RATIOS} onChange={ratio => onChange({ ratio })} /></Row>
        <Row label="Espaço entre células"><Num value={grid.gap} unit="em" min={0} max={6} step={0.1} onChange={gap => onChange({ gap })} /></Row>
        <Row label="Cor de fundo"><Color value={grid.background} fallback="#ffffff" onChange={background => onChange({ background })} /></Row>
        <Row label="Cor do contorno"><Color value={grid.borderColor} fallback="#000000" onChange={borderColor => onChange({ borderColor })} /></Row>
        <Row label="Espessura do contorno"><Num value={grid.borderWidth} unit="px" min={0} max={10} onChange={borderWidth => onChange({ borderWidth })} /></Row>
        <Row label="Estilo do contorno"><Select value={grid.borderStyle} options={BORDER_STYLES} onChange={borderStyle => onChange({ borderStyle })} /></Row>
        <Row label="Cantos arredondados"><Num value={grid.radius} unit="px" min={0} max={40} onChange={radius => onChange({ radius })} /></Row>
        <Row label="Espaço interior"><Num value={grid.padding} unit="em" min={0} max={5} step={0.1} onChange={padding => onChange({ padding })} /></Row>
        <p className="text-xs text-text-muted">A linha tracejada cinzenta é só do editor. Em ecrãs estreitos as células passam a uma por linha.</p>
        <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onApplyToCells} title="Copia contorno, cantos e fundo a cada célula da grelha"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border text-sm font-medium text-text-muted hover:bg-slate-50 transition-colors">
                <Grid2x2 size={16} />
                <span>Aplicar às células</span>
            </button>
        </div>
    </Section>
);

export const BlockSidebar: React.FC<BlockSidebarProps> = ({ initialTab, tableOnly = false, info, css, onEdit, styles, onClose, width, onResize }) => {
    const frame = useEditorFrame();
    const [tab, setTab] = useState<'bloco' | 'caixa' | 'tabela'>(initialTab ?? 'bloco');
    // Separadores: só os que há sob o cursor; o pedido que não existe cai no primeiro.
    const tabs = ([
        ['bloco', 'Bloco', !tableOnly && !!(info.text || info.image || info.grid)],
        ['caixa', 'Caixa', !tableOnly && !!info.box],
        ['tabela', 'Tabela', tableOnly && !!info.table],
    ] as const).filter(([, , has]) => has);
    const shownTab = tabs.some(([k]) => k === tab) ? tab : tabs[0]?.[0];
    const showBox = shownTab === 'caixa';
    const boxStylesOnly = !tableOnly && tab === 'caixa' && !info.box; // aberto pelo botão Caixa fora de uma caixa: criar/editar estilos de caixa
    const [boxDraft, setBoxDraft] = useState<BoxProps>(RESET);
    // Repor: tudo o que o painel mostra com valores próprios (os estilos do livro são do painel Estilos de Parágrafo).
    const canReset = !tableOnly && !!(info.box || info.image || info.grid || info.text); // a tabela tem o seu Repor
    const reset = () => {
        if (info.image) onEdit({ target: 'image', patch: { ...EMPTY_IMAGE, align: info.image.align, alt: info.image.alt } });
        if (info.text) onEdit({ target: 'text', patch: EMPTY_TEXT });
        if (info.grid) onEdit({ target: 'grid', patch: EMPTY_GRID });
        if (info.box) onEdit({ target: 'box', patch: RESET });
    };
    return (
    <aside style={{ width, ...frame }} className="fixed right-4 top-[var(--wp-header-h,57px)] bottom-8 bg-surface rounded-2xl border border-border shadow-sm overflow-hidden flex flex-col z-40">
        <PanelResizeHandle width={width} onResize={onResize} />
        <div className="px-6 py-4 min-h-[64px] border-b border-border bg-slate-50/50 flex items-center justify-between whitespace-nowrap">
            <h3 className="text-xs font-bold text-text-muted uppercase tracking-widest">{tableOnly ? 'Tabela' : 'Edição do Bloco'}</h3>
            <div className="flex items-center gap-1">
                {canReset && <button onClick={reset} title="Repor" aria-label="Repor" className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-400 hover:text-text-main transition-all"><RotateCcw size={16} /></button>}
                <button aria-label="Fechar" title="Fechar" onClick={onClose} className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-500 hover:text-slate-700 transition-all"><X size={16} /></button>
            </div>
        </div>
        {boxStylesOnly ? (
            <div className="flex-1 min-h-0 overflow-y-auto p-6 flex flex-col gap-8">
                <BoxSection box={boxDraft} css={css} onChange={(patch) => setBoxDraft((d) => ({ ...d, ...patch }))} styles={styles.box} standalone
                    onWrap={(cls) => onEdit({ target: 'boxWrap', cls })} />{/* sem bloco sob o cursor/seleção não faz nada */}
            </div>
        ) : !tabs.length ? (
            <div className="flex-1 flex items-center justify-center px-10 text-center text-sm text-text-muted">
                {tableOnly ? 'Põe o cursor numa tabela para a editar.' : 'Põe o cursor num parágrafo, título ou caixa, ou seleciona uma imagem, para editar os seus atributos.'}
            </div>
        ) : (
            <div className="flex-1 min-h-0 overflow-y-auto p-6 flex flex-col gap-8">
                {tabs.length > 1 && (
                    <div className="flex rounded-lg border border-border p-0.5 bg-slate-50" role="tablist">
                        {tabs.map(([k, label]) => (
                            <button key={k} type="button" role="tab" aria-selected={shownTab === k} onClick={() => setTab(k)}
                                className={`flex-1 px-2 py-1.5 rounded-md text-xs font-bold transition-colors ${shownTab === k ? 'bg-white shadow-sm text-slate-800' : 'text-text-muted hover:text-slate-700'}`}>{label}</button>
                        ))}
                    </div>
                )}
                {shownTab === 'tabela' && info.table && <TableSection table={info.table} onEdit={onEdit} />}
                {shownTab === 'bloco' && info.image && <ImageSection image={info.image} onChange={(patch) => onEdit({ target: 'image', patch })} />}
                {shownTab === 'bloco' && info.text && (
                    <Section>
                        <TextFields value={info.text.inline} defaults={textDefaults(css, info.text.tag)} onChange={(patch) => onEdit({ target: 'text', patch })}
                            classes={info.text.classes} onToggleClass={(cls, on) => onEdit({ target: 'class', cls, on })} />
                    </Section>
                )}
                {shownTab === 'bloco' && info.grid && <GridSection grid={info.grid} onChange={(patch) => onEdit({ target: 'grid', patch })} onApplyToCells={() => onEdit({ target: 'gridCells' })} />}
                {showBox && info.box && <BoxSection box={info.box} css={css} onChange={(patch) => onEdit({ target: 'box', patch })} styles={styles.box} />}
            </div>
        )}
    </aside>
    );
};

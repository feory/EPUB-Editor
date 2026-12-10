import React, { useState, useRef, useEffect } from 'react';
import { Check } from 'lucide-react';
import { Row, Select, Color, LenInput } from './panelFields';
import type { TextProps, TextAlign } from '../editor/textProps';

// Campos de texto de um parágrafo/título: servem os valores próprios do bloco (Edição do Bloco) e a regra de um estilo do
// livro (Estilos de Parágrafo).

const ALIGNS: Array<[TextAlign, string]> = [['', 'Padrão'], ['left', 'Esquerda'], ['center', 'Centro'], ['right', 'Direita'], ['justify', 'Justificado']];

// Formato do texto: combinável; marcado = valor CSS, desmarcado = herda ('').
const FORMATS: Array<[keyof TextProps, string, string]> = [
    ['fontWeight', 'bold', 'Negrito'], ['fontStyle', 'italic', 'Itálico'],
    ['fontVariant', 'small-caps', 'Versaletes'], ['textTransform', 'uppercase', 'Maiúsculas'],
];

// Estilos de parágrafo que já dão negrito/itálico/maiúsculas: contam como marcados no Formato.
const CLASS_FORMATS: Record<string, Array<keyof TextProps>> = {
    'p-bold': ['fontWeight'], 'p-italic': ['fontStyle'], 'p-bold-italic': ['fontWeight', 'fontStyle'], 'p-uppercase': ['textTransform'],
};
const classesGiving = (key: keyof TextProps, classes: string[]) => classes.filter((c) => CLASS_FORMATS[c]?.includes(key));

// Combobox de escolha múltipla: o botão resume o que está ligado, a lista tem uma caixa por opção.
const FormatCombo: React.FC<{
    value: TextProps; classes: string[]; onChange: (patch: Partial<TextProps>) => void; onToggleClass?: (cls: string, on: boolean) => void;
}> = ({ value, classes, onChange, onToggleClass }) => {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
        document.addEventListener('mousedown', away);
        return () => document.removeEventListener('mousedown', away);
    }, [open]);
    const isOn = (key: keyof TextProps, css: string) => value[key] === css || classesGiving(key, classes).length > 0;
    const toggle = (key: keyof TextProps, css: string, on: boolean) => {
        if (on) return onChange({ [key]: css });
        onChange({ [key]: '' });
        // Desmarcar tira também o estilo de parágrafo que dava este formato (p-bold-italic mantém a outra metade).
        classesGiving(key, classes).forEach((c) => {
            onToggleClass?.(c, false);
            if (c === 'p-bold-italic') onToggleClass?.(key === 'fontWeight' ? 'p-italic' : 'p-bold', true);
        });
    };
    const on = FORMATS.filter(([key, css]) => isOn(key, css)).map(([, , label]) => label);
    return (
        <div className="flex items-center justify-between gap-3 text-sm font-medium text-text-main">
            <span>Formato</span>
            <div ref={ref} className="relative w-44">
                <button type="button" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}
                    className="select-chevron w-full h-9 rounded-lg border border-border pl-2 pr-8 text-sm text-left truncate outline-none focus:border-primary">
                    {on.join(', ') || 'Padrão'}
                </button>
                {open && (
                    <div role="listbox" aria-multiselectable className="absolute right-0 top-10 z-10 w-full rounded-lg border border-border bg-white shadow-md p-1">
                        {FORMATS.map(([key, css, label]) => (
                            <label key={key} className="flex items-center gap-2 px-2 py-1.5 rounded-md text-sm font-normal cursor-pointer hover:bg-slate-50">
                                <input type="checkbox" className="sr-only peer" checked={isOn(key, css)} onChange={(e) => toggle(key, css, e.target.checked)} />
                                <span className="w-4 h-4 flex items-center justify-center rounded border border-slate-400 bg-white text-white peer-checked:bg-slate-700 peer-checked:border-slate-700 peer-focus-visible:ring-2 peer-focus-visible:ring-primary">
                                    {isOn(key, css) && <Check size={12} strokeWidth={3} />}
                                </span>
                                <span className={isOn(key, css) ? 'font-semibold' : ''}>{label}</span>
                            </label>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};

export const TextFields: React.FC<{
    value: TextProps; defaults?: Partial<TextProps>; onChange: (patch: Partial<TextProps>) => void;
    classes?: string[]; onToggleClass?: (cls: string, on: boolean) => void;
}> = ({ value, defaults, onChange, classes = [], onToggleClass }) => (
    <>
        <Row label="Cor do texto"><Color value={value.color} fallback="#000000" onChange={color => onChange({ color })} /></Row>
        <Row label="Cor de fundo"><Color value={value.background} fallback="#ffffff" onChange={background => onChange({ background })} /></Row>
        <Row label="Alinhamento"><Select value={value.align} options={ALIGNS} onChange={align => onChange({ align })} /></Row>
        <FormatCombo value={value} classes={classes} onChange={onChange} onToggleClass={onToggleClass} />
        <Row label="Recuo da 1.ª linha"><LenInput value={value.indent} placeholder={defaults?.indent} minEm={-10} maxEm={20} stepEm={0.1} onChange={indent => onChange({ indent: indent })} /></Row>
        <Row label="Margem esquerda"><LenInput value={value.marginLeft} placeholder={defaults?.marginLeft} minEm={0} maxEm={20} stepEm={0.1} onChange={marginLeft => onChange({ marginLeft: marginLeft })} /></Row>
        <Row label="Tamanho do texto"><LenInput value={value.fontSize} placeholder={defaults?.fontSize} minEm={0.5} maxEm={4} stepEm={0.05} onChange={fontSize => onChange({ fontSize: fontSize })} /></Row>
        <Row label="Entrelinha"><LenInput value={value.lineHeight} placeholder={defaults?.lineHeight} minEm={0.8} maxEm={4} stepEm={0.1} onChange={lineHeight => onChange({ lineHeight: lineHeight })} /></Row>
        <Row label="Margem em cima"><LenInput value={value.marginTop} placeholder={defaults?.marginTop} minEm={0} maxEm={10} stepEm={0.1} onChange={marginTop => onChange({ marginTop: marginTop })} /></Row>
        <Row label="Margem em baixo"><LenInput value={value.marginBottom} placeholder={defaults?.marginBottom} minEm={0} maxEm={10} stepEm={0.1} onChange={marginBottom => onChange({ marginBottom: marginBottom })} /></Row>
    </>
);


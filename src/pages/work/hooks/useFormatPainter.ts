import { useEffect, useState } from 'react';
import { useLive } from '../../../hooks/useLive';
import { paragraphStyleVocabulary } from '../editor/blockStyles';
import type { BlockInfo, BlockEdit } from '../editor/blockEditing';

export type FormatPainter = Extract<BlockEdit, { target: 'format' }>;

// Conta-gotas (InDesign): carregar copia os estilos e os valores próprios do bloco sob o cursor; carregado, cada clique
// num bloco do editor aplica-os. Esc (na página ou no editor) ou carregar de novo descarregam.
export function useFormatPainter(
    text: BlockInfo['text'],
    css: string,
    onEdit: (edit: BlockEdit) => void,
    startFormatPainter: (onClick: () => void, onEscape: () => void) => () => void,
) {
    const [painter, setPainter] = useState<FormatPainter | null>(null);
    const onEditRef = useLive(onEdit);
    useEffect(() => {
        if (!painter) return;
        const stop = startFormatPainter(() => onEditRef.current(painter), () => setPainter(null));
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setPainter(null); };
        document.addEventListener('keydown', esc);
        return () => { stop(); document.removeEventListener('keydown', esc); };
    }, [painter, startFormatPainter, onEditRef]);
    const toggle = () => {
        if (painter) return setPainter(null);
        if (!text) return;
        const { all } = paragraphStyleVocabulary(css);
        setPainter({ target: 'format', classes: text.classes.filter((c) => all.includes(c)), managed: all, inline: text.inline });
    };
    const label = painter ? painter.classes.map(paragraphStyleVocabulary(css).label).join(', ') || 'sem estilos' : '';
    return { painter, canLoad: !!text, toggle, label };
}

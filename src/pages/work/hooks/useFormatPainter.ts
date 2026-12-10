import { useEffect, useState } from 'react';
import { useLive } from '../../../hooks/useLive';
import { paragraphStyles } from '../../../utils/user-styles';
import { BLOCK_CLASS_STYLES } from '../editor/blockStyles';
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
        const managed = [...BLOCK_CLASS_STYLES.map((s) => s.format), ...paragraphStyles.list(css)];
        setPainter({ target: 'format', classes: text.classes.filter((c) => managed.includes(c)), managed, inline: text.inline });
    };
    const label = painter ? painter.classes.map((c) => BLOCK_CLASS_STYLES.find((s) => s.format === c)?.label ?? c).join(', ') || 'sem estilos' : '';
    return { painter, canLoad: !!text, toggle, label };
}

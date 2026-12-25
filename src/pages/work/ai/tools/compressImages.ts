import { COMPRESS_LIMITS } from '../../../../../shared/ai-contract.js';
import type { AiTool } from './aiTool';

/** O que o utilizador confirma antes de comprimir. */
export interface CompressChoice { maxWidth: number; quality: number }

const within = (n: number, { min, max }: { min: number; max: number }) => n >= min && n <= max;

/** Oferece o botão Confirmar para comprimir as imagens. Nunca comprime: não há volta atrás, por isso quem o faz é o utilizador. */
export const compressImagesTool: AiTool = {
    name: 'compress_images',
    run(input, { workspace, offerCompress }) {
        if (workspace.readOnly()) return { content: 'Modo leitura: não se podem comprimir as imagens.', is_error: true };
        const { maxWidth: width, quality: q } = COMPRESS_LIMITS;
        const maxWidth = typeof input.max_width === 'number' ? input.max_width : width.default;
        const quality = typeof input.quality === 'number' ? input.quality : q.default;
        if (!within(maxWidth, width) || !within(quality, q)) return { content: `Valores fora dos limites: largura ${width.min}–${width.max}, qualidade ${q.min}–${q.max}.`, is_error: true };
        offerCompress({ maxWidth, quality });
        return { content: JSON.stringify({ larguraMaxima: maxWidth, qualidadeJpegWebp: quality, nota: 'A interface mostra o botão Confirmar. Nada mudou: as imagens só se comprimem quando o utilizador carregar, e não há volta atrás, só reimportando as originais. Di-lo. A poupança aparece na conversa depois disso.' }) };
    },
};

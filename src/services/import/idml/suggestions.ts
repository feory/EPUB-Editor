// Sugestão de estilos da IA na importação IDML (ImportOptionsModal → /ai-idml-styles): aplica as sugestões ao mapeamento da
// modal. Estilos novos passam pela mesma validação dos estilos da IA no editor (planStyles: propriedades e valores permitidos,
// nome que não é classe do editor); um inválido fica com o destino que tinha e leva o erro para a linha.
import type { DocxStyleMapping, DocxStyleTarget } from '../document-importer';
import type { IdmlStyleSuggestion } from '../../../api/ebooks-api';
import { planStyles } from '../../../utils/book-styles';
import { createCustomStyle } from '../../../utils/book-css';
import { IDML_STYLE_TARGETS } from '../../../../shared/ai-contract.js';

export interface SuggestionResult {
    mapping: DocxStyleMapping;
    /** Estilos novos sugeridos, por estilo do IDML (a modal oferece-os no <select> mesmo depois de se escolher outro destino). */
    customs: Record<string, { cls: string; body: string }>;
    errors: Record<string, string>;
    why: Record<string, string>;
}

/** Tamanhos do texto que o editor já usa (corpo, p-small/p-quote/legendas, h3, h2, h1), em em. */
const EDITOR_SIZES = [0.85, 1, 1.17, 1.5, 1.8];

/** O `font-size` de um estilo novo passa ao tamanho do editor mais próximo; 1em (o corpo) e unidades absolutas saem do estilo. */
export function snapFontSize(props: Record<string, string>): Record<string, string> {
    const v = props['font-size'];
    if (v === undefined) return props;
    const rest = { ...props };
    delete rest['font-size'];
    const m = /^\s*(\d*\.?\d+)\s*(em|rem|%)\s*$/.exec(v);
    if (!m) return rest;
    const em = m[2] === '%' ? Number(m[1]) / 100 : Number(m[1]);
    const near = EDITOR_SIZES.reduce((a, b) => Math.abs(b - em) < Math.abs(a - em) ? b : a);
    return near === 1 ? rest : { 'font-size': `${near}em`, ...rest };
}

/** `css`: o CSS com que o livro fica ao importar (o do editor), para os nomes novos não colidirem com nada. */
export function applyIdmlSuggestions(mapping: DocxStyleMapping, suggestions: Record<string, IdmlStyleSuggestion>, css: string): SuggestionResult {
    const out: SuggestionResult = { mapping: { ...mapping }, customs: {}, errors: {}, why: {} };
    const byName = new Map<string, { cls: string; body: string }>();
    for (const [id, s] of Object.entries(suggestions)) {
        if (!(id in mapping)) continue;
        if (s.why) out.why[id] = s.why;
        const flags = { centered: s.centered ?? false, top: s.top ?? false };
        const props = s.new && snapFontSize(s.new.props);
        if (s.new && props && Object.keys(props).length) {
            // A IA deu o mesmo nome a outro estilo do IDML (mesmo aspeto): partilham a classe já criada.
            const shared = byName.get(s.new.name.trim().toLowerCase());
            if (shared) {
                out.customs[id] = shared;
                out.mapping[id] = { ...mapping[id], target: mapping[id].target, ...flags, custom: shared };
                continue;
            }
            const { planned, errors } = planStyles([{ name: s.new.name, props }], css);
            const p = planned[0];
            const res = p && createCustomStyle(css, p.cls, p.body);
            if (p && res && 'css' in res) {
                css = res.css;
                out.customs[id] = p;
                byName.set(s.new.name.trim().toLowerCase(), p);
                out.mapping[id] = { ...mapping[id], target: mapping[id].target, ...flags, custom: p };
                continue;
            }
            out.errors[id] = (errors[0] ?? 'estilo inválido').replace(/^estilo 1: /, '');
            continue;
        }
        if ((IDML_STYLE_TARGETS as readonly string[]).includes(s.target)) out.mapping[id] = { target: s.target as DocxStyleTarget, ...flags };
    }
    return out;
}

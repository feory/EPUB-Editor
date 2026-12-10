// Sessão de sugestão: o mapeamento de estilos da importação IDML enquanto o utilizador o revê com a IA. Um só dono para
// o que a janela precisa de combinar — sugestão completa ou de uma linha, edições à mão, "Repor" — e para o que mostra:
// o que mudou, dúvidas, motivos, erros e os estilos novos propostos. A chamada à IA fica de fora (a janela despacha o
// resultado); as regras de aplicar uma resposta são as de applyIdmlSuggestions.
import type { DocxStyleMapEntry, DocxStyleMapping } from '../document-importer';
import type { IdmlStyleSuggestion } from '../../../api/ebooks-api';
import { applyIdmlSuggestions, changedBySuggestion } from './suggestions';

type Custom = { cls: string; body: string };

export interface SuggestionSession {
    mapping: DocxStyleMapping;
    /** O mapeamento antes da 1.ª sugestão ("Repor" volta a ele); null sem sugestão. */
    before: DocxStyleMapping | null;
    /** Estilos novos propostos, por estilo do IDML (a janela oferece-os no <select> mesmo depois de outro destino). */
    customs: Record<string, Custom>;
    why: Record<string, string>;
    errors: Record<string, string>;
    /** Estilos em que a IA disse ter dúvidas, pela ordem em que chegaram. */
    doubts: string[];
    /** CSS com que o livro fica ao importar: os nomes dos estilos novos não podem colidir com ele. */
    css: string;
}

export type SessionEvent =
    | { type: 'start'; mapping: DocxStyleMapping }
    /** Resposta da IA; `only` = sugestão de uma só linha, que se junta à anterior em vez de a substituir. */
    | { type: 'suggested'; suggestions: Record<string, IdmlStyleSuggestion>; only?: string }
    | { type: 'edit'; id: string; patch: Partial<DocxStyleMapEntry> }
    | { type: 'reset' };

export function startSession(mapping: DocxStyleMapping, css: string): SuggestionSession {
    return { mapping, before: null, customs: {}, why: {}, errors: {}, doubts: [], css };
}

export function sessionReducer(s: SuggestionSession, e: SessionEvent): SuggestionSession {
    switch (e.type) {
        case 'start':
            return startSession(e.mapping, s.css);
        case 'reset':
            return startSession(s.before ?? s.mapping, s.css);
        case 'edit':
            return { ...s, mapping: { ...s.mapping, [e.id]: { ...s.mapping[e.id], ...e.patch } } };
        case 'suggested': {
            const before = s.before ?? s.mapping;
            if (!e.only) {
                const r = applyIdmlSuggestions(s.mapping, e.suggestions, s.css);
                return { ...s, mapping: r.mapping, before, customs: r.customs, why: r.why, errors: r.errors, doubts: [...r.doubts] };
            }
            const only = e.only;
            const r = applyIdmlSuggestions(s.mapping, e.suggestions, s.css, Object.values(s.customs));
            const errors = { ...s.errors };
            delete errors[only];
            return {
                ...s, mapping: r.mapping, before,
                customs: { ...s.customs, ...r.customs }, why: { ...s.why, ...r.why }, errors: { ...errors, ...r.errors },
                doubts: [...s.doubts.filter((d) => d !== only), ...r.doubts],
            };
        }
    }
}

/** Estilos que a sugestão mudou face ao de antes (voltar à mão ao valor de antes tira a marca). */
export const changedIn = (s: SuggestionSession): Set<string> => (s.before ? changedBySuggestion(s.before, s.mapping) : new Set());

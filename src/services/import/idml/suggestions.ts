// Sugestão de estilos da IA na importação IDML (ImportOptionsModal → /ai-idml-styles): aplica as sugestões ao mapeamento da
// modal. Estilos novos passam pela mesma validação dos estilos da IA no editor (planStyles: propriedades e valores permitidos,
// nome que não é classe do editor); um inválido fica com o destino que tinha e leva o erro para a linha.
import type { DocxStyleMapping, DocxStyleTarget } from '../document-importer';
import type { IdmlStyleSuggestion } from '../../../api/ebooks-api';
import { planStyles } from '../../../utils/book-styles';
import { createCustomStyle } from '../../../utils/book-css';
import { IDML_STYLE_TARGETS } from '../../../../shared/ai-contract.js';
import { MANY_CHAPTERS } from '../../../../shared/indesign-rules.js';

export interface SuggestionResult {
    mapping: DocxStyleMapping;
    /** Estilos novos sugeridos, por estilo do IDML (a modal oferece-os no <select> mesmo depois de se escolher outro destino). */
    customs: Record<string, { cls: string; body: string }>;
    errors: Record<string, string>;
    why: Record<string, string>;
    /** Estilos em que a IA disse ter dúvidas: a rever primeiro. */
    doubts: Set<string>;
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

/**
 * `css`: o CSS com que o livro fica ao importar (o do editor), para os nomes novos não colidirem com nada.
 * `existing`: estilos novos já criados antes (ex. sugestão de uma só linha): um nome igual à classe reaproveita-a.
 */
export function applyIdmlSuggestions(mapping: DocxStyleMapping, suggestions: Record<string, IdmlStyleSuggestion>, css: string, existing: { cls: string; body: string }[] = []): SuggestionResult {
    const out: SuggestionResult = { mapping: { ...mapping }, customs: {}, errors: {}, why: {}, doubts: new Set() };
    const byName = new Map(existing.map((c) => [c.cls, c]));
    for (const [id, s] of Object.entries(suggestions)) {
        if (!(id in mapping)) continue;
        if (s.why) out.why[id] = s.why;
        if (s.doubt) out.doubts.add(id);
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

export interface StyleContext { samples: string[]; before: string[]; after: string[] }

/**
 * Contexto de cada estilo para a IA, a partir dos parágrafos de cada story por ordem: até 3 exemplos diferentes (40 car.)
 * e os 2 estilos que mais vezes vêm antes e depois (o próprio estilo não conta; a fronteira entre stories também não).
 */
export function styleContext(stories: { name: string; text: string }[][]): Map<string, StyleContext> {
    const acc = new Map<string, { samples: string[]; before: Map<string, number>; after: Map<string, number> }>();
    const get = (name: string) => acc.get(name) ?? acc.set(name, { samples: [], before: new Map(), after: new Map() }).get(name)!;
    const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
    for (const story of stories) {
        story.forEach(({ name, text }, i) => {
            const e = get(name);
            const t = text.trim().replace(/\s+/g, ' ').slice(0, 40);
            if (t && e.samples.length < 3 && !e.samples.includes(t)) e.samples.push(t);
            const prev = story[i - 1]?.name, next = story[i + 1]?.name;
            if (prev && prev !== name) bump(e.before, prev);
            if (next && next !== name) bump(e.after, next);
        });
    }
    const top = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => k);
    return new Map([...acc].map(([name, e]) => [name, { samples: e.samples, before: top(e.before), after: top(e.after) }]));
}

/** Estilos do IDML que a sugestão mudou (destino, centrado, topo ou estilo novo); falso e ausente contam como iguais. */
export function changedBySuggestion(before: DocxStyleMapping, after: DocxStyleMapping): Set<string> {
    const key = (e: DocxStyleMapping[string] | undefined) => JSON.stringify([e?.target, !!e?.centered, !!e?.top, e?.custom?.cls ?? '', e?.custom?.body ?? '']);
    return new Set(Object.keys(after).filter((id) => key(before[id]) !== key(after[id])));
}

export interface ImportEstimate { h1: number; h2: number; h3: number; news: number; suspicious: string[] }

/**
 * O que o mapeamento dá ao importar (contagem de parágrafos por estilo do IDML; "auto" fica de fora, decide a importação):
 * parágrafos em h1/h2/h3, estilos novos (classes diferentes) e os estilos em h1/h2 com MANY_CHAPTERS ou mais parágrafos.
 */
export function importEstimate(styles: { styleId: string; count: number }[], mapping: DocxStyleMapping): ImportEstimate {
    const est: ImportEstimate = { h1: 0, h2: 0, h3: 0, news: 0, suspicious: [] };
    const news = new Set<string>();
    for (const { styleId, count } of styles) {
        const m = mapping[styleId];
        if (!m) continue;
        if (m.custom) { news.add(m.custom.cls); continue; }
        if (m.target === 'h1' || m.target === 'h2' || m.target === 'h3') est[m.target] += count;
        if ((m.target === 'h1' || m.target === 'h2') && count >= MANY_CHAPTERS) est.suspicious.push(styleId);
    }
    est.news = news.size;
    return est;
}

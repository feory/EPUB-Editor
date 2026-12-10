// O CONTRATO do "Sugerir com IA" da importação IDML, partilhado pela janela (monta o pedido), pelo servidor (limpa o pedido e
// lê a resposta do modelo) e pelos tipos do cliente. Um campo novo entra aqui; o prompt (IDML_STYLES_SYSTEM em
// server/routes/ai.js) continua à mão, e server/idml-styles-contract.test.js verifica que fala de todos os campos.
import { IDML_STYLE_TARGETS, STYLE_PROPS } from './ai-contract.js';

export const MAX_IDML_STYLES = 200;
const MAX_SAMPLES = 3, MAX_NEIGHBOURS = 2, MAX_TEXT = 80, MAX_CSS_VALUE = 40, MAX_HINT = 200, MAX_WHY = 160, MAX_NEW_NAME = 40;

/** Campos de cada estilo no pedido ao modelo e de cada sugestão na resposta (o prompt tem de falar de todos). */
export const REQUEST_FIELDS = /** @type {const} */ (['samples', 'before', 'after', 'css']);
export const RESPONSE_FIELDS = /** @type {const} */ (['target', 'centered', 'top', 'doubt', 'new', 'why']);

/**
 * @typedef {{ target: string; centered?: boolean; top?: boolean; doubt?: boolean; new?: { name: string; props: Record<string, string> }; why: string }} IdmlStyleSuggestion
 * Sugestão da IA para um estilo de parágrafo do IDML. `doubt`: a IA não tem a certeza (a rever). Com `new`, `target` é ignorado.
 */
/**
 * @typedef {{ name: string; count: number; samples: string[]; before: string[]; after: string[]; css: Record<string, string> }} IdmlStyleRequestItem
 * Um estilo como segue para o modelo, já limpo.
 */

const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const strings = (v, n) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).slice(0, n).map((x) => clip(x, MAX_TEXT)) : []);

/**
 * Corpo do pedido a partir dos estilos lidos do IDML (DocxStyleInfo). `hint`: indicação do utilizador (sugestão de uma linha).
 * @param {{ styleId: string; count: number; sample: string; css?: Record<string, string>; context?: { samples: string[]; before: string[]; after: string[] } }[]} styles
 * @param {string} [hint]
 */
export function idmlStyleRequest(styles, hint) {
  return { styles: styles.map((s) => ({ name: s.styleId, count: s.count, sample: s.sample, css: s.css ?? {}, ...s.context })), hint };
}

/**
 * Pedido recebido → só o que é válido, com os limites; null se não serve (sem estilos, demasiados, algum sem nome).
 * @returns {{ list: IdmlStyleRequestItem[]; hint: string } | null}
 */
export function cleanIdmlStyleRequest(body) {
  const styles = body?.styles;
  if (!Array.isArray(styles) || styles.length === 0 || styles.length > MAX_IDML_STYLES || !styles.every((s) => typeof s?.name === 'string' && s.name)) return null;
  const list = styles.map((s) => ({
    name: clip(s.name, MAX_TEXT), count: Number(s.count) || 0,
    samples: strings(s.samples, MAX_SAMPLES).length ? strings(s.samples, MAX_SAMPLES) : strings([s.sample], 1),
    before: strings(s.before, MAX_NEIGHBOURS), after: strings(s.after, MAX_NEIGHBOURS),
    css: Object.fromEntries(Object.entries(s.css ?? {}).filter(([k, v]) => STYLE_PROPS.includes(k) && typeof v === 'string').map(([k, v]) => [k, clip(v, MAX_CSS_VALUE)])),
  }));
  return { list, hint: typeof body.hint === 'string' ? clip(body.hint, MAX_HINT) : '' };
}

/**
 * Resposta do modelo → sugestões só dos estilos pedidos e só com o que é válido; null se não houver JSON.
 * @param {string} text
 * @param {Set<string>} names
 * @returns {Record<string, IdmlStyleSuggestion> | null}
 */
export function parseIdmlStyles(text, names) {
  const m = /\{[\s\S]*\}/.exec(text ?? '');
  if (!m) return null;
  let o;
  try { o = JSON.parse(m[0]); } catch { return null; }
  /** @type {Record<string, IdmlStyleSuggestion>} */
  const out = {};
  for (const [name, v] of Object.entries(o?.styles ?? {})) {
    if (!names.has(name) || !v || typeof v !== 'object') continue;
    /** @type {IdmlStyleSuggestion} */
    const entry = { target: IDML_STYLE_TARGETS.includes(v.target) ? v.target : 'auto', why: clip(v.why, MAX_WHY) };
    if (v.centered === true) entry.centered = true;
    if (v.top === true) entry.top = true;
    if (v.doubt === true) entry.doubt = true;
    const props = Object.fromEntries(Object.entries(v.new?.props ?? {}).filter(([k, val]) => STYLE_PROPS.includes(k) && typeof val === 'string'));
    if (typeof v.new?.name === 'string' && v.new.name.trim() && Object.keys(props).length) entry.new = { name: clip(v.new.name, MAX_NEW_NAME), props };
    out[name] = entry;
  }
  return out;
}

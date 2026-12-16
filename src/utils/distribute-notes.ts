// Notas juntas num capítulo "Notas" (agrupadas sob o nome de cada capítulo, numeração a recomeçar em cada um) → cada grupo passa para o fim do
// seu capítulo como <p class="footnote">, a forma que o export liga à chamada. Tudo ou nada: um grupo sem capítulo certo não mexe em nada.
// Depois valida (cada nota tem chamada e cada chamada tem nota) e, sem problemas, apaga o capítulo Notas.
import { flattenHeadingText, classifyChapterPart } from './chapters';
import { decodeEntities } from './entities';

const NOTES_TITLE = /^notas\b/i;
const LEAD = /^(?:\s|&nbsp;)*(?:<a\b[^>]*>)?\s*\(?\s*<sup[^>]*>\s*(\d+)\s*<\/sup>\s*\)?(?:<\/a>)?/;
const PAGEBREAK = /<span class="pagebreak"[^>]*><\/span>/g;
const FOOTNOTE_P = /<p\b[^>]*class="[^"]*\bfootnote\b[^"]*"[^>]*>[\s\S]*?<\/p>/g;

const fold = (s: string) => decodeEntities(flattenHeadingText(s)).normalize('NFD').toLowerCase().replace(/[^0-9a-z]/g, '');
const headingsOf = (part: string) => [...part.matchAll(/<(h[123])\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => m[2]).join(' ');

interface Group { heading: string; notes: { num: string; html: string }[] }

/** `problems` vazio = validado e capítulo Notas apagado; com problemas, as notas passam mas o capítulo fica. */
export interface DistributeResult { parts: string[]; moved: number; chapters: number; perChapter: { name: string; notes: number }[]; problems: string[]; error?: string }

export function distributeNotes(parts: string[]): DistributeResult {
    const fail = (error: string): DistributeResult => ({ parts, moved: 0, chapters: 0, perChapter: [], problems: [], error });
    const titles = parts.map((p, i) => classifyChapterPart(p, i).title);
    const source = titles.findIndex((t) => NOTES_TITLE.test(t.trim()));
    if (source < 0) return fail('não há nenhum capítulo "Notas"');

    const chapterTexts = parts.map((p, i) => (i === source ? '' : fold(`${titles[i]} ${headingsOf(p)}`)));
    // Título de grupo: h2–h4, parágrafo a negrito ou (outro estilo) um texto curto que é o nome de um capítulo.
    const isHeading = (el: Element) => {
        const key = fold(el.textContent ?? '');
        return /^H[2-4]$/.test(el.tagName) || el.classList.contains('p-bold') || (key.length >= 3 && key.length <= 150 && chapterTexts.some((t) => t.includes(key)));
    };
    const doc = new DOMParser().parseFromString(parts[source], 'text/html');
    const groups: Group[] = [];
    const pageMarkers: string[] = [];
    for (const el of Array.from(doc.body.children)) {
        const inner = el.innerHTML.replace(PAGEBREAK, '');
        const text = el.textContent?.trim() ?? '';
        if (!text || el.tagName === 'H1' || /chapter-(break|anchor)/.test(el.className)) continue;
        const group = groups[groups.length - 1];
        const lead = el.tagName === 'P' ? inner.match(LEAD) : null;
        if (!lead && isHeading(el)) groups.push({ heading: inner, notes: [] });
        else if (!group) continue; // texto antes do 1.º grupo: fica onde está
        else if (lead && Number(lead[1]) <= Number(group.notes[group.notes.length - 1]?.num ?? 0)) return fail(`a numeração recomeça na nota "${text.slice(0, 60)}" sem um título de capítulo antes`);
        else if (lead) group.notes.push({ num: lead[1], html: inner.slice(lead[0].length).trim() });
        else if (el.tagName === 'P' && group.notes.length) group.notes[group.notes.length - 1].html += `<br>${inner}`; // nota com 2.º parágrafo
        else return fail(`não sei a que nota pertence "${text.slice(0, 60)}"`);
        pageMarkers.push(...(el.outerHTML.match(PAGEBREAK) ?? []));
        el.remove();
    }
    const filled = groups.filter((g) => g.notes.length);
    if (!filled.length) return fail('não encontrei notas numeradas agrupadas por capítulo (título em negrito + notas começadas pelo número)');

    const out = parts.slice();
    const problems: string[] = [];
    const perChapter: DistributeResult['perChapter'] = [];
    let from = 0;
    for (const g of filled) {
        const name = decodeEntities(flattenHeadingText(g.heading));
        const key = fold(g.heading);
        const call = `<sup>${g.notes[0].num}</sup>`;
        const target = parts.findIndex((p, i) => i >= from && i !== source && key.length >= 3
            && fold(`${titles[i]} ${headingsOf(p)}`).includes(key) && p.replace(FOOTNOTE_P, '').includes(call));
        if (target < 0) return fail(`não encontrei o capítulo de "${name}" com a chamada ${g.notes[0].num}`);
        const taken = new Set((out[target].match(FOOTNOTE_P) ?? []).map((n) => n.match(/<sup>(\d+)<\/sup>/)?.[1]));
        if (g.notes.some((n) => taken.has(n.num))) return fail(`o capítulo "${titles[target]}" já tem notas de rodapé com os mesmos números`);
        out[target] += g.notes.map((n) => `\n<p class="footnote" id="footnote-n${target}-${n.num}"><sup>${n.num}</sup> ${n.html}</p>`).join('') + '\n';
        from = target + 1;
        perChapter.push({ name, notes: g.notes.length }); // o nome como está no capítulo Notas: o data-title do capítulo pode vir colado
        const body = parts[target].replace(FOOTNOTE_P, '');
        const calls = new Set([...body.matchAll(/<sup>(\d+)<\/sup>/g)].map((c) => c[1]));
        const noCall = g.notes.filter((n) => !calls.has(n.num)).map((n) => n.num);
        const noNote = [...calls].filter((c) => !g.notes.some((n) => n.num === c));
        if (noCall.length) problems.push(`${titles[target]}: notas sem chamada no texto (${noCall.join(', ')})`);
        if (noNote.length) problems.push(`${titles[target]}: chamadas sem nota (${noNote.join(', ')})`);
    }
    const leftover = Array.from(doc.body.children).find((el) => el.tagName !== 'H1' && !/chapter-(break|anchor)/.test(el.className) && el.textContent?.trim());
    if (leftover) problems.push(`ficou texto no capítulo Notas: "${leftover.textContent!.trim().slice(0, 60)}"`);
    // Os marcadores de página nunca vão com as notas (desordenavam a lista de páginas): ficam no capítulo Notas ou, apagado este, no fim do anterior.
    const holders = pageMarkers.map((m) => `\n<div>${m}&nbsp;</div>`).join('');
    if (problems.length || source === 0) out[source] = doc.body.innerHTML + holders;
    else {
        const own = Array.from(doc.body.innerHTML.match(PAGEBREAK) ?? []).map((m) => `\n<div>${m}&nbsp;</div>`).join('');
        out[source - 1] += own + holders;
        out.splice(source, 1);
    }
    return { parts: out, moved: filled.reduce((n, g) => n + g.notes.length, 0), chapters: filled.length, perChapter, problems };
}

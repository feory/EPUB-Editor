/**
 * Tira os <span> cuja tag de abertura `matches` aceita e deixa o conteúdo, com o fecho CERTO mesmo havendo spans dentro.
 * (Uma regex `<span…>(.*?)</span>` parava no 1.º </span>, o do span de dentro, e a formatação desse alastrava ao resto.)
 * Um span sem fecho (HTML partido) fica como está.
 */
export function unwrapSpans(html: string, matches: (tag: string) => boolean): string {
    const cuts: [start: number, end: number][] = [];
    const open: { start: number; end: number; drop: boolean }[] = [];
    for (const m of html.matchAll(/<(\/?)span\b[^>]*>/gi)) {
        const start = m.index, end = start + m[0].length;
        if (!m[1]) { open.push({ start, end, drop: matches(m[0]) }); continue; }
        const tag = open.pop();
        if (tag?.drop) cuts.push([tag.start, tag.end], [start, end]);
    }
    if (!cuts.length) return html;
    let out = '', at = 0;
    for (const [start, end] of cuts.sort((a, b) => a[0] - b[0])) { out += html.slice(at, start); at = end; }
    return out + html.slice(at);
}

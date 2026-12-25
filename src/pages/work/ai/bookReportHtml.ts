// O relatório de falhas (texto de bookReport.ts) como página HTML: título, resumo, um separador por secção, subtítulos e listas.
// Os separadores são só CSS (botões de rádio): a página é servida com uma CSP que não corre scripts (server/routes/report.js).
// Lê o formato do texto (títulos sublinhados com "=", itens "- ", continuações com 4 espaços), por isso o texto continua a ser a única fonte.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const TAG = /^\[([^\]]+)\]\s*/; // "[erro · impacto]" ou "[Capítulo · PDF p. 3]" no início de um item
const SEVERITY = /^(erro|falta|aviso)\b/;
const SUBTITLE = /\(\d+(?:;[^)]*)?\)$|: (?:\d+ problemas?|sem problemas)$|: não foi possível/;
const COUNT = /^Falhas: (\d+)$/;
const ALL_GOOD = /^Sem (?:falhas|diferenças)\.$/;

/** "LISTA DE PÁGINAS (nota)" → "Lista de páginas (nota)": as maiúsculas são do texto simples. */
const sentence = (s: string) => s.replace(/^[^(]+/, (t) => t[0] + t.slice(1).toLowerCase());
/** Um item: o trecho do livro entre aspas, no início, destaca-se da explicação. */
const itemText = (s: string) => esc(s).replace(/^"(.*)"(?=:| \(|$)/, '<strong>"$1"</strong>');

const CSS = `*{box-sizing:border-box}body{font:15px/1.55 system-ui,sans-serif;margin:0;background:#f8fafc;color:#0f172a}
main{max-width:960px;margin:0 auto;padding:2.5rem 1.25rem 4rem}
.eyebrow{margin:0;font-size:.85rem;font-weight:600;color:#64748b}h1{font-size:1.75rem;line-height:1.25;letter-spacing:-.01em;margin:.15rem 0 .6rem;text-wrap:balance}
.meta{color:#64748b;margin:.1rem 0;font-size:.9rem}.total{color:#0f172a;font-size:1.05rem;font-weight:600}.undone{color:#92400e}
.tabs{display:flex;flex-wrap:wrap;gap:.4rem;margin-top:1.75rem}.tabs>input{position:absolute;opacity:0}
.tabs>label{cursor:pointer;display:flex;align-items:center;gap:.5rem;font-size:.875rem;font-weight:600;color:#334155;background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:.4rem .7rem}
.tabs>label:hover{border-color:#94a3b8}.tabs>input:checked+label{background:#0f172a;border-color:#0f172a;color:#fff}.tabs>input:focus-visible+label{outline:2px solid #0f172a;outline-offset:2px}
.n{min-width:1.5rem;padding:0 .4rem;border-radius:99px;font-size:.75rem;line-height:1.4rem;text-align:center;font-variant-numeric:tabular-nums;background:#fef3c7;color:#92400e}.n.zero{background:#dcfce7;color:#166534}.n.none{background:#f1f5f9;color:#475569}
.tabs>section{order:1;width:100%;display:none;margin-top:.6rem;padding:1.5rem 1.75rem 1.75rem;background:#fff;border:1px solid #e2e8f0;border-radius:12px}.tabs>input:checked+label+section{display:block}
h2{font-size:1.2rem;margin:0 0 .35rem}h3{font-size:1rem;margin:1.75rem 0 .4rem}p{margin:.35rem 0;color:#475569;max-width:75ch}.ok{margin-top:1rem;color:#166534;font-weight:600}
ul{list-style:none;margin:.5rem 0 0;padding:0;border-top:1px solid #e2e8f0}li{padding:.6rem 0;border-bottom:1px solid #f1f5f9;overflow-wrap:anywhere}
li.at{display:grid;grid-template-columns:11rem 1fr;column-gap:1.25rem}li.at>*{grid-column:2}li.at>.tag{grid-column:1;grid-row:1/span 9}
.tag{font-size:.85rem;color:#64748b;font-variant-numeric:tabular-nums}.tag b{display:inline-block;padding:0 .5rem;border-radius:99px;background:#fef3c7;color:#92400e;font-weight:600}.tag b.bad{background:#fee2e2;color:#991b1b}
strong{font-weight:600}.sub{display:block;color:#475569;font-size:.9rem}
@media(max-width:600px){main{padding-top:1.5rem}.tabs>section{padding:1.1rem}li.at{display:block}.tag{display:block}}
@media print{body{background:#fff}main{max-width:none;padding:0}.tabs{display:block}.tabs>label,.tabs>input{display:none}.tabs>section{display:block;border:0;padding:1rem 0}h2,h3{break-after:avoid}li{break-inside:avoid}}`;

const badge = (n: string | undefined) => (n === undefined ? '<span class="n none" title="Não foi feito">–</span>' : `<span class="n${n === '0' ? ' zero' : ''}">${n}</span>`);
const tagHtml = (tag: string) => `<span class="tag">${SEVERITY.test(tag) ? `<b${tag.startsWith('aviso') ? '' : ' class="bad"'}>${esc(tag)}</b>` : esc(tag)}</span>`;

export function reportToHtml(text: string): string {
    const lines = text.split('\n');
    const out: string[] = [];
    let list = false, item = false;
    const closeItem = () => { if (item) out.push('</li>'); item = false; };
    const closeList = () => { closeItem(); if (list) out.push('</ul>'); list = false; };
    let title = 'Relatório';
    let head = true;
    let tabs = 0;
    for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        if (/^=+$/.test(lines[i + 1] ?? '') && l.trim()) {
            closeList(); head = false;
            const name = sentence(l), n = COUNT.exec(lines[i + 2] ?? '')?.[1];
            out.push(tabs ? '</section>' : '<div class="tabs">',
                `<input type="radio" name="tab" id="tab${tabs}"${tabs ? '' : ' checked'}><label for="tab${tabs}">${esc(name.replace(/ \(.*\)$/, ''))}${badge(n)}</label><section><h2>${esc(name)}</h2>`);
            tabs++; i += n === undefined ? 1 : 2; continue;
        }
        if (!l.trim()) { closeList(); continue; }
        if (head) {
            if (i === 0) {
                title = l;
                const [kind, book] = l.split(/ — (.*)/);
                out.push(book ? `<p class="eyebrow">${esc(sentence(kind))}</p><h1>${esc(book)}</h1>` : `<h1>${esc(l)}</h1>`);
            } else if (l.startsWith('Total: ')) out.push(`<p class="meta total">${esc(l.slice(7).replace(/ \(.*\)$/, ''))}</p>`); // as contagens estão nos separadores
            else out.push(`<p class="meta${l.startsWith('Não feito') ? ' undone' : ''}">${esc(l)}</p>`);
            continue;
        }
        if (l.startsWith('- ')) {
            closeItem();
            if (!list) { out.push('<ul>'); list = true; }
            const tag = TAG.exec(l.slice(2));
            const body = itemText(l.slice(2).replace(TAG, ''));
            out.push(tag ? `<li class="at">${tagHtml(tag[1])}<div>${body}</div>` : `<li>${body}`);
            item = true;
        } else if (l.startsWith('    ') && item) out.push(`<span class="sub">${esc(l.trim())}</span>`);
        else { closeList(); out.push(SUBTITLE.test(l) ? `<h3>${esc(l)}</h3>` : `<p${ALL_GOOD.test(l) ? ' class="ok"' : ''}>${esc(l)}</p>`); }
    }
    closeList();
    if (tabs) out.push('</section></div>');
    return `<!doctype html><html lang="pt"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style><body><main>${out.join('\n')}</main></body></html>`;
}

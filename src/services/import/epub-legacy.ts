// EPUB da plataforma antiga (EPUB 2: SectionNN.html, classes e notas próprias) → o HTML que o editor entende.
// A ordem dos passos conta e só este module a conhece; o epub-importer abre o ficheiro e trata do que é comum (capa, imagens).
//   listLegacyClasses — as classes do livro, com o destino sugerido, para a janela de mapeamento
//   openLegacyBook    — parsePage + adaptPage em cada página, por ordem, e finish no livro inteiro
import { chapterMarkerHtml } from '../../utils/chapters';
import { EDITOR_CLASSES } from '../../utils/editor-classes';
import { adaptInternalLinks, resolvePath } from './epub-links';
import { parseClassStyles, styleOf, type ClassStyle } from './epub-class-styles';

// Classes que a nova plataforma entende (passam intactas): utils/editor-classes.ts.
const NEW_CLASSES = EDITOR_CLASSES;
// Classe antiga → classe(s) nova(s). Vazio/ausente = dropar (ruído estrutural).
const LEGACY_CLASS_MAP: Record<string, string> = {
    'indent-nonspace': 'p-indent', 'nonindent-nonspace': 'p-non-indent', 'noindent': 'p-non-indent',
    'space-top': 'p-top', 'centered': 'p-center', 'title': 'p-center p-bold',
    'boxtop': 'box', 'box': 'box', 'boxbottom': 'box', 'graybox': 'box box--destaque',
};

// Destino automático de uma classe legacy: nova→a própria, mapeada→destino, o estilo mais parecido com o CSS dela,
// resto→'__drop__'. Base do `suggested` do scan e do fallback do `adaptLegacyClasses`.
function autoTarget(token: string, styles: Map<string, ClassStyle>): string {
    if (NEW_CLASSES.has(token) && !LEGACY_CLASS_MAP[token]) return token;
    if (LEGACY_CLASS_MAP[token]) return LEGACY_CLASS_MAP[token];
    return styleOf(styles, token).target || '__drop__';
}

// Caixas antigas: a moldura vem em cada <p> (boxtop, box…, boxbottom) → um só <div class="box"> à volta dos <p> seguidos.
// Corre ANTES do adaptLegacyClasses (precisa das classes de origem); fora do <p> (títulos) a classe só sai.
function groupLegacyBoxes(body: HTMLElement, styles: Map<string, ClassStyle>, mapping?: Record<string, string>) {
    let box: HTMLElement | null = null;
    for (const el of Array.from(body.querySelectorAll('p[class], h1[class], h2[class], h3[class]'))) {
        const targets = new Map(Array.from(el.classList)
            .map((t): [string, string] => [t, mapping?.[t] ?? autoTarget(t, styles)])
            .filter(([, target]) => /^box( |$)/.test(target)));
        if (!targets.size) continue;
        el.classList.remove(...targets.keys());
        if (el.tagName !== 'P') continue;
        if (!(el.textContent || '').trim() && !el.querySelector('img')) {
            el.remove();
        } else {
            if (!box || el.previousElementSibling !== box) {
                box = body.ownerDocument.createElement('div');
                box.className = 'box';
                el.before(box);
            }
            for (const target of targets.values()) box.classList.add(...target.split(' '));
            box.appendChild(el);
        }
        if (targets.has('boxbottom')) box = null;
    }
}

// Reescreve as classes de todos os elementos. `mapping` (classe legacy → alvo escolhido pelo
// utilizador: nome(s) de classe, '__keep__' ou '__drop__') vence; sem entrada → auto (autoTarget).
// Footnote força classe exatamente "footnote" (o linkFootnotes do re-export exige-o).
function adaptLegacyClasses(body: HTMLElement, styles: Map<string, ClassStyle>, mapping?: Record<string, string>) {
    for (const el of Array.from(body.querySelectorAll('[class]'))) {
        const tokens = (el.getAttribute('class') || '').split(/\s+/).filter(Boolean);
        if (tokens.includes('footnote')) { el.className = 'footnote'; continue; }
        if (el.matches('div.box')) continue; // criada pelo groupLegacyBoxes
        const out = new Set<string>();
        for (const t of tokens) {
            const target = mapping && t in mapping ? mapping[t] : autoTarget(t, styles);
            if (target === '__drop__') continue;
            if (target === '__keep__') { out.add(t); continue; }
            target.split(' ').filter(Boolean).forEach(x => out.add(x));
        }
        if (out.size) el.className = [...out].join(' ');
        else el.removeAttribute('class');
    }
}

// Um título de capítulo dentro de uma União partia o <div> ao meio (o livro divide-se nos h1/h2): sai, com o que vier antes,
// para a frente da União. Corre depois do mapeamento dos títulos; a União que fica vazia desaparece.
function liftChapterHeadings(body: HTMLElement) {
    for (const union of Array.from(body.querySelectorAll('div.noBreak'))) {
        const children = Array.from(union.children);
        const last = children.map(el => el.matches('h1, h2') || !!el.querySelector('h1, h2')).lastIndexOf(true);
        union.before(...children.slice(0, last + 1));
        if (!union.children.length && !(union.textContent || '').trim()) union.remove();
    }
}

// Remapeia cabeçalhos por tag conforme a escolha do utilizador (mapping['h1'|'h2'|'h3']):
// outro h1-h3 → troca de nível; classe de parágrafo → vira <p class>; __drop__ → remove; senão mantém.
function applyHeadingMapping(body: HTMLElement, mapping?: Record<string, string>) {
    if (!mapping) return;
    for (const h of Array.from(body.querySelectorAll('h1,h2,h3'))) {
        const target = mapping[h.tagName.toLowerCase()];
        if (!target || target === '__keep__') continue;
        if (target === '__drop__') { h.remove(); continue; }
        const el = body.ownerDocument.createElement(/^h[1-3]$/.test(target) ? target : 'p');
        if (!/^h[1-3]$/.test(target)) el.className = target;
        else for (const { name, value } of Array.from(h.attributes)) el.setAttribute(name, value); // só muda o nível: o alinhamento fica
        el.innerHTML = h.innerHTML;
        h.replaceWith(el);
    }
}

// Remove <p> vazios (separadores) e funde corridas de <h1> consecutivos (número + título)
// num só <h1>nº<br>título</h1>, que fica com os atributos do primeiro.
// Nos <h2>/<h3> só se junta o par número + título ("1.", "Capítulo II", "Parte I"): dois seguidos podem ser dois títulos.
const CHAPTER_NUMBER = /^(?:(?:cap[íi]tulo|parte|t[íi]tulo)\s+)?(?:\d+|[IVXLC]+)\s*[.\-–—ºª]*$/i;
function mergeChapterHeadings(body: HTMLElement) {
    for (const p of Array.from(body.querySelectorAll('p'))) {
        if (!(p.textContent || '').trim() && !p.querySelector('img')) p.remove();
    }
    // O "-" sozinho que a plataforma antiga punha a separar o texto das notas.
    for (const p of Array.from(body.querySelectorAll('p')))
        if ((p.textContent || '').trim() === '-' && p.nextElementSibling?.matches('p.footnote')) p.remove();
    const h1s = Array.from(body.querySelectorAll('h1'));
    let i = 0;
    while (i < h1s.length) {
        const run = [h1s[i]];
        while (i + run.length < h1s.length && h1s[i + run.length].previousElementSibling === run[run.length - 1]) {
            run.push(h1s[i + run.length]);
        }
        if (run.length >= 2) {
            // Sem a classe chapter-break: a limpeza trocava o título por um marcador invisível e ele sumia da página.
            run[0].innerHTML = run.map(h => h.innerHTML.trim()).join('<br>');
            run.slice(1).forEach(h => h.remove());
        }
        i += run.length;
    }
    const isNumber = (h: Element) => CHAPTER_NUMBER.test((h.textContent || '').trim());
    for (const h of Array.from(body.querySelectorAll('h2, h3'))) {
        const next = h.nextElementSibling;
        if (next?.tagName !== h.tagName || !isNumber(h) || isNumber(next) || !(next.textContent || '').trim()) continue;
        h.innerHTML = `${h.innerHTML.trim()}<br>${next.innerHTML.trim()}`;
        next.remove();
    }
}

// Lido como HTML, <a id="x"/> (XHTML) fica aberto e estende-se pelos parágrafos seguintes: a nota a seguir ficava com a âncora do capítulo.
const closeEmptyTags = (xhtml: string) =>
    xhtml.replace(/<(a|p|h[1-6]|span|div|em|strong|i|b|sup|sub|td|title)\b((?:[^<>"']|"[^"]*"|'[^']*')*)\/>/gi, '<$1$2></$1>');

// Links do Índice nos EPUBs antigos: apontam para "ficheiro.html" ou "ficheiro.html#id", e o mesmo id repete-se entre ficheiros.
// Passam a "#lnk-<nº do ficheiro>-<id>" (id vazio = início do ficheiro), únicos no livro, para o adaptInternalLinks. As notas não se tocam.
const LEGACY_LINK = 'lnk-';
function qualifyLegacyLinks(body: HTMLElement, path: string, docIndex: Map<string, number>) {
    const docDir = path.slice(0, path.lastIndexOf('/') + 1);
    const isNote = (id: string) => /^(foot)?note/i.test(id);
    const own = docIndex.get(path);
    for (const el of Array.from(body.querySelectorAll('[id]'))) if (!isNote(el.id)) el.id = `${LEGACY_LINK}${own}-${el.id}`;
    for (const a of Array.from(body.querySelectorAll('a[href]'))) {
        const href = a.getAttribute('href')!;
        const [file, id = ''] = href.split('#');
        const target = file ? docIndex.get(resolvePath(docDir, file)) : own;
        if (/^\w+:/.test(href) || isNote(id) || target === undefined) continue;
        a.setAttribute('href', `#${LEGACY_LINK}${target}-${id}`);
    }
    const first = Array.from(body.querySelectorAll('h1, h2, h3, p')).find(el => (el.textContent || '').trim() || el.querySelector('img'));
    if (!first) return;
    const start = body.ownerDocument.createElement('span');
    start.id = `${LEGACY_LINK}${own}-`;
    first.prepend(start);
}

// Notas antigas (marcador * + ids note/footnote por par) → convenção nova (sequencial):
//   ref  <a id="noteX" href="#footnoteX"><sup>*</sup></a> → <sup><a href="#footnote-N" class="footnote-ref">N</a></sup>
//   def  <p class="footnote"><a id="footnoteX" …><sup>*</sup></a> txt → <p class="footnote" id="footnote-N"><sup>N</sup> txt</p>
function adaptLegacyFootnotes(html: string): string {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    let n = 0;
    for (const def of Array.from(doc.querySelectorAll('p.footnote'))) {
        n++;
        const anchor = def.querySelector(`a[id]:not([id^="${LEGACY_LINK}"])`); // um destino do Índice (legenda com classe footnote) não é a nota
        const fnId = anchor?.getAttribute('id'); // footnoteX
        if (fnId) {
            const ref = doc.querySelector(`a[href$="#${fnId}"]`);
            if (ref) ref.outerHTML = `<sup><a href="#footnote-${n}" class="footnote-ref">${n}</a></sup>`;
        }
        if (anchor) anchor.remove();
        const text = def.innerHTML.trim();
        def.className = 'footnote';
        def.setAttribute('id', `footnote-${n}`);
        def.innerHTML = `<sup>${n}</sup> ${text}`;
    }
    return doc.body.innerHTML;
}

export interface EpubClassInfo {
    name: string;      // classe legacy encontrada no corpo
    count: number;     // nº de elementos que a usam
    sample: string;    // 1º texto não-vazio (para o utilizador reconhecer)
    suggested: string; // alvo auto (autoTarget) — seed do dropdown
    group?: string;    // classes com o mesmo valor têm CSS igual ('' = sem CSS): uma só escolha. Sem valor = sempre à parte
}

/** Classes usadas nas páginas, das mais frequentes para as menos. */
export function listLegacyClasses(css: string, pages: string[]): EpubClassInfo[] {
    const styles = parseClassStyles(css);
    // Títulos, caixas e classes com função conhecida ficam à parte: mesmo aspeto não é a mesma função.
    const groupOf = (name: string) => NEW_CLASSES.has(name) || LEGACY_CLASS_MAP[name] ? undefined : styleOf(styles, name).signature;
    const info = new Map<string, EpubClassInfo>();
    for (const xhtml of pages) {
        const doc = new DOMParser().parseFromString(xhtml, 'text/html');
        const bump = (name: string, suggested: string, text: string, group?: string) => {
            let e = info.get(name);
            if (!e) { e = { name, count: 0, sample: '', suggested, group }; info.set(name, e); }
            e.count++;
            if (!e.sample && text) e.sample = text.slice(0, 80);
        };
        for (const el of Array.from(doc.body.querySelectorAll('[class]'))) {
            const tokens = (el.getAttribute('class') || '').split(/\s+/).filter(Boolean);
            if (tokens.includes('footnote')) continue; // sempre forçado a footnote — fora do mapeamento
            const text = (el.textContent || '').trim();
            for (const t of tokens) bump(t, autoTarget(t, styles), text, groupOf(t));
        }
        // Cabeçalhos (tag, não classe) — remapáveis por tag; sugestão = manter o próprio nível.
        for (const h of Array.from(doc.body.querySelectorAll('h1,h2,h3'))) {
            const tag = h.tagName.toLowerCase();
            bump(tag, tag, (h.textContent || '').trim());
        }
    }
    return [...info.values()].sort((a, b) => b.count - a.count);
}

// O TOC dos EPUBs antigos (toc.ncx) aponta para páginas inteiras: cada entrada dá o marcador de capítulo (nome e nível) dessa página.
// Com 1 ou 2 entradas não serve de Estrutura: mapa vazio, e os capítulos saem dos títulos da página (insertChapterMarkers).
export function readLegacyToc(ncx: string, ncxDir: string): Map<string, string> {
    const markers = new Map<string, string>();
    const points = Array.from(new DOMParser().parseFromString(ncx, 'application/xml').getElementsByTagName('navPoint'));
    if (points.length <= 2) return markers;
    for (const point of points) {
        const title = (point.getElementsByTagName('text')[0]?.textContent || '').replace(/\s+/g, ' ').trim();
        const path = resolvePath(ncxDir, (point.getElementsByTagName('content')[0]?.getAttribute('src') || '').split('#')[0]);
        if (/^(cover|capa)$/i.test(title) || markers.has(path)) continue;
        let depth = 1;
        for (let up = point.parentElement; up?.tagName === 'navPoint'; up = up.parentElement) depth++;
        const escaped = title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        markers.set(path, chapterMarkerHtml(depth === 1 ? 'h1' : depth === 2 ? 'h2' : 'h3', escaped));
    }
    return markers;
}

/** `paths`: caminho de cada página no zip, por ordem. `mapping`: as escolhas da janela; sem ele valem as sugestões. */
export function openLegacyBook(css: string, paths: string[], mapping?: Record<string, string>) {
    const styles = parseClassStyles(css);
    const docIndex = new Map(paths.map((path, i): [string, number] => [path, i]));
    return {
        parsePage: (xhtml: string): Document => new DOMParser().parseFromString(closeEmptyTags(xhtml), 'text/html'),
        adaptPage(body: HTMLElement, path: string): void {
            groupLegacyBoxes(body, styles, mapping);
            adaptLegacyClasses(body, styles, mapping);
            mergeChapterHeadings(body); // antes do mapeamento: dois <h2> promovidos a <h1> são dois títulos, não se fundem
            applyHeadingMapping(body, mapping);
            liftChapterHeadings(body);
            qualifyLegacyLinks(body, path, docIndex);
        },
        // renumera as notas (* + ids → sequencial), liga o Índice e tira os ids provisórios, que já não servem
        finish: (html: string): string => adaptInternalLinks(adaptLegacyFootnotes(html), `a[href^="#${LEGACY_LINK}"]`)
            .replace(new RegExp(`<span id="${LEGACY_LINK}\\d+-"></span>| id="${LEGACY_LINK}[^"]*"`, 'g'), ''),
    };
}

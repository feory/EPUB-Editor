// O relatório de falhas do livro em texto simples: junta o que as ferramentas de verificação do assistente encontram — publicação,
// lista de páginas, estilos e figuras contra o PDF, validações — cada falha com a sua localização (capítulo, página do PDF, ficheiro) e um
// excerto do texto. Só lê o livro; quem o pede (a ferramenta build_report) entrega o texto à interface, que o oferece para abrir como página.
import { VALIDATION_ORDER, type ValidationKind, type ValidationDigest } from '../../../utils/validation-digest';
import { classEffects } from '../../../utils/css-rule';
import { reviewStyles } from '../../../services/page-list/style-audit';
import { reviewFigures } from '../../../services/page-list/figure-audit';
import { textSuspects } from '../../../services/page-list/pdf-text-suspects';
import { buildChecklist } from './publicationChecklist';
import { WHY } from './tools/checkPageList';
import type { AiWorkspace } from './aiWorkspace';
import type { Card } from './cards';

export interface ReportCounts { publicacao: number; listaDePaginas: number; estilos: number; figuras: number; textoPdf: number; validacoes: number }
export interface BookReport { text: string; counts: ReportCounts; /** Secções que não se puderam fazer (sem PDF, validação falhou…). */ skipped: string[] }

const VALIDATION_NAMES: Record<ValidationKind, string> = { footnotes: 'Notas de rodapé', links: 'Links', epub: 'EPUBCheck (conformidade EPUB 3.4)', accessibility: 'Acessibilidade (ACE)' };
const STYLE_NAMES = { indent: 'Indentação', emphasis: 'Negrito/itálico', center: 'Centrado', small: 'Letra pequena', spacing: 'Espaço acima' } as const;
const NO_PDF = 'Não há PDF de impressão carregado (ou não foi possível lê-lo): esta secção não foi feita. Carrega-o no painel do PDF.';

const chapterOf = (title: string) => title.replace(/^\[hidden\]/, '').trim() || 'sem capítulo'; // "[hidden]" marca capítulos escondidos do Índice
const quote = (s: string) => `"${s.replace(/\s+/g, ' ').trim()}"`;
const change = (add: string[], remove: string[]) => [add.length && `acrescentar ${add.map((c) => `.${c}`).join(' ')}`, remove.length && `tirar ${remove.map((c) => `.${c}`).join(' ')}`].filter(Boolean).join('; ');

/** Agrupa por `key` mantendo a ordem de primeira aparição. */
function groupBy<T>(items: T[], key: (t: T) => string): [string, T[]][] {
    const map = new Map<string, T[]>();
    for (const it of items) (map.get(key(it)) ?? map.set(key(it), []).get(key(it))!).push(it);
    return [...map];
}

const COUNT_LABELS: Record<keyof ReportCounts, string> = { publicacao: 'Publicação', listaDePaginas: 'Lista de páginas', estilos: 'Estilos', figuras: 'Figuras', textoPdf: 'Texto do PDF', validacoes: 'Validações' };
/** As falhas por secção, para o cartão do painel (e a frase do botão). */
export const reportCard = (r: BookReport): Card => ({ kind: 'counts', rows: (Object.keys(COUNT_LABELS) as (keyof ReportCounts)[]).map((k) => ({ label: COUNT_LABELS[k], n: r.counts[k] })), skipped: r.skipped });

export async function buildBookReport(workspace: AiWorkspace, now = new Date()): Promise<BookReport> {
    const counts: ReportCounts = { publicacao: 0, listaDePaginas: 0, estilos: 0, figuras: 0, textoPdf: 0, validacoes: 0 };
    const skipped: string[] = [];
    const sections: string[] = [];
    // `n` = falhas da secção (o número no separador da página); sem ele a secção não foi feita.
    const add = (title: string, lines: string[], n?: number) => sections.push([title, '='.repeat(title.length), ...(n === undefined ? [] : [`Falhas: ${n}`]), ...lines].join('\n'));
    const html = workspace.parts().join('');

    // Publicação: só o que falta ou avisa (o que está ok não é falha).
    const facts = await workspace.publicationFacts();
    const validations: { kind: ValidationKind; digest: ValidationDigest | null }[] = await Promise.all(VALIDATION_ORDER.map(async (kind) => ({ kind, digest: await workspace.validate(kind) })));
    if (facts) {
        const items = buildChecklist(facts, []).filter((i) => i.estado === 'falta' || i.estado === 'aviso');
        counts.publicacao = items.length;
        add('PUBLICAÇÃO', items.length ? items.map((i) => `- [${i.estado}] ${i.item}${i.detalhe ? `: ${i.detalhe}` : ''}${i.resolver ? `\n    Onde resolver: ${i.resolver}` : ''}`) : ['Sem falhas.'], counts.publicacao);
    } else skipped.push('publicação');

    // Lista de páginas
    const audit = await workspace.pageListAudit();
    if (audit) {
        const real = audit.missing.filter((m) => m.reason === 'fora-de-ordem' || m.reason === 'abre-com-figura');
        counts.listaDePaginas = real.length + audit.orphanMarkers.length;
        const lines = [`${audit.marked} de ${audit.pagesWithFolio} páginas com folio têm marcador.`];
        for (const [reason, ms] of groupBy(audit.missing, (m) => WHY[m.reason])) lines.push(`- Sem marcador (${ms.length}): ${reason}\n    Páginas: ${ms.map((m) => m.page).join(', ')}`);
        if (audit.orphanMarkers.length) lines.push(`- Marcadores sem página no PDF (${audit.orphanMarkers.length}): ${audit.orphanMarkers.join(', ')}`);
        add('LISTA DE PÁGINAS', lines, counts.listaDePaginas);
    } else { skipped.push('lista de páginas'); add('LISTA DE PÁGINAS', [NO_PDF]); }

    // Estilos e figuras contra o PDF
    const pdf = await workspace.pdfStyles();
    const fidelity = await workspace.fidelityAudit();
    if (pdf) {
        const { diffs, checked, seen } = reviewStyles(html, pdf, undefined, classEffects(workspace.css()), undefined, workspace.ignoredDiffs());
        counts.estilos = diffs.length;
        const lines = [`${checked} de ${seen} parágrafos soltos encontrados no PDF e comparados (caixas, listas, tabelas, citações, legendas, notas e Índice não se comparam).`];
        for (const [kind, ds] of groupBy(diffs, (d) => d.kind)) {
            lines.push('', `${STYLE_NAMES[kind as keyof typeof STYLE_NAMES]} (${ds.length})`);
            for (const d of ds) lines.push(`- [${chapterOf(d.chapter)} · PDF p. ${d.page}] ${quote(d.text)}\n    ${change(d.add, d.remove)} (${d.why})`);
        }
        if (!diffs.length) lines.push('Sem diferenças.');
        if (fidelity?.emphasis.length) {
            counts.estilos += fidelity.emphasis.length;
            lines.push('', `Negrito/itálico dentro do texto, em qualquer bloco (${fidelity.emphasis.length}; corrige-se à mão)`);
            for (const e of fidelity.emphasis) lines.push(`- [PDF p. ${e.page}] ${quote(e.text)}: falta ${e.kind} no ${e.missingIn === 'livro' ? 'livro' : 'PDF (o livro tem-no a mais; a confirmar)'}`);
        }
        if (fidelity?.caps.length) {
            counts.estilos += fidelity.caps.length;
            lines.push('', `Maiúsculas diferentes das do PDF (${fidelity.caps.length}; corrige-se à mão)`);
            for (const c of fidelity.caps) lines.push(`- [PDF p. ${c.page}] ${quote(c.text)}: em maiúsculas ${c.upperIn === 'pdf' ? 'no PDF' : 'só no livro (a confirmar)'}`);
        }
        add('ESTILOS (comparados com o PDF)', lines, counts.estilos);

        const fig = reviewFigures(html, pdf);
        counts.figuras = fig.diffs.length;
        const figLines = [`${fig.checked} de ${fig.seen} figuras com legenda encontradas no PDF e comparadas (as sem legenda não se comparam).`];
        for (const d of fig.diffs) figLines.push(`- [${chapterOf(d.chapter)} · PDF p. ${d.page}] ${quote(d.caption)}\n    ${d.kind === 'posicao' ? `fora do sítio${d.after ? `: no PDF fica depois de ${quote(d.after)}` : ''}` : 'imagem e legenda trocadas'} (${d.why})${d.fixable ? '' : ' — não se corrige sozinha'}`);
        if (!fig.diffs.length) figLines.push('Sem diferenças.');
        if (fidelity?.missingImages.length) {
            counts.figuras += fidelity.missingImages.length;
            figLines.push('', `Imagens do PDF sem imagem no livro (${fidelity.missingImages.length}; a confirmar)`);
            for (const m of fidelity.missingImages) figLines.push(`- [PDF p. ${m.page}] depois de ${quote(m.after)}`);
        }
        add('FIGURAS (comparadas com o PDF)', figLines, counts.figuras);
    } else { skipped.push('estilos e figuras'); add('ESTILOS E FIGURAS (comparados com o PDF)', [NO_PDF]); }

    // Texto contra o PDF. O que só o livro tem lista-se mas não conta: tem falsos positivos.
    const text = await workspace.textAudit();
    if (text) {
        counts.textoPdf = text.missing.length + text.missingCells.length + text.moved.length + text.reworded.length + text.joined.length + text.punctuation.length;
        const lines = [`${text.pdfLines} linhas do PDF comparadas (diagramas que o livro tem como imagem, Índice e ficha técnica não se comparam).`];
        const block = (title: string, items: string[]) => { if (items.length) lines.push('', `${title} (${items.length})`, ...items); };
        block('Linhas do PDF que faltam no livro', text.missing.map((m) => `- [PDF p. ${m.page}] ${quote(m.text)}`));
        block('Células de tabelas e colunas que faltam no livro', text.missingCells.map((m) => `- [PDF p. ${m.page}] ${quote(m.text)}`));
        block('Trechos noutra ordem que a do PDF', text.moved.map((m) => `- [PDF p. ${m.page}] ${quote(m.text)} (${m.lines} linhas)`));
        block('Títulos e textos curtos com letras diferentes', text.reworded.map((m) => `- [PDF p. ${m.page}] ${quote(m.text)}\n    no PDF: ${quote(m.pdf)}`));
        block('Parágrafos do PDF colados num só no livro', text.joined.map((m) => `- [PDF p. ${m.page}] ${quote(m.text)}\n    o PDF começa um parágrafo no sítio do «|»`));
        block('Pontuação diferente da do PDF', text.punctuation.map((m) => `- [PDF p. ${m.page}] ${quote(m.text)}\n    no PDF: ${quote(m.pdf)}`));
        block('Só no livro, a confirmar (não contam como falha)', text.extra.map((e) => `- [${chapterOf(e.chapter)}] ${quote(e.text.slice(0, 100))}`));
        if (lines.length === 1) lines.push('Sem diferenças.');
        add('TEXTO (comparado com o PDF)', lines, counts.textoPdf);
    } else { skipped.push('texto contra o PDF'); add('TEXTO (comparado com o PDF)', [NO_PDF]); }

    // Erros do PDF no texto, em qualquer capítulo: hífen partido ("instabili- dade") e, no Índice Remissivo, palavras coladas. Só o HTML: não precisa do PDF.
    const suspects = textSuspects(html);
    if (suspects.length) {
        counts.textoPdf += suspects.length;
        add('PALAVRAS PARTIDAS OU COLADAS (erros do PDF por rever)', suspects.map((s) => `- [${chapterOf(s.chapter)} · ${s.kind === 'hifen-partido' ? 'hífen partido' : 'palavras coladas'}] ${quote(s.context)}\n    rever ${quote(s.text)}`), suspects.length);
    }

    // Validações: cada grupo com a regra, a contagem, os ficheiros e exemplos do HTML.
    const lines: string[] = [];
    for (const { kind, digest } of validations) {
        if (!digest) { skipped.push(`validação ${kind}`); lines.push(`${VALIDATION_NAMES[kind]}: não foi possível correr (modo leitura ou falhou).`, ''); continue; }
        const n = digest.groups.reduce((s, g) => s + g.count, 0);
        counts.validacoes += n;
        lines.push(`${VALIDATION_NAMES[kind]}: ${n ? `${n} ${n === 1 ? 'problema' : 'problemas'}` : 'sem problemas'}`);
        for (const g of digest.groups) lines.push(`- [${g.severity}${g.impact ? ` · ${g.impact}` : ''}] ${g.rule} (${g.count}): ${g.description}${g.files.length ? `\n    Ficheiros: ${g.files.join(', ')}` : ''}${g.examples.map((e) => `\n    Exemplo: ${e}`).join('')}`);
        if (digest.omittedGroups) lines.push(`- (+${digest.omittedGroups} grupos menos frequentes não listados)`);
        lines.push('');
    }
    add('VALIDAÇÕES', lines.length ? lines : ['Sem dados.'], validations.every((v) => !v.digest) ? undefined : counts.validacoes);

    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    const head = [`RELATÓRIO DE FALHAS — ${workspace.title() || 'Livro'}`, `Gerado em ${now.toLocaleString('pt-PT')}`, `Total: ${total} ${total === 1 ? 'falha' : 'falhas'} (publicação ${counts.publicacao}, lista de páginas ${counts.listaDePaginas}, estilos ${counts.estilos}, figuras ${counts.figuras}, texto do PDF ${counts.textoPdf}, validações ${counts.validacoes})`, skipped.length ? `Não feito: ${skipped.join(', ')}` : ''].filter(Boolean).join('\n');
    return { text: `${head}\n\n${sections.join('\n\n')}\n`, counts, skipped };
}

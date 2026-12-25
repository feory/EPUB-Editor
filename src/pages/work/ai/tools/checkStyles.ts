import { classEffects } from '../../../../utils/css-rule';
import { diffKey, reviewStyles } from '../../../../services/page-list/style-audit';
import type { AiTool } from './aiTool';
import type { StyleGroup } from '../cards';

const EXAMPLES = 8; // por tipo de diferença
const MAX_EMPHASIS = 30;

/** "O estilo dos parágrafos bate com o PDF?": a indentação, o negrito/itálico, o centrado, a letra pequena e o espaço acima do livro contra os do PDF de impressão. Só lê. */
export const checkStylesTool: AiTool = {
    name: 'check_styles',
    async run(_input, { workspace, card }) {
        const pdf = await workspace.pdfStyles();
        if (!pdf) return { content: 'Não há PDF de impressão carregado para este livro (ou não foi possível lê-lo): sem ele não se sabe como o livro impresso está formatado. Carrega-o no painel do PDF.', is_error: true };
        const { diffs, checked, seen } = reviewStyles(workspace.parts().join(''), pdf, undefined, classEffects(workspace.css()), undefined, workspace.ignoredDiffs());
        const fidelity = await workspace.fidelityAudit();
        const enfase = fidelity?.emphasis ?? [], maiusculas = fidelity?.caps ?? [];
        const grupos: Record<string, { add: string[]; remove: string[]; exemplos: { capitulo: string; pagina: number; texto: string }[]; total: number }> = {};
        for (const d of diffs) {
            const g = (grupos[`${d.kind}: ${d.why}`] ??= { add: d.add, remove: d.remove, exemplos: [], total: 0 });
            g.total++;
            if (g.exemplos.length < EXAMPLES) g.exemplos.push({ capitulo: d.chapter, pagina: d.page, texto: d.text });
        }
        const groups = new Map<string, StyleGroup>();
        for (const d of diffs) {
            const g = groups.get(d.why) ?? groups.set(d.why, { why: d.why, add: d.add, remove: d.remove, cases: [] }).get(d.why)!;
            g.cases.push({ key: diffKey(d), page: d.page, text: d.text });
        }
        const byHand = [
            ...enfase.map((e) => ({ page: e.page, text: e.text, what: e.missingIn === 'livro' ? `falta ${e.kind} no livro` : `${e.kind} a mais no livro` })),
            ...maiusculas.map((c) => ({ page: c.page, text: c.text, what: c.upperIn === 'pdf' ? 'em maiúsculas no PDF' : 'em maiúsculas só no livro' })),
        ];
        if (diffs.length || byHand.length) card({
            kind: 'styles', groups: [...groups.values()],
            ...(byHand.length && { emphasis: byHand }),
        });
        return { content: JSON.stringify({
            resumo: { paragrafosVistos: seen, encontradosNoPdf: checked, comDiferencas: diffs.length },
            diferencas: grupos,
            enfaseNoTexto: { total: enfase.length, exemplos: enfase.slice(0, MAX_EMPHASIS).map((e) => ({ pagina: e.page, texto: e.text.slice(0, 60), falta: `${e.kind} no ${e.missingIn === 'livro' ? 'livro' : 'PDF'}` })) },
            maiusculas: { total: maiusculas.length, exemplos: maiusculas.slice(0, MAX_EMPHASIS).map((c) => ({ pagina: c.page, texto: c.text.slice(0, 60), emMaiusculas: c.upperIn === 'pdf' ? 'só no PDF' : 'só no livro' })) },
            nota: '"maiusculas" são títulos e parágrafos inteiros em maiúsculas só num dos lados (à mão, e pode ser uma escolha da edição digital). "enfaseNoTexto" é o negrito/itálico dentro do texto, em qualquer bloco (caixas, listas, tabelas, notas…): não há operação que o corrija, é à mão. O cartão já mostra cada caso (página, texto e o que falta): não listes páginas nem textos. As "diferencas" só reveem os parágrafos soltos que o PDF confirma. Corrige com preview_rules + operations [{ "type": "fix_styles" }].',
        }) };
    },
};

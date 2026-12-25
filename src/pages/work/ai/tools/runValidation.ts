import { VALIDATION_ORDER, type ValidationKind, type ValidationDigest } from '../../../../utils/validation-digest';
import type { AiTool } from './aiTool';
import { brief } from '../cards';

const VALIDATION_NAMES: Record<ValidationKind, string> = { footnotes: 'Notas de rodapé', links: 'Links', epub: 'EPUBCheck', accessibility: 'Acessibilidade (ACE)' };

/** Corre uma validação, ou todas por ordem (`type: "all"`); por omissão o ACE. Uma que falhe não impede as outras. */
export const runValidationTool: AiTool = {
    name: 'run_validation',
    async run(input, { workspace, suggest, card }) {
        const type = input.type;
        const kinds: readonly ValidationKind[] = type === 'all' ? VALIDATION_ORDER : (VALIDATION_ORDER as readonly unknown[]).includes(type) ? [type as ValidationKind] : ['accessibility'];
        const done = await Promise.all(kinds.map(async (kind): Promise<{ validacao: ValidationKind; ok: boolean; problemas: number; detalhe?: ValidationDigest; erro?: string }> => {
            const digest = await workspace.validate(kind);
            if (!digest) return { validacao: kind, ok: false, problemas: 0, erro: 'não foi possível correr (modo leitura ou falhou)' };
            const problems = digest.groups.reduce((n, g) => n + g.count, 0);
            return problems ? { validacao: kind, ok: false, problemas: problems, detalhe: digest } : { validacao: kind, ok: true, problemas: 0 };
        }));
        card({ kind: 'validations', results: done.map((d) => ({
            name: VALIDATION_NAMES[d.validacao], ok: d.ok, problems: d.problemas, ...(d.erro && { error: d.erro }),
            groups: (d.detalhe?.groups ?? []).slice(0, 6).map((g) => ({ rule: g.rule, severity: g.severity, count: g.count, brief: brief(g.description) })),
        })) });
        if (done.some((x) => x.problemas > 0)) suggest({ label: 'Propor correções', prompt: 'Propõe correções para os problemas das validações', edits: true });
        if (done.every((d) => d.erro)) return { content: 'Não foi possível correr a validação (modo leitura ou falhou). Diz ao utilizador para a correr no menu Validações.', is_error: true };
        return { content: JSON.stringify({ validacoes: done, nota: 'a interface mostra o resultado em cartão (uma linha por validação e as regras com problemas): não o repitas; diz o veredicto e o que fazer em cada problema, uma frase curta por problema' }) };
    },
};

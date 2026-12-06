import { VALIDATION_ORDER, type ValidationKind, type ValidationDigest } from '../../../../utils/validation-digest';
import { buildChecklist } from '../publicationChecklist';
import type { AiTool } from './aiTool';

/** "O livro está pronto?": os dados do livro e as quatro validações juntos numa lista de itens (ver publicationChecklist.ts). */
export const checkPublicationTool: AiTool = {
    name: 'check_publication',
    async run(_input, { workspace, suggest, card }) {
        const facts = await workspace.publicationFacts();
        if (!facts) return { content: 'Não foi possível ler os dados do livro.', is_error: true };
        const validations: { kind: ValidationKind; digest: ValidationDigest | null }[] = await Promise.all(VALIDATION_ORDER.map(async (kind) => ({ kind, digest: await workspace.validate(kind) })));
        const items = buildChecklist(facts, validations);
        card({ kind: 'checklist', items });
        if (items.some((i) => i.estado === 'falta' || i.estado === 'aviso')) suggest({ label: 'Relatório com todas as falhas', prompt: 'Prepara um relatório com todas as falhas do livro' });
        return { content: JSON.stringify({ itens: items, nota: 'a interface já mostra esta lista ao utilizador, em cartão, por baixo da tua resposta: não a repitas nem a copies; responde com UMA frase (o veredicto e o que mais pesa). Cada item de validação traz as regras com problemas e a descrição; só chamas run_validation se o utilizador pedir mais detalhe (ficheiros, exemplos)' }) };
    },
};

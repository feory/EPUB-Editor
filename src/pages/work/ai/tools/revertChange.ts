import type { AiChange } from '../../../../api/ebooks-api';
import type { AiTool } from './aiTool';

/** O que ainda se pode fazer a uma alteração registada: revertê-la, repô-la (se já foi revertida) ou nada (a limpeza apagou a versão). */
export const changeAction = (c: AiChange): 'reverter' | 'repor' | null =>
    c.revertedAt ? (c.restoreHtmlFile || c.restoreCssFile ? 'repor' : null) : (c.htmlFile || c.cssFile ? 'reverter' : null);

const MAX_LISTED = 15;

/** Sem `id` lista as alterações da IA; com `id` oferece o botão Confirmar. Nunca mexe no livro: quem reverte é o utilizador. */
export const revertChangeTool: AiTool = {
    name: 'revert_change',
    async run(input, { workspace, offerRevert }) {
        const changes = await workspace.changes();
        const { id } = input;
        if (typeof id !== 'string' || !id) {
            return { content: JSON.stringify({
                alteracoes: changes.slice(0, MAX_LISTED).map((c) => ({ id: c.id, quando: c.at, por: c.by, pedido: c.request, resumo: c.lines, revertida: !!c.revertedAt, podes: changeAction(c) })),
                total: changes.length,
            }) };
        }
        if (workspace.readOnly()) return { content: 'Modo leitura: não se pode reverter.', is_error: true };
        const change = changes.find((c) => c.id === id);
        if (!change) return { content: 'Não há nenhuma alteração com esse id.', is_error: true };
        const action = changeAction(change);
        if (!action) return { content: 'A versão anterior dessa alteração já não existe (a limpeza automática apagou-a): não se pode reverter nem repor.', is_error: true };
        offerRevert(change);
        return { content: JSON.stringify({ acao: action, pedido: change.request, nota: 'A interface mostra o botão Confirmar. Nada mudou: só muda quando o utilizador carregar. O que editou depois dessa alteração perde-se (fica no histórico).' }) };
    },
};

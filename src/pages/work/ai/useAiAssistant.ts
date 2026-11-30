import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { ebooksApi } from '../../../api/ebooks-api';
import { runAgent, appliedNote, discardedNote, renameProposalStyle, summarizeProposal, type AgentMessage, type AgentResult } from './aiAgent';
import { blockContext, type SelectedBlocks } from './aiSelection';
import type { AiWorkspace } from './aiWorkspace';
import { aiErrorMessage } from './aiError';
import { applyStylePlan } from '../../../utils/book-styles';
import { chatKey, compactHistory, loadChat, saveChat } from './chatStore';
import { changeAction } from './tools/revertChange';
import type { AiChange } from '../../../api/ebooks-api';

export interface AiLine { role: 'user' | 'assistant'; text: string }

const LOST_PROPOSAL = 'A proposta que estava por aplicar perdeu-se ao recarregar a página; nada foi alterado. Pede de novo se a quiseres.';

/** Estado do painel de IA: conversa (para mostrar), mensagens da API (para continuar), proposta pendente. A conversa sobrevive a recarregar (chatStore.ts). */
export function useAiAssistant({ isbn, userId, workspace, selected: scoped }: {
    isbn: string | undefined;
    userId: string | number | undefined;
    workspace: AiWorkspace;
    /** O bloco selecionado no editor (null = nenhum): limita o pedido a ele. Estado reativo, por isso vem à parte do workspace. */
    selected: SelectedBlocks | null;
}) {
    const key = chatKey(isbn, userId);
    const [stored] = useState(() => loadChat(key)); // lido uma vez, ao abrir o livro
    // Uma proposta por aplicar não se guarda (o livro pode ter mudado): avisa-se o utilizador e o modelo.
    const [lines, setLines] = useState<AiLine[]>(() => (stored?.pending ? [...stored.lines, { role: 'assistant', text: LOST_PROPOSAL }] : stored?.lines ?? []));
    const [proposal, setProposal] = useState<AgentResult['proposal']>(null);
    // O relatório preparado (texto) fica disponível até pedir outro ou limpar a conversa; não se guarda ao recarregar a página.
    const [report, setReport] = useState<string | null>(null);
    const [pendingRevert, setPendingRevert] = useState<AiChange | null>(null); // à espera de Confirmar
    const [suggestions, setSuggestions] = useState<AgentResult['suggestions']>([]); // botões do passo seguinte, até ao pedido seguinte
    const [busy, setBusy] = useState(false);
    const [step, setStep] = useState(''); // o que o assistente está a fazer (vazio = nada em especial)
    const [error, setError] = useState('');
    const history = useRef<AgentMessage[]>(stored ? (stored.pending ? [...stored.history, { role: 'user', content: `[Sistema: ${LOST_PROPOSAL}]` }] : stored.history) : []);
    const request = useRef('');
    const controller = useRef<AbortController | null>(null);

    // Guarda a conversa a cada mudança (as mensagens da API mudam sempre juntamente com `lines` ou `proposal`).
    const persist = useCallback(() => saveChat(key, { lines, history: history.current, pending: !!proposal }), [key, lines, proposal]);
    useEffect(() => { persist(); }, [persist]);

    /** `true` se o pedido terminou; `false` se não chegou a correr, falhou ou foi cancelado (a interface devolve o texto à caixa). */
    const send = useCallback(async (text: string, only: SelectedBlocks | null = scoped): Promise<boolean> => {
        if (!isbn || !text.trim() || busy) return false;
        request.current = text.trim();
        const block = only ? workspace.locate(only) : null;
        if (only && !block) { setError('Não encontrei os blocos selecionados no livro. Seleciona-os de novo no editor ou tira o âmbito (×).'); return false; }
        setLines((l) => [...l, { role: 'user', text: request.current }]);
        setProposal(null); setPendingRevert(null); setSuggestions([]); setError(''); setBusy(true);
        const abort = controller.current = new AbortController();
        try {
            const result = await runAgent({
                messages: [...history.current, { role: 'user', content: block ? blockContext(workspace.parts(), block) + request.current : request.current }],
                scope: block,
                signal: abort.signal,
                onStep: setStep,
                send: async (messages, signal) => (await ebooksApi.aiChat(isbn, messages, signal)).data,
                workspace,
            });
            history.current = compactHistory(result.messages); // só o texto: as ferramentas não se reenviam nos pedidos seguintes (poupa tokens)
            setLines((l) => [...l, { role: 'assistant', text: result.text || '(sem resposta)' }]);
            setProposal(result.proposal);
            setPendingRevert(result.revert);
            if (result.report) setReport(result.report);
            setSuggestions(result.suggestions);
            return true;
        } catch (e) {
            if (abort.signal.aborted) { setLines((l) => [...l, { role: 'assistant', text: 'Pedido cancelado.' }]); return false; }
            setError(aiErrorMessage(e));
            return false;
        } finally { controller.current = null; setStep(''); setBusy(false); }
    }, [isbn, busy, workspace, scoped]);

    /** Parar: cancela o pedido em curso (o modelo deixa de ser chamado; o que a ferramenta já corria acaba sozinho). */
    const stop = useCallback(() => controller.current?.abort(), []);

    const apply = useCallback(async () => {
        if (!proposal) return;
        setBusy(true); setError('');
        try {
            await workspace.apply(proposal, request.current, summarizeProposal(proposal));
            history.current = [...history.current, appliedNote(proposal)]; // o modelo tem de saber que foi aplicado
            setProposal(null);
        } catch { setError('Não foi possível aplicar (gravar a versão anterior falhou).'); }
        finally { setBusy(false); }
    }, [proposal, workspace]);

    /** O utilizador muda o nome de um estilo novo da proposta; o resultado (ou o erro) volta para a interface. */
    const renameStyle = useCallback((oldCls: string, name: string): string | null => {
        if (!proposal) return null;
        const res = renameProposalStyle(proposal, oldCls, name, { parts: workspace.parts(), css: workspace.css() });
        if ('error' in res) return res.error;
        setProposal(res.proposal);
        return null;
    }, [proposal, workspace]);

    /** O utilizador confirma reverter (ou repor). O modelo tem de o saber (senão julga o livro como estava). */
    const confirmRevert = useCallback(async () => {
        if (!pendingRevert) return;
        const reverting = changeAction(pendingRevert) === 'reverter';
        setBusy(true); setError('');
        if (await (reverting ? workspace.revert(pendingRevert) : workspace.restore(pendingRevert))) {
            history.current = [...history.current, { role: 'user', content: reverting
                ? `[Sistema: o utilizador REVERTEU a alteração "${pendingRevert.request}". O livro e os estilos voltaram ao estado anterior a ela.]`
                : `[Sistema: o utilizador REPÔS a alteração "${pendingRevert.request}": volta a estar aplicada.]` }];
            setLines((l) => [...l, { role: 'assistant', text: reverting ? 'Alteração revertida.' : 'Alteração reposta.' }]);
            setPendingRevert(null); setProposal(null); // uma proposta calculada antes já não vale
        } else setError(reverting ? 'Não foi possível reverter.' : 'Não foi possível repor.');
        setBusy(false);
    }, [pendingRevert, workspace]);
    const cancelRevert = useCallback(() => setPendingRevert(null), []);

    const discard = useCallback(() => {
        if (proposal) history.current = [...history.current, discardedNote()];
        setProposal(null);
    }, [proposal]);
    const reset = useCallback(() => { history.current = []; setLines([]); setProposal(null); setReport(null); setPendingRevert(null); setSuggestions([]); setError(''); }, []); // o efeito apaga o que estava guardado

    /** O CSS do livro antes e depois da proposta (para o exemplo visual): calculado uma vez por proposta, não a cada render. */
    const previewCss = useMemo(() => {
        if (!proposal) return null;
        const before = workspace.css();
        return { before, after: applyStylePlan(before, proposal.styles, proposal.edits, proposal.removals).css };
    }, [proposal, workspace]);

    return { lines, proposal, previewCss, report, suggestions, busy, step, error, scoped, send, stop, apply, discard, renameStyle, pendingRevert, confirmRevert, cancelRevert, reset };
}

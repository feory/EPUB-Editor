import { useState, useMemo, useCallback, useSyncExternalStore } from 'react';
import { ebooksApi } from '../../../api/ebooks-api';
import type { SelectedBlocks } from './aiSelection';
import type { AiWorkspace } from './aiWorkspace';
import { applyStylePlan } from '../../../utils/book-styles';
import { useLive } from '../../../hooks/useLive';
import { chatKey, loadChat, saveChat } from './chatStore';
import { createConversation } from './conversation';
import { finishStream, parseSse } from './aiStream';

/** Liga a conversa (conversation.ts) ao React, ao servidor e ao localStorage. */
export function useAiAssistant({ isbn, userId, workspace, selected: scoped }: {
    isbn: string | undefined;
    userId: string | number | undefined;
    workspace: AiWorkspace;
    /** O bloco selecionado no editor (null = nenhum): limita o pedido a ele. Estado reativo, por isso vem à parte do workspace. */
    selected: SelectedBlocks | null;
}) {
    const live = useLive({ isbn, key: chatKey(isbn, userId) });
    const [conversation] = useState(() => createConversation({
        workspace,
        stored: loadChat(chatKey(isbn, userId)), // lido uma vez, ao abrir o livro
        save: (chat) => saveChat(live.current.key, chat),
        chat: async (messages, signal, onText) =>
            finishStream(await ebooksApi.aiChatStream(live.current.isbn!, messages, (raw) => onText?.(parseSse(raw).text), signal)),
    }));
    const state = useSyncExternalStore(conversation.subscribe, conversation.state);
    const send = useCallback((text: string) => conversation.send(text, scoped), [conversation, scoped]);

    /** O CSS do livro antes e depois da proposta (para o exemplo visual): calculado uma vez por proposta, não a cada render. */
    const previewCss = useMemo(() => {
        const { proposal } = state;
        if (!proposal) return null;
        const before = workspace.css();
        return { before, after: applyStylePlan(before, proposal.styles, proposal.edits, proposal.removals).css };
    }, [state.proposal, workspace]); // eslint-disable-line react-hooks/exhaustive-deps

    const { direct, warm, starters, apply, stop, discard, renameStyle, confirmRevert, cancelRevert, confirmCompress, cancelCompress, revertLast, reset } = conversation;
    return { ...state, previewCss, scoped, send, direct, warm, starters, stop, apply, discard, renameStyle, confirmRevert, cancelRevert, confirmCompress, cancelCompress, revertLast, reset };
}

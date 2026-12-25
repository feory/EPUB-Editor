import { useEffect, useRef, useState } from 'react';
import { ebooksApi, type PresenceStatus } from '../../../api/ebooks-api';
import { setLockedHandler } from '../../../api/client';
import { useNotification } from '../../../context/NotificationContext';

const HEARTBEAT_MS = 5_000;

const open = new Map<string, number>(); // livros abertos neste separador

const leaving = new Map<string, Promise<void>>(); // gravações de saída a decorrer

/** Espera pela gravação da última saída deste livro: abri-lo antes mostrava o texto anterior a ela. */
export const whenLeft = (isbn: string): Promise<unknown> =>
    Promise.race([leaving.get(isbn), new Promise((r) => setTimeout(r, leaving.has(isbn) ? 10_000 : 0))]); // presa na rede: abre-se na mesma

/** Liberta o livro para outro utilizador só depois de `saved`: antes, a gravação da saída chegava já sem o lock e era recusada. */
export async function releaseAfter(isbn: string, saved: Promise<void>): Promise<void> {
    leaving.set(isbn, saved);
    await saved;
    if (leaving.get(isbn) === saved) leaving.delete(isbn);
    if (!open.get(isbn)) ebooksApi.releasePresence(isbn); // reaberto entretanto: o lock é desse
}

export interface PresenceState {
    readOnly: boolean;          // fixado na 1ª resposta; só muda se perder o lock (lost)
    lost: boolean;              // começou a editar mas outro ficou com o lock (ex. portátil suspenso)
    holderEmail: string | null; // quem está a editar
    others: string[];           // outros utilizadores presentes
    freed: boolean;             // começou readonly mas o lock libertou-se → recarregar p/ editar
}

export function usePresence(isbn: string | undefined): PresenceState {
    const { showNotification } = useNotification();
    const [state, setState] = useState<PresenceState>({ readOnly: false, lost: false, holderEmail: null, others: [], freed: false });
    const readOnlyRef = useRef<boolean | null>(null); // null = ainda não determinado
    const lostRef = useRef(false);

    useEffect(() => {
        if (!isbn) return;
        let cancelled = false;
        open.set(isbn, (open.get(isbn) ?? 0) + 1);

        const apply = (s: PresenceStatus) => {
            if (cancelled) return;
            if (readOnlyRef.current === null) readOnlyRef.current = !s.canEdit; // fixa na 1ª resposta
            else if (!readOnlyRef.current && !s.canEdit) lostRef.current = readOnlyRef.current = true; // até recarregar: o texto daqui já não é o último
            const readOnly = readOnlyRef.current;
            const next: PresenceState = {
                readOnly,
                lost: lostRef.current,
                holderEmail: s.holderEmail,
                others: s.others,
                freed: readOnly && s.canEdit, // era leitura, agora podia editar
            };
            setState(prev => JSON.stringify(prev) === JSON.stringify(next) ? prev : next); // sem novidades não redesenha a página do editor
        };

        const beat = () => ebooksApi.heartbeat(isbn).then(r => apply(r.data)).catch(() => { /* TTL trata */ });
        beat();
        const interval = setInterval(beat, HEARTBEAT_MS);
        const onHide = () => ebooksApi.releasePresence(isbn);
        window.addEventListener('pagehide', onHide);

        // backstop: escrita rejeitada pelo servidor (409 locked)
        setLockedHandler((reason) => reason === 'trashed'
            ? showNotification('error', 'Não gravado: este livro está na reciclagem. Restaura-o para continuar; o teu texto fica guardado neste computador.', 10_000)
            : reason === 'stale'
            ? showNotification('error', 'Não gravado: há uma versão mais recente deste livro. Recarrega a página; o teu texto fica guardado neste computador para comparar.', 10_000)
            : showNotification('info', 'Modo leitura: outro utilizador está a editar este projeto.'));

        return () => {
            cancelled = true;
            clearInterval(interval);
            window.removeEventListener('pagehide', onHide);
            setLockedHandler(null);
            open.set(isbn, (open.get(isbn) ?? 1) - 1); // quem liberta é a saída do editor, depois de gravar (releaseAfter)
        };
    }, [isbn, showNotification]);

    return state;
}

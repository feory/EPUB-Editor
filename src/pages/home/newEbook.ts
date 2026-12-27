import type { AxiosError } from 'axios';
import type { QueryClient } from '@tanstack/react-query';

/** O motivo de um 409 já escrito pelo servidor (ISBN ocupado…); 'locked' e 'trashed' são códigos, não frases. */
export const conflictMessage = (e: AxiosError<{ error: string }>) => {
    const reason = e.response?.status === 409 ? e.response.data?.error : undefined;
    return reason && !['locked', 'trashed'].includes(reason) ? reason : undefined;
};

// Ebook acabado de criar (novo ou importado) com o ISBN de um que foi apagado nesta sessão: o cache
// desse ISBN (conteúdo com staleTime: Infinity, histórico…) é do ebook antigo — o editor mostrava-o e
// gravava-o por cima da importação nova. Esquecer tudo o que é deste ISBN antes de abrir o editor.
export const forgetEbookCache = (queryClient: QueryClient, isbn: string) => queryClient.removeQueries({ predicate: q => q.queryKey[1] === isbn });

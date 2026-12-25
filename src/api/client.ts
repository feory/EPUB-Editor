import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios';

let accessToken: string | null = null;
let isRefreshing = false;
let failedQueue: Array<{ resolve: (token: string) => void; reject: (err: unknown) => void }> = [];

export function setAccessToken(token: string | null) {
  accessToken = token;
}

/**
 * Renova a sessão com o refresh token (cookie de uso único, rodado pelo servidor). O lock do browser serializa as renovações
 * entre separadores: sem ele, duas janelas a renovar ao mesmo tempo gastavam o mesmo cookie e uma ia parar ao login.
 */
export function refreshSession<T>(refresh: () => Promise<T>): Promise<T> {
  return navigator.locks ? navigator.locks.request('auth-refresh', refresh) as Promise<T> : refresh();
}

export function getAccessToken() {
  return accessToken;
}

// Bridge p/ surfaçar um save recusado (409) na UI: 'locked' = outro detém o lock; 'stale' = há uma versão mais recente;
// 'trashed' = o livro foi para a reciclagem.
export type SaveRefusal = 'locked' | 'stale' | 'trashed';
let onLocked: ((reason: SaveRefusal) => void) | null = null;
export function setLockedHandler(fn: ((reason: SaveRefusal) => void) | null) {
  onLocked = fn;
}

// A versão do livro de onde o texto deste separador partiu (isbn → ficheiro do histórico); o save envia-a (ver saveContent no servidor).
export const contentBase = new Map<string, string>();

// Identidade única por separador/janela (não por utilizador) — distingue 2 janelas da mesma conta
export const clientId = crypto.randomUUID();

const apiClient = axios.create({
  baseURL: '/api',
  headers: { 'Content-Type': 'application/json' },
  withCredentials: true,
});

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (accessToken) config.headers['Authorization'] = `Bearer ${accessToken}`;
  config.headers['X-Client-Id'] = clientId;
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    const refusal = error.response?.status === 409 ? error.response?.data?.error : undefined;
    if (refusal === 'locked' || refusal === 'stale' || refusal === 'trashed') {
      onLocked?.(refusal);
      return Promise.reject(error);
    }
    if (error.response?.status !== 401 || original?._retry) {
      return Promise.reject(error);
    }
    if (original?.url?.includes('/auth/refresh') || original?.url?.includes('/auth/login')) {
      return Promise.reject(error);
    }
    original._retry = true;

    if (isRefreshing) {
      return new Promise((resolve, reject) => {
        failedQueue.push({ resolve, reject });
      }).then((token) => {
        original.headers['Authorization'] = `Bearer ${token}`;
        return apiClient(original);
      });
    }

    isRefreshing = true;
    try {
      const { data } = await refreshSession(() => apiClient.post('/auth/refresh', {}));
      const newToken: string = data.accessToken;
      setAccessToken(newToken);
      failedQueue.forEach((q) => q.resolve(newToken));
      failedQueue = [];
      original.headers['Authorization'] = `Bearer ${newToken}`;
      return apiClient(original);
    } catch (refreshError) {
      failedQueue.forEach((q) => q.reject(refreshError));
      failedQueue = [];
      // Só o 401 diz que a sessão acabou. Servidor a reiniciar (502) ou rede em baixo: fica na página, com o texto por gravar.
      if ((refreshError as AxiosError).response?.status === 401) {
        setAccessToken(null);
        window.location.reload(); // ao recarregar, o ProtectedRoute pede o login e volta a este endereço
      }
      return Promise.reject(refreshError);
    } finally {
      isRefreshing = false;
    }
  }
);

export default apiClient;

import apiClient, { getAccessToken, clientId, contentBase } from './client';
import type { GrammarMatch } from '../pages/work/hooks/useEbookGrammar';
import type { IdmlStyleSuggestion, idmlStyleRequest } from '../../shared/idml-styles-contract.js';

/** Uma alteração da IA registada no livro; `htmlFile`/`cssFile` = o estado ANTERIOR guardado no histórico. */
/** Sugestão da IA para um estilo do IDML (server/routes/ai.js parseIdmlStyles). Com `new`, `target` é ignorado. */
// Sugestão da IA para um estilo do IDML: o tipo vem do contrato partilhado com o servidor.
export type { IdmlStyleSuggestion } from '../../shared/idml-styles-contract.js';

export interface AiChange {
    id: string;
    at: string;
    by: string;
    request: string;
    lines: string[];
    htmlFile?: string;
    cssFile?: string;
    revertedAt?: string;
    revertedBy?: string;
    /** Estado de antes de reverter (para repor). */
    restoreHtmlFile?: string;
    restoreCssFile?: string;
}

export interface PresenceStatus {
    holderId: string | null;
    holderEmail: string | null;
    others: string[];
    canEdit: boolean;
}

export interface Ebook {
    ebook_isbn: string;
    physical_isbn: string;
    title: string;
    author: string;
    description?: string;               // só em `get`: a lista (`getAll`) vem sem ela
    publisher?: string;
    language?: string;
    subjects?: string;
    pub_date?: string;
    status: 'in_progress' | 'completed';
    created_at?: string;
    deleted_at?: string;
    legacy_loaded_at?: string | null;   // AAAA-MM-DD em que veio da plataforma antiga (null = não veio de lá)
    needs_import?: boolean;             // veio da plataforma antiga e ainda não tem conteúdo no editor (calculado pelo servidor)
    owner_email?: string | null;
    owner_name?: string | null;
    user_id?: number;
    access?: EbookAccess;           // calculado pelo servidor (server/access.ts): o cliente não deduz de user_id/role
}

/** O que o utilizador atual pode fazer ao ebook (ver server/access.js). */
export interface EbookAccess {
    relation: 'owner' | 'admin' | 'shared' | null;
    delete: boolean;          // enviar para a reciclagem
    manageShares: boolean;    // gerir as partilhas dos outros
    leave: boolean;           // remover a própria partilha
}

export interface ShareUser {
    id: number;
    email: string;
    name: string;
}

export interface Comment {
    id: number;
    ebook_isbn: string;
    anchor_id: string;
    parent_id: number | null;
    user_id: number;
    user_email: string | null; // null: utilizador removido
    user_name: string;
    text: string;
    resolved: 0 | 1;
    created_at: string;
}

export interface DiskUsageBook {
    isbn: string;
    title: string | null;
    author: string | null;
    creator: string | null;
    status: 'active' | 'trashed' | 'orphaned';
    deletedAt: string | null;
    epub: number;
    history: number;
    images: number;
    thumbnails: number;
    aceReports: number;
    misc: number;
    total: number;
}

export interface DiskUsageBucket {
    count: number;
    totalBytes: number;
    categoryTotals?: Record<'epub' | 'history' | 'images' | 'thumbnails' | 'aceReports' | 'misc', number>;
    books: DiskUsageBook[];
}

export interface DiskUsageResponse {
    generatedAt: string;
    active: DiskUsageBucket;
    trash: DiskUsageBucket;
    orphaned: DiskUsageBucket;
    grandTotalBytes: number;
}

export interface BackupRun {
    id: number;
    started_at: string;
    finished_at: string | null;
    status: 'running' | 'success' | 'error';
    source: 'manual' | 'cron';
    summary: string | null;
    progress?: { done: string; total: string; percent: number; speed: string; eta: string | null } | null; // só na que está a correr; null = a preparar
}

export interface CleanupLastRun {
    at: string;
    status: 'success' | 'error';
    deletedCount?: number;
    sizeSavedMB?: string;
    failedBooks?: number;
    error?: string;
}

export interface CleanupSettings {
    retentionDays: number;
    schedule: string;
    lastRun: CleanupLastRun | null;
}

export interface ActiveSession {
    isbn: string;
    title: string | null;
    holderEmail: string | null;
    minutesAgo: number;
    others: string[];
}

export interface ActivityLogEntry {
    id: number;
    created_at: string;
    user_id: number | null;
    user_email: string | null;
    action: string;
    target: string | null;
    meta: string | null; // JSON, parse client-side
    ip: string | null;
}

export interface HealthResponse {
    status: string;
    version: string;
    runtime: string;
    uptime: number; // segundos desde o arranque do processo (process.uptime())
    memory: { rss: number; heapTotal: number; heapUsed: number; external: number; arrayBuffers: number };
    deps: { epubcheck: string };
}

export interface HistoryFile {
    filename: string;
    timestamp: string;
    label?: string;   // versão marcada pelo utilizador (protegida da limpeza automática)
}

export interface EpubFile {
    filename: string;
    timestamp: string;
    size: number;
}

export interface ValidationIssue {
    message: string;
    rule?: string;
    description?: string;
    file?: string;
    impact?: string;
    location?: string;
    html?: string;
    outcome?: string;
}

export interface ValidationResult {
    valid: boolean;
    errors: ValidationIssue[];
    warnings: ValidationIssue[];
    summary?: string;
}

export const ebooksApi = {
    // List all ebooks
    getAll: () => apiClient.get<{ data: Ebook[] }>('/ebooks'),

    // Get a single ebook
    get: (isbn: string) => apiClient.get<{ data: Ebook }>(`/ebooks/${isbn}`),

    // Create a new ebook
    create: (data: Omit<Ebook, 'status'>) => apiClient.post('/ebooks', data),

    // Delete ebook
    deleteEbook: (isbn: string) => apiClient.delete(`/ebooks/${isbn}`),

    // Update ebook status
    updateStatus: (isbn: string, status: Ebook['status']) =>
        apiClient.put(`/ebooks/${isbn}/status`, { status }),

    updateMetadata: (isbn: string, data: Partial<Ebook>) => 
        apiClient.put(`/ebooks/${isbn}/metadata`, data),

    // Cover management
    getCover: (isbn: string) => apiClient.get(`/ebooks/${isbn}/cover`, { responseType: 'blob' }),
    
    uploadCover: (isbn: string, formData: FormData) =>
        apiClient.post(`/ebooks/${isbn}/cover`, formData, {
            headers: { 'Content-Type': 'multipart/form-data' }
        }),

    deleteCover: (isbn: string) => apiClient.delete(`/ebooks/${isbn}/cover`),


    // Content management
    // Sem `filename` = o texto que se vai editar: fica a base do próximo save. Uma versão antiga (histórico, diff) não a muda.
    getContent: async (isbn: string, filename?: string) => {
        try {
            const res = await apiClient.get<{ content: string; filename: string }>(`/ebooks/${isbn}/content`, {
                params: { filename }
            });
            if (!filename) contentBase.set(isbn, res.data.filename);
            return res;
        } catch (err) {
            if (!filename && (err as { response?: { status?: number } }).response?.status === 404) contentBase.set(isbn, '');
            throw err;
        }
    },

    saveContent: async (isbn: string, content: string) => {
        const res = await apiClient.post<{ filename: string }>(`/ebooks/${isbn}/content`, { content, base: contentBase.get(isbn) });
        contentBase.set(isbn, res.data.filename);
        return res;
    },

    // IA do editor: uma resposta do modelo por chamada (as ferramentas correm no cliente — pages/work/ai/aiAgent.ts)
    aiChat: (isbn: string, messages: unknown[], signal?: AbortSignal) =>
        apiClient.post<{ content: { type: string; [key: string]: unknown }[]; stop_reason: string | null }>(`/ebooks/${isbn}/ai`, { messages }, { timeout: 180_000, signal }),

    // O mesmo em SSE: `onText` recebe o texto acumulado da resposta à medida que o modelo o escreve; devolve o SSE completo (pages/work/ai/aiStream.ts)
    aiChatStream: async (isbn: string, messages: unknown[], onText: (raw: string) => void, signal?: AbortSignal): Promise<string> => {
        try {
            const { data } = await apiClient.post<string>(`/ebooks/${isbn}/ai`, { messages, stream: true }, {
                timeout: 180_000, signal, responseType: 'text', transformResponse: (d) => d,
                onDownloadProgress: (e) => onText(String((e.event?.target as XMLHttpRequest | undefined)?.responseText ?? '')),
            });
            return data;
        } catch (e) {
            // erros antes do stream (400, 429…) chegam como texto JSON: o resto da app espera `data.error`
            const res = (e as { response?: { data?: unknown } }).response;
            if (typeof res?.data === 'string') { try { res.data = JSON.parse(res.data); } catch { /* fica como veio */ } }
            throw e;
        }
    },

    // Texto alternativo das imagens: o servidor lê as imagens do disco e pede a descrição ao modelo de visão (lotes de até 10)
    aiAlt: (isbn: string, images: { id: string; chapter: string; before: string; after: string }[], language: string) =>
        apiClient.post<{ results: ({ id: string; alt: string; decorative: boolean } | { id: string; error: string })[]; usage: { input_tokens: number; output_tokens: number } }>(
            `/ebooks/${isbn}/ai-alt`, { images, language }, { timeout: 180_000 }),

    // Importação IDML: a IA sugere, por estilo de parágrafo, um destino do editor ou um estilo novo (uma só chamada ao modelo)
    aiIdmlStyles: (isbn: string, body: ReturnType<typeof idmlStyleRequest>) =>
        apiClient.post<{ styles: Record<string, IdmlStyleSuggestion> }>(`/ebooks/${isbn}/ai-idml-styles`, body, { timeout: 180_000 }),

    // Relatório do assistente como página HTML (devolve o endereço)
    saveReport: (isbn: string, html: string) =>
        apiClient.post<{ url: string }>(`/ebooks/${isbn}/report`, html, { headers: { 'Content-Type': 'text/html' }, transformRequest: [(d) => d] }),

    // Print PDF (viewer lado a lado no editor)
    getPrintPdf: (isbn: string) =>
        apiClient.get(`/ebooks/${isbn}/print-pdf`, { responseType: 'arraybuffer', validateStatus: s => s === 200 || s === 404 }),

    uploadPrintPdf: (isbn: string, data: ArrayBuffer | Blob) =>
        apiClient.post(`/ebooks/${isbn}/print-pdf`, data, { headers: { 'Content-Type': 'application/pdf' } }),

    // Images management
    uploadImage: (isbn: string, imageId: string, formData: FormData) =>
        apiClient.post(`/ebooks/${isbn}/images/${imageId}`, formData, {
            headers: { 'Content-Type': 'multipart/form-data' }
        }),

    uploadImages: (isbn: string, formData: FormData) => 
        apiClient.post<{ saved: { id: string; filename: string }[] }>(`/ebooks/${isbn}/images/batch`, formData, {
            headers: { 'Content-Type': 'multipart/form-data' }
        }),

    getImage: (isbn: string, imageId: string) =>
        apiClient.get(`/ebooks/${isbn}/images/${imageId}`, { responseType: 'blob' }),

    listImages: (isbn: string) =>
        apiClient.get<{ images: Array<{ id: string; filename: string; size: number; modified: number; dimensions: { width: number; height: number } | null }> }>(`/ebooks/${isbn}/images`),

    compressImages: (isbn: string, opts: { maxWidth?: number; quality?: number } = {}) =>
        apiClient.post<{ total: number; compressed: number; before: number; after: number; maxWidth: number; quality: number }>(`/ebooks/${isbn}/images/compress`, opts, { timeout: 300_000 }),

    deleteImage: (isbn: string, imageId: string) =>
        apiClient.delete(`/ebooks/${isbn}/images/${imageId}`),

    renameImage: (isbn: string, oldImageId: string, newName: string) =>
        apiClient.put<{ message: string; oldId: string; newId: string; filename: string }>(
            `/ebooks/${isbn}/images/${oldImageId}`,
            { newName }
        ),

    // History
    setHistoryLabel: (isbn: string, filename: string, label: string) => apiClient.put<{ label: string }>(`/ebooks/${isbn}/history/${filename}`, { label }),
    // Registo das alterações da IA (com Reverter): ver server/ai-changes.js
    listAiChanges: (isbn: string) => apiClient.get<{ changes: AiChange[] }>(`/ebooks/${isbn}/ai-changes`).then((r) => r.data.changes),
    addAiChange: (isbn: string, body: { request: string; lines: string[]; htmlFile?: string; cssFile?: string }) => apiClient.post<{ change: AiChange }>(`/ebooks/${isbn}/ai-changes`, body),
    markAiChangeReverted: (isbn: string, id: string, restore: { htmlFile?: string; cssFile?: string } = {}) => apiClient.put<{ change: AiChange }>(`/ebooks/${isbn}/ai-changes/${id}`, restore),
    markAiChangeRestored: (isbn: string, id: string) => apiClient.delete<{ change: AiChange }>(`/ebooks/${isbn}/ai-changes/${id}`),
    // Versões do CSS (antes de a IA o alterar): ver server/routes/content.js
    saveStyleSnapshot: (isbn: string, css: string, label: string) => apiClient.post<{ filename: string }>(`/ebooks/${isbn}/history-style`, { css, label }),
    getStyleSnapshot: (isbn: string, filename: string) => apiClient.get<{ css: string }>(`/ebooks/${isbn}/history-style/${filename}`),
    getHistory: (isbn: string) => apiClient.get<{ history: HistoryFile[] }>(`/ebooks/${isbn}/history`),

    // Validation
    validate: (isbn: string, formData: FormData) =>
        apiClient.post<ValidationResult>(`/ebooks/${isbn}/validate`, formData, {
            headers: { 'Content-Type': 'multipart/form-data' }
        }),

    validateAccessibility: (isbn: string, formData: FormData) =>
        apiClient.post<ValidationResult>(`/ebooks/${isbn}/validate-accessibility`, formData, {
            headers: { 'Content-Type': 'multipart/form-data' }
        }),

    // Assistente da Importação InDesign (página inicial): o livro ainda não existe, por isso nada leva isbn
    aiIndesignChat: (messages: unknown[], signal?: AbortSignal) =>
        apiClient.post<{ content: { type: string; [key: string]: unknown }[]; stop_reason: string | null }>('/ai/indesign', { messages }, { timeout: 180_000, signal }),
    aiIndesignAlt: (images: { id: string; chapter: string; before: string; after: string; media_type: string; data: string }[], language: string, signal?: AbortSignal) =>
        apiClient.post<{ results: ({ id: string; alt: string; decorative: boolean } | { id: string; error: string })[] }>('/ai/indesign-alt', { images, language }, { timeout: 180_000, signal }),
    aiIndesignCover: (image: { media_type: string; data: string }, signal?: AbortSignal) =>
        apiClient.post<{ title: string; author: string }>('/ai/indesign-cover', { image }, { timeout: 120_000, signal }),
    validateIndesign: (formData: FormData, signal?: AbortSignal) =>
        apiClient.post<ValidationResult>('/indesign/validate', formData, { headers: { 'Content-Type': 'multipart/form-data' }, signal }),
    validateIndesignAccessibility: (formData: FormData, signal?: AbortSignal) =>
        apiClient.post<ValidationResult>('/indesign/validate-accessibility', formData, { headers: { 'Content-Type': 'multipart/form-data' }, signal }),

    /** `keep` (só numa verificação do livro inteiro): os hashes em uso; o servidor apaga da cache os outros. */
    saveGrammar: (isbn: string, matches: GrammarMatch[], cache: Record<string, GrammarMatch[]> = {}, keep?: string[]) =>
        apiClient.post(`/ebooks/${isbn}/grammar`, { matches, cache, keep }),
    getGrammar: (isbn: string) => apiClient.get(`/ebooks/${isbn}/grammar`),

    // Comments
    getComments: (isbn: string) => apiClient.get<{ comments: Comment[] }>(`/ebooks/${isbn}/comments`),
    addComment: (isbn: string, anchorId: string, text: string, parentId?: number) =>
        apiClient.post<{ comment: Comment }>(`/ebooks/${isbn}/comments`, { anchorId, text, parentId }),
    resolveComment: (isbn: string, id: number, resolved: boolean) =>
        apiClient.put(`/ebooks/${isbn}/comments/${id}`, { resolved }),
    deleteComment: (isbn: string, id: number) =>
        apiClient.delete(`/ebooks/${isbn}/comments/${id}`),

    // EPUB management
    uploadEpub: (isbn: string, epubBlob: Blob) => {
        const formData = new FormData();
        formData.append('epub', epubBlob, 'ebook.epub');
        return apiClient.post<{ message: string, filename: string }>(`/ebooks/${isbn}/epub`, formData, {
            headers: { 'Content-Type': 'multipart/form-data' }
        });
    },

    getEpub: (isbn: string) =>
        apiClient.get(`/ebooks/${isbn}/epub`, { responseType: 'blob' }),

    getEpubHistory: (isbn: string) =>
        apiClient.get<{ epubs: EpubFile[] }>(`/ebooks/${isbn}/epubs`),

    downloadEpub: (isbn: string, filename: string) =>
        apiClient.get(`/ebooks/${isbn}/epubs/${filename}`, { responseType: 'blob' }),

    // Style (CSS per ebook)
    getStyle: (isbn: string) => apiClient.get<string>(`/ebooks/${isbn}/style`, { responseType: 'text' }),
    saveStyle: (isbn: string, css: string) => apiClient.put(`/ebooks/${isbn}/style`, { css }),

    // Trash / Recycle bin
    getTrash: () => apiClient.get<{ data: Ebook[] }>('/trash'),
    restoreEbook: (isbn: string) => apiClient.post(`/trash/${isbn}/restore`),
    permanentDelete: (isbn: string) => apiClient.delete(`/trash/${isbn}`),

    // Partilha
    getShares: (isbn: string) => apiClient.get<{ data: ShareUser[] }>(`/ebooks/${isbn}/share`),
    shareEbook: (isbn: string, userId: number) => apiClient.post<{ data: ShareUser[] }>(`/ebooks/${isbn}/share`, { userId }),
    unshareEbook: (isbn: string, userId: number) => apiClient.delete<{ data: ShareUser[] }>(`/ebooks/${isbn}/share/${userId}`),

    // Maintenance
    cleanupHistory: () => apiClient.post<{ deletedCount: number, sizeSavedMB: string, failedBooks: number }>('/maintenance/cleanup-history'),
    getCleanupSettings: () => apiClient.get<CleanupSettings>('/maintenance/cleanup-settings'),
    setCleanupSettings: (retentionDays: number, schedule: string) =>
        apiClient.put<{ retentionDays: number, schedule: string }>('/maintenance/cleanup-settings', { retentionDays, schedule }),
    getTrashSettings: () => apiClient.get<CleanupSettings>('/maintenance/trash-settings'),
    setTrashSettings: (retentionDays: number, schedule: string) =>
        apiClient.put<{ retentionDays: number, schedule: string }>('/maintenance/trash-settings', { retentionDays, schedule }),
    getDiskUsage: () => apiClient.get<DiskUsageResponse>('/maintenance/disk-usage'),
    purgeOrphan: (isbn: string) => apiClient.delete<{ message: string }>(`/maintenance/orphans/${isbn}`),
    getActiveSessions: () => apiClient.get<{ data: ActiveSession[] }>('/maintenance/presence'),
    getHealth: () => apiClient.get<HealthResponse>('/health'),
    runBackup: () => apiClient.post<{ message: string }>('/maintenance/backup'),
    getBackupLog: () => apiClient.get<{ data: BackupRun[] }>('/maintenance/backup-log'),
    getBackupSchedule: () => apiClient.get<{ schedule: string }>('/maintenance/backup-schedule'),
    setBackupSchedule: (schedule: string) => apiClient.put<{ schedule: string }>('/maintenance/backup-schedule', { schedule }),
    getActivityLog: () => apiClient.get<{ data: ActivityLogEntry[] }>('/logs'),

    // Presence / edit-lock
    heartbeat: (isbn: string) => apiClient.post<PresenceStatus>(`/ebooks/${isbn}/presence`),
    // keepalive p/ correr no unload; sendBeacon não envia header de auth
    releasePresence: (isbn: string) => {
        const token = getAccessToken();
        fetch(`/api/ebooks/${isbn}/presence`, {
            method: 'DELETE',
            keepalive: true,
            headers: {
                'X-Client-Id': clientId,
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
        }).catch(() => { /* best-effort; o TTL liberta o lock */ });
    },
};

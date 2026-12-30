import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, Search, X, Trash2 } from 'lucide-react';
import { BusyOverlay } from '../components/BusyOverlay';
import ErrorBoundary from '../components/ErrorBoundary';
import { useAuth } from '../context/AuthContext';
import { ebooksApi } from '../api/ebooks-api';
import type { Ebook } from '../api/ebooks-api';
import type { AxiosError } from 'axios';
import { useNotification } from '../context/NotificationContext';
import { MetadataModal } from './work/modals/MetadataModal';
import { useCoverEditor } from './home/useCoverEditor';
import { TrashModal } from './home/TrashModal';
import { ShareModal } from './home/ShareModal';
import { InProgressTable } from './home/InProgressTable';
import { CompletedPanel } from './home/CompletedPanel';
import { CompletedToolbar } from './home/CompletedToolbar';
import { DEFAULT_VIEW } from './home/completedView';
import { EbookGrid } from './home/EbookGrid';
import { AppNavbar } from './home/AppNavbar';
import { useEpubImport } from './home/useEpubImport';
import { useViewMode } from './home/viewMode';
import { conflictMessage } from './home/newEbook';
import { labelOf } from '../utils/person';
import { AiLauncher } from './work/components/AiLauncher';
import { pages } from './routes';

// O assistente só se descarrega quando se usa.
const IndesignAssistantPanel = lazy(() => import('./indesign-ai/IndesignAssistantPanel').then(m => ({ default: m.IndesignAssistantPanel })));

export function HomePage() {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const { showNotification } = useNotification();
    const { user: currentUser, aiEnabled } = useAuth();
    const imports = useEpubImport();
    const [indesignAi, setIndesignAi] = useState(false); // a Importação InDesign em conversa com o assistente (pages/indesign-ai/), pelo botão do Bruno

    const [showMetadataModal, setShowMetadataModal] = useState(false);
    const [selectedEbook, setSelectedEbook] = useState<Ebook | null>(null);
    const [trashOpen, setTrashOpen] = useState(false);
    const [sharingEbook, setSharingEbook] = useState<Ebook | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [completedView, setCompletedView] = useState(DEFAULT_VIEW); // aqui e não no painel: mantém-se ao trocar de separador
    const [ownerFilter, setOwnerFilter] = useState<'all' | 'mine' | 'others'>('all');
    const [searchOpen, setSearchOpen] = useState(false);
    const searchRef = useRef<HTMLDivElement>(null);

    // Clicar fora colapsa a pesquisa (só quando vazia — não destrói um filtro ativo)
    useEffect(() => {
        if (!searchOpen) return;
        const onDown = (e: MouseEvent) => {
            if (searchRef.current && !searchRef.current.contains(e.target as Node) && !searchQuery) {
                setSearchOpen(false);
            }
        };
        document.addEventListener('mousedown', onDown);
        return () => document.removeEventListener('mousedown', onDown);
    }, [searchOpen, searchQuery]);
    const [coverVersions, setCoverVersions] = useState<Record<string, number>>({});
    const [viewMode, setViewMode] = useViewMode();
    const [activeTab, setActiveTab] = useState<'in_progress' | 'completed'>('in_progress');

    const { data: ebooks = [], isLoading: loading } = useQuery({
        queryKey: ['ebooks'],
        queryFn: async () => (await ebooksApi.getAll()).data.data,
    });
    // Com a lista no ecrã, adianta o código do editor (900 KB): o primeiro livro abre sem esperar por ele.
    useEffect(() => {
        if (loading) return;
        const timer = setTimeout(() => { pages.work().catch(() => {}); }, 200);
        return () => clearTimeout(timer);
    }, [loading]);
    const { data: trashEbooks = [] } = useQuery({
        queryKey: ['trash'],
        queryFn: async () => (await ebooksApi.getTrash()).data.data,
    });

    const updateMetadataMutation = useMutation({
        mutationFn: ({ isbn, data }: { isbn: string; data: Partial<Ebook> }) => ebooksApi.updateMetadata(isbn, data),
        onSuccess: (_data, variables) => { queryClient.invalidateQueries({ queryKey: ['ebooks'] }); queryClient.invalidateQueries({ queryKey: ['ebook', variables.isbn] }); setShowMetadataModal(false); showNotification('success', 'Metadados atualizados!'); },
        onError: (e: AxiosError<{ error: string }>) => { showNotification('error', conflictMessage(e) ?? 'Erro ao atualizar metadados.', 6000); },
    });
    const updateStatusMutation = useMutation({
        mutationFn: ({ isbn, status }: { isbn: string; status: Ebook['status']; title: string }) => ebooksApi.updateStatus(isbn, status),
        onSuccess: (_, variables) => {
            queryClient.invalidateQueries({ queryKey: ['ebooks'] });
            queryClient.invalidateQueries({ queryKey: ['ebook', variables.isbn] });
            queryClient.invalidateQueries({ queryKey: ['activity-log'] });
            if (variables.status === 'completed') showNotification('success', `Ebook ${variables.title} concluído!`, 3000);
            else showNotification('success', `Ebook ${variables.title} reaberto.`, 3000);
        },
        onError: (_e, variables) => { showNotification('error', `Erro ao alterar o estado de ${variables.title}.`); },
    });
    const deleteEbookMutation = useMutation({
        mutationFn: (vars: { isbn: string; title: string }) => ebooksApi.deleteEbook(vars.isbn),
        onSuccess: (_data, vars) => { queryClient.invalidateQueries({ queryKey: ['ebooks'] }); queryClient.invalidateQueries({ queryKey: ['trash'] }); queryClient.invalidateQueries({ queryKey: ['activity-log'] }); showNotification('success', `Ebook ${vars.title} movido para a reciclagem.`, 3000); },
        onError: () => { showNotification('error', 'Erro ao eliminar o registo.'); },
    });
    // Ebook partilhado comigo (não sou o dono nem admin): "eliminar" = sair da partilha.
    const isSharedWithMe = (ebook: Ebook) => !!ebook.access?.leave;
    const ownerLabel = (ebook: Ebook): string | null => {
        const relation = ebook.access?.relation;
        if (!relation || relation === 'owner') return null;
        const who = labelOf(ebook.owner_name, ebook.owner_email, 'outro utilizador');
        return relation === 'admin' ? `De ${who}` : `Partilhado por ${who}`;
    };
    const leaveShareMutation = useMutation({
        mutationFn: (vars: { isbn: string; title: string }) => ebooksApi.unshareEbook(vars.isbn, currentUser!.id),
        onSuccess: (_data, vars) => { queryClient.invalidateQueries({ queryKey: ['ebooks'] }); showNotification('success', `Partilha de ${vars.title} removida.`, 3000); },
        onError: () => { showNotification('error', 'Erro ao remover a partilha.'); },
    });
    const removeEbook = (isbn: string) => {
        const ebook = inProgressEbooks.find(e => e.ebook_isbn === isbn);
        const vars = { isbn, title: ebook?.title || '' };
        if (ebook && isSharedWithMe(ebook)) leaveShareMutation.mutate(vars); else deleteEbookMutation.mutate(vars);
    };
    const restoreEbookMutation = useMutation({
        mutationFn: (vars: { isbn: string; title: string }) => ebooksApi.restoreEbook(vars.isbn),
        onSuccess: (_data, vars) => { queryClient.invalidateQueries({ queryKey: ['ebooks'] }); queryClient.invalidateQueries({ queryKey: ['trash'] }); showNotification('success', `Ebook ${vars.title} restaurado.`, 3000); },
        onError: () => { showNotification('error', 'Erro ao restaurar o registo.'); },
    });
    const permanentDeleteMutation = useMutation({
        mutationFn: (isbn: string) => ebooksApi.permanentDelete(isbn),
        onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['trash'] }); queryClient.invalidateQueries({ queryKey: ['activity-log'] }); showNotification('success', 'Ebook eliminado.', 3000); },
        onError: () => { showNotification('error', 'Erro ao eliminar permanentemente.'); },
    });
    const permanentDeleteAllMutation = useMutation({
        // Espera por todos, mesmo que um falhe: a lista só se relê no fim, e diz-se quantos ficaram.
        mutationFn: async (isbns: string[]) => (await Promise.allSettled(isbns.map((isbn) => ebooksApi.permanentDelete(isbn)))).filter(r => r.status === 'rejected').length,
        onSuccess: (failed, isbns) => {
            queryClient.invalidateQueries({ queryKey: ['trash'] });
            queryClient.invalidateQueries({ queryKey: ['activity-log'] });
            if (failed) showNotification('error', `${failed} de ${isbns.length} ebooks não foram eliminados.`);
            else showNotification('success', 'Reciclagem esvaziada.', 3000);
        },
    });
    const toggleStatus = (e: React.MouseEvent, ebook: Ebook) => {
        e.stopPropagation();
        const newStatus = ebook.status === 'in_progress' ? 'completed' : 'in_progress';
        updateStatusMutation.mutate({ isbn: ebook.ebook_isbn, status: newStatus, title: ebook.title });
    };

    // A lista vem sem a sinopse, e a janela grava todos os campos: abre só com o livro completo, senão apagava-a.
    const openMetadata = async (_e: React.MouseEvent, { ebook_isbn: isbn }: Ebook) => {
        try {
            setSelectedEbook((await ebooksApi.get(isbn)).data.data);
            setShowMetadataModal(true);
        } catch {
            showNotification('error', 'Não foi possível abrir os metadados deste livro.');
        }
    };
    const openShareModal = (e: React.MouseEvent, ebook: Ebook) => {
        e.stopPropagation();
        setSharingEbook(ebook);
    };

    const cover = useCoverEditor((isbn) => setCoverVersions(prev => ({ ...prev, [isbn]: Date.now() })));
    const openCoverModal = (e: React.MouseEvent, ebook: Ebook) => { e.stopPropagation(); void cover.open(ebook); };

    const handleDownloadEpub = async (isbn: string) => {
        try {
            const res = await ebooksApi.getEpub(isbn);
            const url = URL.createObjectURL(res.data);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${isbn}.epub`;
            a.click();
            URL.revokeObjectURL(url);
        } catch {
            showNotification('error', 'Sem EPUB disponível para descarregar.');
        }
    };


    const isMine = (e: Ebook) => e.access?.relation === 'owner';
    const hasOthers = ebooks.some(e => !isMine(e));
    const ownedEbooks = ownerFilter === 'all' ? ebooks : ebooks.filter(e => isMine(e) === (ownerFilter === 'mine'));
    const filteredEbooks = searchQuery.trim()
        ? ownedEbooks.filter(e => {
            const q = searchQuery.toLowerCase();
            return e.ebook_isbn.toLowerCase().includes(q) || e.title.toLowerCase().includes(q) || e.author.toLowerCase().includes(q);
          })
        : ownedEbooks;

    const inProgressEbooks = filteredEbooks.filter(e => e.status !== 'completed');
    const completedEbooks = ownedEbooks.filter(e => e.status === 'completed');

    const searchControl = searchOpen ? (
        <div ref={searchRef} className="relative w-64 animate-in fade-in slide-in-from-right-2 duration-200">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input type="text" autoFocus placeholder="ISBN, título ou autor..." aria-label="Pesquisar por ISBN, título ou autor" value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                onKeyDown={e => { if (e.key === 'Escape') { setSearchQuery(''); setSearchOpen(false); } }}
                className="w-full pl-9 pr-8 h-9 rounded-lg border border-border bg-slate-50 focus:bg-white focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none text-sm transition-all normal-case font-normal"
            />
            <button onClick={() => { setSearchQuery(''); setSearchOpen(false); }} aria-label="Limpar pesquisa" className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-600 transition-colors">
                <X size={14} />
            </button>
        </div>
    ) : (
        <button onClick={() => setSearchOpen(true)} className="inline-flex items-center justify-center w-9 h-9 rounded-lg hover:bg-slate-200 text-text-muted transition-all" title="Pesquisar">
            <Search size={16} />
        </button>
    );

    return (
        <div className="flex flex-col min-h-screen bg-bg-color">
            <AppNavbar imports={imports} viewMode={viewMode} onViewModeChange={setViewMode} />

            <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-10 flex flex-col">
                {loading ? (
                    <div className="flex flex-col items-center justify-center py-20 gap-4 text-text-muted">
                        <Loader2 className="animate-spin" size={40} />
                        <p className="font-medium">A carregar os teus ebooks...</p>
                    </div>
                ) : ebooks.length === 0 && trashEbooks.length === 0 ? (
                    <div className="flex-1 bg-surface rounded-2xl shadow-md border border-border overflow-hidden flex">
                        <div className="flex-1 flex flex-col items-center justify-center px-6 gap-6 text-center">
                            <h3 className="text-2xl font-bold text-slate-600">Ainda não tens ebooks</h3>
                        </div>
                    </div>
                ) : (
                    <div className="flex-1 flex flex-col gap-4">
                        <div className="flex items-center gap-2 border-b border-border">
                            <button
                                onClick={() => setActiveTab('in_progress')}
                                className={`flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px transition-colors ${activeTab === 'in_progress' ? 'border-primary text-primary' : 'border-transparent text-text-muted hover:text-text-main'}`}
                            >
                                Em Progresso
                                <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${activeTab === 'in_progress' ? 'bg-primary/10 text-primary' : 'bg-slate-100 text-text-muted'}`}>{inProgressEbooks.length}</span>
                            </button>
                            <button
                                onClick={() => setActiveTab('completed')}
                                className={`flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px transition-colors ${activeTab === 'completed' ? 'border-primary text-primary' : 'border-transparent text-text-muted hover:text-text-main'}`}
                            >
                                Concluído
                                <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${activeTab === 'completed' ? 'bg-primary/10 text-primary' : 'bg-slate-100 text-text-muted'}`}>{completedEbooks.length}</span>
                            </button>
                            <div className="ml-auto mb-1 flex items-center gap-2">
                                {(hasOthers || ownerFilter !== 'all') && (
                                    <select value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value as typeof ownerFilter)} aria-label="Filtrar por dono"
                                        className="select-chevron h-9 rounded-lg border border-border bg-white pl-3 pr-8 text-xs text-text-muted outline-none cursor-pointer">
                                        <option value="all">Todos</option>
                                        <option value="mine">Meus</option>
                                        <option value="others">{currentUser?.role === 'admin' ? 'De outros' : 'Partilhados comigo'}</option>
                                    </select>
                                )}
                                {activeTab === 'completed' && completedEbooks.length > 0 && (
                                    <CompletedToolbar ebooks={completedEbooks} view={completedView} onViewChange={setCompletedView} />
                                )}
                            </div>
                        </div>

                        {activeTab === 'in_progress' && (
                            <div className="flex-1 flex flex-col bg-surface rounded-xl shadow-sm border border-border overflow-visible">
                                {viewMode === 'table' && (
                                    <InProgressTable
                                        searchSlot={searchControl}
                                        ebooks={inProgressEbooks}
                                        onNavigate={(isbn) => navigate(`/work/${isbn}`)}
                                        onOpenMetadata={openMetadata}
                                        onOpenCover={openCoverModal}
                                        onComplete={toggleStatus}
                                        onShare={openShareModal}
                                        onDelete={removeEbook}
                                        isShared={isSharedWithMe}
                                        ownerLabel={ownerLabel}
                                        isDeleting={deleteEbookMutation.isPending || leaveShareMutation.isPending}
                                        coverVersions={coverVersions}
                                        onDownloadEpub={handleDownloadEpub}
                                    />
                                )}
                                {viewMode === 'grid' && (
                                    <EbookGrid
                                        ebooks={inProgressEbooks}
                                        onNavigate={(isbn) => navigate(`/work/${isbn}`)}
                                        onOpenMetadata={openMetadata}
                                        onOpenCover={openCoverModal}
                                        onComplete={toggleStatus}
                                        onShare={openShareModal}
                                        onDelete={removeEbook}
                                        isShared={isSharedWithMe}
                                        ownerLabel={ownerLabel}
                                        isDeleting={deleteEbookMutation.isPending || leaveShareMutation.isPending}
                                        coverVersions={coverVersions}
                                        onDownloadEpub={handleDownloadEpub}
                                        emptyMessage="Não há ebooks em progresso no momento."
                                    />
                                )}
                            </div>
                        )}

                        {activeTab === 'completed' && (
                            <div className="flex-1 flex flex-col bg-surface rounded-xl shadow-sm border border-border overflow-visible">
                                <CompletedPanel
                                    ebooks={completedEbooks}
                                    viewMode={viewMode}
                                    view={completedView}
                                    onViewChange={setCompletedView}
                                    ownerLabel={ownerLabel}
                                    onReopen={toggleStatus}
                                    onImport={imports.importLegacyEbook}
                                    coverVersions={coverVersions}
                                    onDownloadEpub={handleDownloadEpub}
                                />
                            </div>
                        )}
                    </div>
                )}
            </main>

            <button
                className="fixed bottom-7 right-24 z-40 flex items-center gap-2 bg-white hover:bg-slate-50 border border-border text-text-muted hover:text-rose-600 px-3 h-11 rounded-full shadow-lg transition-all"
                onClick={() => setTrashOpen(true)} title="Reciclagem"
            >
                <Trash2 size={16} />
                {trashEbooks.length > 0 && (
                    <span className="bg-rose-500 text-white text-xs font-bold w-5 h-5 rounded-full flex items-center justify-center">{trashEbooks.length}</span>
                )}
            </button>

            <TrashModal
                isOpen={trashOpen}
                onClose={() => setTrashOpen(false)}
                trashEbooks={trashEbooks}
                onRestore={(isbn) => restoreEbookMutation.mutate({ isbn, title: trashEbooks.find(e => e.ebook_isbn === isbn)?.title || '' })}
                onPermanentDelete={(isbn) => permanentDeleteMutation.mutate(isbn)}
                onPermanentDeleteAll={(isbns) => permanentDeleteAllMutation.mutate(isbns)}
                isRestoring={restoreEbookMutation.isPending}
                isDeleting={permanentDeleteMutation.isPending}
                isDeletingAll={permanentDeleteAllMutation.isPending}
            />

            {sharingEbook && (
                <ShareModal ebook={sharingEbook} onClose={() => setSharingEbook(null)} />
            )}

            {cover.element}

            {imports.element}

            {showMetadataModal && selectedEbook && (
                <MetadataModal
                    ebook={selectedEbook}
                    onClose={() => setShowMetadataModal(false)}
                    onSave={(data) => updateMetadataMutation.mutate({ isbn: selectedEbook.ebook_isbn, data })}
                />
            )}

            <ErrorBoundary><Suspense fallback={<BusyOverlay fixed message="A abrir…" />}>
            {indesignAi
                ? <IndesignAssistantPanel importing={imports.importing} onImport={imports.importFile} onClose={() => setIndesignAi(false)} />
                : aiEnabled && <AiLauncher onOpen={() => setIndesignAi(true)} prompts={[]} />}
            </Suspense></ErrorBoundary>
        </div>
    );
}

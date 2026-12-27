import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AxiosError } from 'axios';
import { Plus } from 'lucide-react';
import { ebooksApi, type Ebook } from '../../api/ebooks-api';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';
import { AccountModal } from './AccountModal';
import { CreateEbookModal } from './CreateEbookModal';
import { NotificationsBell } from './NotificationsBell';
import { UserMenu } from './UserMenu';
import { conflictMessage, forgetEbookCache } from './newEbook';
import type { useEpubImport } from './useEpubImport';
import type { ViewMode } from './viewMode';

interface AppNavbarProps {
    imports: ReturnType<typeof useEpubImport>;
    viewMode: ViewMode;
    onViewModeChange: (mode: ViewMode) => void;
}

/** Barra do topo da página inicial, do Painel e da Documentação (que conta com os 65px dela): novo ebook, avisos e menu do utilizador. */
export const AppNavbar: React.FC<AppNavbarProps> = ({ imports, viewMode, onViewModeChange }) => {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const { showNotification } = useNotification();
    const { user: currentUser, logout, setUser } = useAuth();
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [showAccount, setShowAccount] = useState(false);

    const handleLogout = async () => {
        await logout();
        navigate('/login');
    };

    const createEbookMutation = useMutation({
        mutationFn: (data: Omit<Ebook, 'status'>) => ebooksApi.create(data),
        onSuccess: (_, variables) => { forgetEbookCache(queryClient, variables.ebook_isbn); queryClient.invalidateQueries({ queryKey: ['ebooks'] }); queryClient.invalidateQueries({ queryKey: ['activity-log'] }); setIsModalOpen(false); navigate(`/work/${variables.ebook_isbn}`); },
        onError: (e: AxiosError<{ error: string }>) => { showNotification('error', conflictMessage(e) ?? 'Erro ao criar ebook.', 6000); },
    });

    return (
        <>
            <nav className="sticky top-0 z-50 bg-surface border-b border-border shadow-sm">
                <div className="max-w-7xl w-full mx-auto px-6 py-3 flex justify-between items-center gap-6">
                    <button type="button" className="flex items-center gap-2 font-bold text-xl text-slate-700 select-none whitespace-nowrap sm:min-w-[200px]" onClick={() => navigate('/')}>
                        <h1>Epub Manager</h1>
                    </button>
                    <div className="flex items-center gap-2">
                        <button aria-label="Novo Ebook" className="inline-flex items-center justify-center gap-2 bg-slate-700 hover:bg-slate-800 text-white px-3 sm:px-5 h-10 rounded-lg font-semibold text-sm transition-all shadow-sm" onClick={() => setIsModalOpen(true)}>
                            <Plus className="w-4.5 h-4.5" />
                            <span className="hidden sm:inline">Novo Ebook</span>
                        </button>

                        {currentUser && <NotificationsBell onOpenEbook={(isbn) => navigate(`/work/${isbn}`)} />}

                        {currentUser && (
                            <UserMenu
                                user={currentUser}
                                viewMode={viewMode}
                                onViewModeChange={onViewModeChange}
                                onLogout={handleLogout}
                                onOpenAccount={() => setShowAccount(true)}
                                onNavigateDocs={() => navigate('/documentacao')}
                                onNavigatePanel={() => navigate('/painel')}
                                onImportEpub={imports.pickEpub}
                                onImportIndesign={imports.pickIndesign}
                                importPending={imports.busy}
                            />
                        )}
                    </div>
                </div>
            </nav>

            {showAccount && currentUser && (
                <AccountModal
                    user={currentUser}
                    onClose={() => setShowAccount(false)}
                    onSaved={(u) => { setUser(u); queryClient.invalidateQueries(); setShowAccount(false); showNotification('success', 'Conta atualizada.', 3000); }}
                />
            )}

            <CreateEbookModal
                isOpen={isModalOpen}
                onClose={() => setIsModalOpen(false)}
                onSubmit={(data) => createEbookMutation.mutate(data)}
                isSubmitting={createEbookMutation.isPending}
            />
        </>
    );
};

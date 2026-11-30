import React, { useState } from 'react';
import { Bot } from 'lucide-react';

const PROMPTS = [
    { label: 'Auditoria', prompt: 'Faz uma auditoria à formatação.' },
    { label: 'O que falta?', prompt: 'Falta alguma coisa antes de publicar?' },
];

/** Botão do assistente (canto inferior direito): o clique abre a conversa; o botão direito mostra os pedidos frequentes. */
export const AiLauncher: React.FC<{ onOpen: () => void; onPrompt: (prompt: string) => void }> = ({ onOpen, onPrompt }) => {
    const [menu, setMenu] = useState(false);
    return (
        <div className="fixed bottom-6 right-6 z-50 flex flex-col items-end gap-2"
            onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setMenu(false); }}
            onKeyDown={(e) => { if (e.key === 'Escape') setMenu(false); }}>
            {menu && (
                <div role="menu" aria-label="Pedidos frequentes" className="min-w-44 flex flex-col bg-surface rounded-xl border border-border shadow-lg p-1">
                    {PROMPTS.map((p, i) => (
                        // preventDefault no mousedown: no Safari o clique não foca o botão e o onBlur fechava o menu antes do clique
                        <button key={p.label} role="menuitem" autoFocus={i === 0} onMouseDown={(e) => e.preventDefault()} onClick={() => onPrompt(p.prompt)}
                            className="text-left px-3 h-9 rounded-lg text-sm font-semibold text-slate-700 hover:bg-slate-100">{p.label}</button>
                    ))}
                </div>
            )}
            <button
                onClick={onOpen}
                onContextMenu={(e) => { e.preventDefault(); e.currentTarget.focus(); setMenu(true); }}
                title="Assistente de IA (botão direito: pedidos frequentes)" aria-label="Assistente de IA" aria-haspopup="menu"
                className="h-14 w-14 flex items-center justify-center rounded-full bg-slate-700 hover:bg-slate-800 text-white shadow-lg transition-colors"
            >
                <Bot size={26} />
            </button>
        </div>
    );
};

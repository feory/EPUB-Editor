import React, { useState } from 'react';
import { Bot } from 'lucide-react';

const PROMPTS = [
    { label: 'Auditoria', prompt: 'Faz uma auditoria à formatação.' },
    { label: 'O que falta?', prompt: 'Falta alguma coisa antes de publicar?' },
];

/** Botão do assistente (canto inferior direito): o clique abre a conversa; o botão direito mostra os pedidos frequentes (se houver). */
export const AiLauncher: React.FC<{ onOpen: () => void; onPrompt?: (prompt: string) => void; prompts?: typeof PROMPTS; inRail?: boolean }> = ({ onOpen, onPrompt, prompts = PROMPTS, inRail = false }) => {
    const [menu, setMenu] = useState(false);
    return (
        <div className={inRail ? 'relative' : 'fixed bottom-6 right-6 z-50 flex flex-col items-end gap-2'}
            onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setMenu(false); }}
            onKeyDown={(e) => { if (e.key === 'Escape') setMenu(false); }}>
            {menu && (
                <div role="menu" aria-label="Pedidos frequentes" className={`min-w-44 flex flex-col bg-surface rounded-xl border border-border shadow-lg p-1 ${inRail ? 'absolute right-full bottom-0 mr-2 z-[100]' : ''}`}>
                    {prompts.map((p, i) => (
                        // preventDefault no mousedown: no Safari o clique não foca o botão e o onBlur fechava o menu antes do clique
                        <button key={p.label} role="menuitem" autoFocus={i === 0} onMouseDown={(e) => e.preventDefault()} onClick={() => onPrompt?.(p.prompt)}
                            className="text-left px-3 h-9 rounded-lg text-sm font-semibold text-slate-700 hover:bg-slate-100">{p.label}</button>
                    ))}
                </div>
            )}
            <button
                onClick={onOpen}
                onContextMenu={prompts.length ? (e) => { e.preventDefault(); e.currentTarget.focus(); setMenu(true); } : undefined}
                title={prompts.length ? 'Bruno (botão direito: pedidos frequentes)' : 'Bruno'} aria-label="Bruno" aria-haspopup={prompts.length ? 'menu' : undefined} aria-expanded={prompts.length ? menu : undefined}
                className={`flex items-center justify-center bg-slate-700 hover:bg-slate-800 text-white transition-colors ${inRail ? 'h-9 w-9 rounded-lg' : 'h-14 w-14 rounded-full shadow-lg'}`}
            >
                <Bot size={inRail ? 18 : 26} />
            </button>
        </div>
    );
};

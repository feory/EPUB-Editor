import React from 'react';
import { NotificationsBell } from '../../home/NotificationsBell';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { HelpMenu } from './HelpMenu';

interface WorkToolbarProps {
  /** Distância (px) do limite direito do editor à janela quando o <main> reserva o painel à direita; sem isto o editor está centrado. */
  editorRightInset?: number;
  /** Centro (CSS `left`) do painel Estrutura, quando aberto: a seta de saída fica centrada nele. */
  structureCenter?: string;
  title: string;
  onShowShortcuts: () => void;
}

const WorkToolbarComponent: React.FC<WorkToolbarProps> = ({ editorRightInset, structureCenter, title, onShowShortcuts }) => {
  const navigate = useNavigate();
  return (
    <nav className="bg-surface border-b border-border px-6 py-2.5 shadow-sm relative">

        {/* Left: Back — centrado no painel Estrutura; fechado, na margem esquerda do conteúdo (contentor do <main>: 1800px, px-6) */}
        <button
          type="button"
          aria-label="Voltar"
          title="Voltar"
          className="absolute top-1/2 -translate-y-1/2 flex items-center font-bold text-primary cursor-pointer select-none hover:text-primary-hover transition-colors"
          style={structureCenter ? { left: structureCenter, translate: '-50% -50%' } : { left: 'calc(max(0px, (100vw - 1800px) / 2) + 1.5rem)' }}
          onClick={() => navigate('/')}
        >
          <ArrowLeft size={18} />
        </button>

      {/* As ações vivem na barra lateral (StylesRail); aqui só a altura da barra. */}
      <h1 className="sr-only">{title}</h1>
      <div className="h-9" />

      {/* Avisos (partilhas e comentários) — alinhados com o limite direito do editor (o espelho da seta à esquerda). Com o painel
          reservado nunca passa do limite (50vw - 360px). */}
      <div className="absolute top-1/2 -translate-y-1/2 flex items-center gap-1 z-[100]" style={{ right: editorRightInset ? `min(${editorRightInset}px, calc(50vw - 360px))` : 'calc(max(0px, (100vw - 1800px) / 2) + 1.5rem)' }}>
        <HelpMenu onShowShortcuts={onShowShortcuts} />
        <NotificationsBell onOpenEbook={(isbn) => navigate(`/work/${isbn}`)} />
      </div>
    </nav>
  );
};

// Memoized export for performance optimization
export const WorkToolbar = React.memo(WorkToolbarComponent);

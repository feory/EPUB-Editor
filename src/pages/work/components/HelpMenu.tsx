import React from 'react';
import { CircleHelp, Keyboard, BookOpen } from 'lucide-react';
import { placeLabel } from '../../../../shared/app-places.js';
import { RailMenu } from './RailMenus';

const ITEM = 'w-full flex items-center gap-3 px-4 py-2.5 text-sm text-left text-slate-700 hover:bg-slate-200 transition-colors';

/** "?" do cabeçalho: documentação e atalhos. Disponível também em modo leitura. */
export const HelpMenu: React.FC<{ onShowShortcuts: () => void }> = ({ onShowShortcuts }) => (
  <RailMenu label="Ajuda" icon={<CircleHelp size={18} />}>
    {(close) => (<>
      <a href="/documentacao" target="_blank" rel="noopener" onClick={close} className={ITEM}>
        <BookOpen size={16} className="text-slate-400 shrink-0" />
        <span>Documentação</span>
      </a>
      <button type="button" onClick={() => { onShowShortcuts(); close(); }} className={ITEM}>
        <Keyboard size={16} className="text-slate-400 shrink-0" />
        <span>{placeLabel('shortcuts')}</span>
      </button>
    </>)}
  </RailMenu>
);

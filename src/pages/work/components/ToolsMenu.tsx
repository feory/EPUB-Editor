import React from 'react';
import { placeLabel } from '../../../../shared/app-places.js';
import {
  FileUp, History, Hash, Palette, GitCompare, ListX, Wand2, Link, Type, ListTree, RefreshCw, BookMarked, ImageDown, FileText, BookOpen, SlidersHorizontal, MessageSquare
} from 'lucide-react';
import { RailMenu } from './RailMenus';

export interface ToolsMenuProps {
  isLoading: boolean;
  onOpenComments: () => void;
  unresolvedComments: number;
  onFetchHistory: () => void;
  onFileSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onOpenCompare: () => void;
  onShowStats: () => void;
  onShowStyleEditor: () => void;
  onShowFonts: () => void;
  onCleanIndex: () => void;
  onConversions: () => void;
  onCompressImages: () => void;
  onEditToc: () => void;
  onUpdatePageList: () => void;
  onLinkIndiceEntries: () => void;
  onFormatIndex: () => void;
  readOnly?: boolean;
}

const ITEM = 'w-full flex items-center gap-3 px-4 py-2.5 text-sm text-left text-slate-700 hover:bg-slate-200 transition-colors disabled:opacity-50';

const Item: React.FC<{ icon: React.ElementType; label: string; onClick: () => void; disabled?: boolean; count?: number }> = ({ icon: Icon, label, onClick, disabled, count }) => (
  <button type="button" onClick={onClick} disabled={disabled} className={ITEM}>
    <Icon size={16} className="text-slate-400 shrink-0" />
    <span>{label}</span>
    {!!count && <span className="ml-auto px-1 rounded text-[11px] leading-4 font-black bg-amber-100 text-amber-700">{count}</span>}
  </button>
);

// Menus da barra lateral, por assunto: Ficheiro, Índices e Ajustes.
export const ToolsMenu: React.FC<ToolsMenuProps> = ({
  onFileSelect, isLoading, onOpenCompare, onFetchHistory, onEditToc, readOnly, onUpdatePageList, onConversions, onCompressImages, onLinkIndiceEntries, onShowStats, onCleanIndex, onFormatIndex, onShowFonts, onShowStyleEditor, onOpenComments, unresolvedComments
}) => {
  const title = readOnly ? 'Modo leitura — outro utilizador está a editar' : undefined;
  const run = (close: () => void, action: () => void) => () => { action(); close(); };

  return (
    <>
      <RailMenu label="Ficheiro" icon={<FileText size={18} />} disabled={readOnly} title={title}>
        {(close) => (<>
          <label className={`${ITEM} cursor-pointer`}>
            <FileUp size={16} className="text-slate-400 shrink-0" />
            <span>Importação</span>
            <input type="file" accept=".pdf,.docx,.idml,.zip,.epub,.html,.htm" onChange={onFileSelect} disabled={isLoading} hidden />
          </label>
          <Item icon={GitCompare} label={placeLabel('compare')} onClick={run(close, onOpenCompare)} />
          <Item icon={History} label={placeLabel('history')} onClick={run(close, onFetchHistory)} />
          <Item icon={RefreshCw} label={placeLabel('pagelist')} onClick={run(close, onUpdatePageList)} />
          <Item icon={Hash} label={placeLabel('stats')} onClick={run(close, onShowStats)} />
        </>)}
      </RailMenu>
      <RailMenu label="Índices" icon={<BookOpen size={18} />} disabled={readOnly} title={title}>
        {(close) => (<>
          <Item icon={ListTree} label={placeLabel('toc')} onClick={run(close, onEditToc)} disabled={readOnly} />
          <Item icon={BookMarked} label={placeLabel('indice')} onClick={run(close, onLinkIndiceEntries)} />
          <Item icon={Link} label="Ligar Índice Remissivo" onClick={run(close, onFormatIndex)} disabled={readOnly} />
          <Item icon={ListX} label="Limpar Índice Remissivo" onClick={run(close, onCleanIndex)} />
        </>)}
      </RailMenu>
      {/* O ponto no botão: há comentários por resolver, sem ter de abrir o menu. */}
      <RailMenu label="Ajustes" disabled={readOnly} title={title} icon={<span className="relative">
        <SlidersHorizontal size={18} />
        {unresolvedComments > 0 && <span className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-amber-500" />}
      </span>}>
        {(close) => (<>
          <Item icon={MessageSquare} label={placeLabel('comments')} count={unresolvedComments} onClick={run(close, onOpenComments)} />
          <Item icon={Wand2} label={placeLabel('conversions')} onClick={run(close, onConversions)} />
          <Item icon={ImageDown} label={placeLabel('compress')} onClick={run(close, onCompressImages)} disabled={readOnly} />
          <Item icon={Type} label={placeLabel('fonts')} onClick={run(close, onShowFonts)} />
          <Item icon={Palette} label={placeLabel('css')} onClick={run(close, onShowStyleEditor)} />
        </>)}
      </RailMenu>
    </>
  );
};

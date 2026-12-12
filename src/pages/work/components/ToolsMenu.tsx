import React from 'react';
import { placeLabel } from '../../../../shared/app-places.js';
import {
  FileUp, History, Hash, Palette, GitCompare, ListX, Wand2, Link, Type, ListTree, RefreshCw, BookMarked, ImageDown, FileText, BookOpen, SlidersHorizontal
} from 'lucide-react';
import { RailMenu } from './RailMenus';

export interface ToolsMenuProps {
  isLoading: boolean;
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

const Item: React.FC<{ icon: React.ElementType; label: string; onClick: () => void; disabled?: boolean }> = ({ icon: Icon, label, onClick, disabled }) => (
  <button type="button" onClick={onClick} disabled={disabled} className={ITEM}>
    <Icon size={16} className="text-slate-400 shrink-0" />
    <span>{label}</span>
  </button>
);

// Menus da barra lateral, por assunto: Ficheiro, Índices e Ajustes.
export const ToolsMenu: React.FC<ToolsMenuProps> = ({
  onFileSelect, isLoading, onOpenCompare, onFetchHistory, onEditToc, readOnly, onUpdatePageList, onConversions, onCompressImages, onLinkIndiceEntries, onShowStats, onCleanIndex, onFormatIndex, onShowFonts, onShowStyleEditor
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
      <RailMenu label="Ajustes" icon={<SlidersHorizontal size={18} />} disabled={readOnly} title={title}>
        {(close) => (<>
          <Item icon={Wand2} label={placeLabel('conversions')} onClick={run(close, onConversions)} />
          <Item icon={ImageDown} label={placeLabel('compress')} onClick={run(close, onCompressImages)} disabled={readOnly} />
          <Item icon={Type} label={placeLabel('fonts')} onClick={run(close, onShowFonts)} />
          <Item icon={Palette} label={placeLabel('css')} onClick={run(close, onShowStyleEditor)} />
        </>)}
      </RailMenu>
    </>
  );
};

import React, { useRef, useState } from 'react';
import { placeLabel } from '../../../../shared/app-places.js';
import {
  FileUp, History, Keyboard, Hash, ChevronRight, Palette, GitCompare, ListX, Wand2, Link, Wrench, Type, ListTree, RefreshCw, BookMarked, ImageDown
} from 'lucide-react';
import { useMenuDismiss } from '../hooks/useMenuDismiss';

export interface ToolsMenuProps {
  isLoading: boolean;
  onFetchHistory: () => void;
  onFileSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onOpenCompare: () => void;
  onShowShortcuts: () => void;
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

const EDGE = 8;

/**
 * `ref` de um menu absoluto que não pode ficar cortado: desloca-o na vertical para caber na janela (e limita a altura, com scroll,
 * se nem assim cabe). Mede pelo layout (offsetTop), não pelo retângulo: o menu entra com uma animação de deslize.
 */
const fitInViewport = (el: HTMLElement | null) => {
  const parent = el?.offsetParent;
  if (!el || !parent) return;
  el.style.translate = '';
  el.style.maxHeight = el.style.overflowY = ''; // com scroll próprio os submenus (fora da caixa) ficavam cortados: só se não couber mesmo
  if (el.offsetHeight > window.innerHeight - 2 * EDGE) { el.style.maxHeight = `${window.innerHeight - 2 * EDGE}px`; el.style.overflowY = 'auto'; }
  const top = parent.getBoundingClientRect().top + el.offsetTop;
  const dy = Math.max(EDGE - top, Math.min(0, window.innerHeight - EDGE - (top + el.offsetHeight)));
  if (dy) el.style.translate = `0 ${dy}px`;
};

// Menu da barra lateral: abre para a esquerda.
export const ToolsMenu: React.FC<ToolsMenuProps> = ({
  onFileSelect, isLoading, onOpenCompare, onFetchHistory, onEditToc, readOnly, onUpdatePageList, onConversions, onCompressImages, onLinkIndiceEntries, onShowStats, onCleanIndex, onFormatIndex, onShowFonts, onShowStyleEditor, onShowShortcuts
}) => {
  const [open, setOpen] = useState(false);
  // Submenus aninhados (Auxílio/Estilos) — clicáveis, não só hover, para teclado/leitor de ecrã (ver DESIGN.md).
  const [subMenu, setSubMenu] = useState<'aux' | 'estilos' | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  // Escape fecha o mais interno primeiro (submenu), só depois o menu.
  useMenuDismiss(ref, open, () => setOpen(false), () => { if (subMenu) setSubMenu(null); else setOpen(false); });
  const title = readOnly ? 'Modo leitura — outro utilizador está a editar' : undefined;
  const toggle = () => { setOpen(!open); setSubMenu(null); };

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={toggle} disabled={readOnly} title={title ?? 'Ferramentas'} aria-label="Ferramentas" aria-haspopup="true" aria-expanded={open}
        className={`h-9 w-9 flex items-center justify-center rounded-lg transition-colors disabled:opacity-40 disabled:pointer-events-none ${open ? 'bg-slate-700 text-white' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'}`}>
        <Wrench size={18} />
      </button>

            {open && (
              <div ref={fitInViewport} className="absolute right-full top-0 mr-2 w-56 bg-white border border-border rounded-xl shadow-xl py-2 animate-in fade-in slide-in-from-top-2 duration-200 z-[100]">
                <label className="flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-200 cursor-pointer transition-colors">
                  <FileUp size={16} className="text-slate-400" />
                  <span>Importação</span>
                  <input type="file" accept=".pdf,.docx,.idml,.zip,.epub,.html,.htm" onChange={onFileSelect} disabled={isLoading} hidden />
                </label>
                <button
                  onClick={() => { onOpenCompare(); setOpen(false); }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-200 transition-colors"
                >
                  <GitCompare size={16} className="text-slate-400" />
                  <span>{placeLabel('compare')}</span>
                </button>
                <button
                  onClick={() => { onFetchHistory(); setOpen(false); }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-200 transition-colors"
                >
                  <History size={16} className="text-slate-400" />
                  <span>{placeLabel('history')}</span>
                </button>
                <button
                  onClick={() => { onEditToc(); setOpen(false); }}
                  disabled={readOnly}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-200 transition-colors disabled:opacity-50"
                >
                  <ListTree size={16} className="text-slate-400" />
                  <span>{placeLabel('toc')}</span>
                </button>
                <div className="h-px bg-slate-100 my-1"></div>
                <div className="relative">
                  <button
                    onClick={() => setSubMenu(subMenu === 'aux' ? null : 'aux')}
                    aria-haspopup="true"
                    aria-expanded={subMenu === 'aux'}
                    className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-200 transition-colors"
                  >
                    <Wrench size={16} className="text-slate-400" />
                    <span className="flex-1 text-left">Auxílio</span>
                    <ChevronRight size={14} className={`text-slate-400 transition-transform duration-200 ${subMenu === 'aux' ? '-rotate-90' : ''}`} />
                  </button>
                  {subMenu === 'aux' && (
                  <div ref={fitInViewport} className="absolute right-full bottom-0 mr-1 w-56 bg-white border border-border rounded-xl shadow-xl py-2 z-[110]">
                    <button
                      onClick={() => { onUpdatePageList(); setOpen(false); }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-200 transition-colors"
                    >
                      <RefreshCw size={16} className="text-slate-400" />
                      <span>{placeLabel('pagelist')}</span>
                    </button>
                    <button
                      onClick={() => { onConversions(); setOpen(false); }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-200 transition-colors"
                    >
                      <Wand2 size={16} className="text-slate-400" />
                      <span>{placeLabel('conversions')}</span>
                    </button>
                    <button
                      onClick={() => { onCompressImages(); setOpen(false); }}
                      disabled={readOnly}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-200 transition-colors disabled:opacity-50"
                    >
                      <ImageDown size={16} className="text-slate-400" />
                      <span>{placeLabel('compress')}</span>
                    </button>
                    <button
                      onClick={() => { onLinkIndiceEntries(); setOpen(false); }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-200 transition-colors"
                    >
                      <BookMarked size={16} className="text-slate-400" />
                      <span>{placeLabel('indice')}</span>
                    </button>
                    <button
                      onClick={() => { onShowStats(); setOpen(false); }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-200 transition-colors"
                    >
                      <Hash size={16} className="text-slate-400" />
                      <span>{placeLabel('stats')}</span>
                    </button>
                    <button
                      onClick={() => { onCleanIndex(); setOpen(false); }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-200 transition-colors"
                    >
                      <ListX size={16} className="text-slate-400 shrink-0" />
                      <span className="flex-1 text-left">Limpeza de Índice Remissivo</span>
                    </button>
                    <button
                      onClick={() => { onFormatIndex(); setOpen(false); }}
                      disabled={readOnly}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-200 transition-colors disabled:opacity-50"
                    >
                      <Link size={16} className="text-slate-400 shrink-0" />
                      <span className="flex-1 text-left">Ligação e Recuos do Índice Remissivo</span>
                    </button>
                  </div>
                  )}
                </div>
                <div className="h-px bg-slate-100 my-1"></div>
                <div className="relative">
                  <button
                    onClick={() => setSubMenu(subMenu === 'estilos' ? null : 'estilos')}
                    aria-haspopup="true"
                    aria-expanded={subMenu === 'estilos'}
                    className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-200 transition-colors"
                  >
                    <Palette size={16} className="text-slate-400" />
                    <span className="flex-1 text-left">Estilos</span>
                    <ChevronRight size={14} className={`text-slate-400 transition-transform duration-200 ${subMenu === 'estilos' ? '-rotate-90' : ''}`} />
                  </button>
                  {subMenu === 'estilos' && (
                  <div ref={fitInViewport} className="absolute right-full bottom-0 mr-1 w-56 bg-white border border-border rounded-xl shadow-xl py-2 z-[110]">
                    <button
                      onClick={() => { onShowFonts(); setOpen(false); }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-200 transition-colors"
                    >
                      <Type size={16} className="text-slate-400" />
                      <span>{placeLabel('fonts')}</span>
                    </button>
                    <button
                      onClick={() => { onShowStyleEditor(); setOpen(false); }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-200 transition-colors"
                    >
                      <Palette size={16} className="text-slate-400" />
                      <span>{placeLabel('css')}</span>
                    </button>
                  </div>
                  )}
                </div>
                <div className="h-px bg-slate-100 my-1"></div>
                <button
                  onClick={() => { onShowShortcuts(); setOpen(false); }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-200 transition-colors"
                >
                  <Keyboard size={16} className="text-slate-400" />
                  <span>{placeLabel('shortcuts')}</span>
                </button>
              </div>
            )}
    </div>
  );
};

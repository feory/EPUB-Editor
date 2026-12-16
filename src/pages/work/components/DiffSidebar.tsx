import React, { useState } from 'react';
import { X, GitCompare, Plus, Minus, Equal, ChevronDown, ChevronUp, Loader2, ArrowUpRight, Pencil, Paintbrush } from 'lucide-react';
import { Virtuoso } from 'react-virtuoso';
import type { DiffItem } from '../../../workers/diff.worker';
import { CharDiff } from './DiffCharView';
import { PanelResizeHandle } from './PanelResizeHandle';

interface DiffSidebarProps {
  items: DiffItem[];
  fileName: string;
  isLoading: boolean;
  isUpdating: boolean;
  onClose: () => void;
  onGoToItem: (editorIndex: number) => void;
  labelInsert?: string; // rótulo do lado "adicionado" (default: Editor)
  labelDelete?: string; // rótulo do lado "removido" (default: Ficheiro)
  formatOnly?: boolean; // sem diferenças visíveis, mas o HTML difere (imagens, atributos…)
  width: number;
  onResize: (width: number) => void;
}

type DiffGroup = { type: DiffItem['type']; items: DiffItem[] };

function groupItems(items: DiffItem[]): DiffGroup[] {
  const groups: DiffGroup[] = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    // 'modify' items are never merged into a group — each gets its own section
    if (last && last.type === item.type && item.type !== 'modify') {
      last.items.push(item);
    } else {
      groups.push({ type: item.type, items: [item] });
    }
  }
  return groups;
}


export const DiffSidebar: React.FC<DiffSidebarProps> = ({ items, fileName, isLoading, isUpdating, onClose, onGoToItem, labelInsert = 'Editor', labelDelete = 'Ficheiro', formatOnly, width, onResize }) => {
  const [showEqual, setShowEqual] = useState(false);

  const { insertCount, deleteCount, modifyCount, formatCount, equalCount } = items.reduce(
    (acc, i) => { acc[`${i.type}Count`]++; return acc; },
    { insertCount: 0, deleteCount: 0, modifyCount: 0, formatCount: 0, equalCount: 0 }
  );

  const visibleItems = showEqual ? items : items.filter(i => i.type !== 'equal');
  const groups = groupItems(visibleItems);

  const renderGroup = (group: DiffGroup, gi: number) => {
    if (group.type === 'equal') {
      return (
        <div className="border-b border-slate-100">
          <div className="mx-3 my-1">
            {group.items.map((item, ii) => (
              <p key={`eq-${gi}-${ii}`} className="px-3 py-1.5 text-[11px] text-slate-500 line-clamp-1">
                {item.editorText}
              </p>
            ))}
          </div>
        </div>
      );
    }
    if (group.type === 'insert') {
      return (
        <div className="border-b border-slate-100">
          <div className="px-3 pt-2.5 pb-1 flex items-center gap-1.5">
            <Plus size={11} strokeWidth={3} className="text-emerald-600 shrink-0" />
            <span className="text-[11px] font-black text-emerald-600 uppercase tracking-widest">
              {labelInsert} {group.items.length > 1 ? `· ${group.items.length}` : ''}
            </span>
          </div>
          <div className="mx-3 mb-2">
            {group.items.map((item, ii) => (
              <button
                key={`ins-${gi}-${ii}-${(item.editorText ?? '').slice(0, 30)}`}
                onClick={() => item.editorIndex !== undefined && onGoToItem(item.editorIndex)}
                className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-emerald-50 transition-colors group focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
              >
                <p className="text-[12px] text-slate-700 line-clamp-2 group-hover:text-slate-900">
                  {item.editorText}
                </p>
                <span className="text-[11px] text-emerald-500 flex items-center gap-0.5 mt-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                  <ArrowUpRight size={10} /> ir para parágrafo
                </span>
              </button>
            ))}
          </div>
        </div>
      );
    }
    if (group.type === 'delete') {
      return (
        <div className="border-b border-slate-100">
          <div className="px-3 pt-2.5 pb-1 flex items-center gap-1.5">
            <Minus size={11} strokeWidth={3} className="text-rose-500 shrink-0" />
            <span className="text-[11px] font-black text-rose-500 uppercase tracking-widest">
              {labelDelete} {group.items.length > 1 ? `· ${group.items.length}` : ''}
            </span>
          </div>
          <div className="mx-3 mb-2 flex flex-col gap-1">
            {group.items.map((item, ii) => (
              <div key={`del-${gi}-${ii}-${(item.refText ?? '').slice(0, 30)}`} className="px-3 py-1.5 rounded-lg bg-rose-50/60">
                <p className="text-[12px] text-slate-500 line-clamp-2">{item.refText}</p>
              </div>
            ))}
          </div>
        </div>
      );
    }
    if (group.type === 'format') {
      return (
        <div className="border-b border-slate-100">
          <div className="px-3 pt-2.5 pb-1 flex items-center gap-1.5">
            <Paintbrush size={11} className="text-sky-500 shrink-0" />
            <span className="text-[11px] font-black text-sky-600 uppercase tracking-widest">
              Formatação {group.items.length > 1 ? `· ${group.items.length}` : ''}
            </span>
          </div>
          <div className="mx-3 mb-2">
            {group.items.map((item, ii) => (
              <button
                key={`fmt-${gi}-${ii}-${item.editorIndex}`}
                onClick={() => item.editorIndex !== undefined && onGoToItem(item.editorIndex)}
                className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-sky-50 transition-colors group focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
              >
                <p className="text-[12px] text-slate-700 line-clamp-2 group-hover:text-slate-900">{item.editorText}</p>
                <p className="text-[11px] font-mono text-slate-500 mt-0.5 break-all">
                  <span className="text-rose-400">{item.refFormat}</span> → <span className="text-emerald-600">{item.editorFormat}</span>
                </p>
                <span className="text-[11px] text-sky-500 flex items-center gap-0.5 mt-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                  <ArrowUpRight size={10} /> ir para parágrafo
                </span>
              </button>
            ))}
          </div>
        </div>
      );
    }
    if (group.type === 'modify') {
      const item = group.items[0];
      return (
        <div className="border-b border-slate-100">
          <div className="px-3 pt-2.5 pb-1 flex items-center gap-1.5">
            <Pencil size={11} className="text-amber-500 shrink-0" />
            <span className="text-[11px] font-black text-amber-600 uppercase tracking-widest">Modificado</span>
          </div>
          <button
            onClick={() => item.editorIndex !== undefined && onGoToItem(item.editorIndex)}
            className="w-full text-left rounded-lg mx-3 mb-2 px-3 py-1.5 hover:bg-amber-50 transition-colors group focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
            style={{ width: 'calc(100% - 1.5rem)' }}
          >
            {item.charDiff && item.charDiff.length > 0
              ? <CharDiff parts={item.charDiff} />
              : <p className="text-[12px] text-slate-700">{item.editorText}</p>
            }
            <span className="text-[11px] text-amber-500 flex items-center gap-0.5 mt-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
              <ArrowUpRight size={10} /> ir para parágrafo
            </span>
          </button>
        </div>
      );
    }
    return null;
  };

  return (
    <aside style={{ width }} className="fixed right-4 top-[calc(var(--wp-header-h,57px)_+_32px)] bottom-8 bg-white shadow-[-10px_0_30px_rgba(0,0,0,0.05)] border border-border rounded-2xl overflow-hidden flex flex-col z-40 animate-in slide-in-from-right duration-300">
      <PanelResizeHandle width={width} onResize={onResize} />

      {/* Header */}
      <div className="border-b border-border bg-white">
        <div className="px-5 h-[47px] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <GitCompare size={16} className="text-primary shrink-0" />
            <div className="min-w-0">
              <h3 className="font-black text-slate-900 text-sm leading-tight">Comparação</h3>
              <p className="text-[11px] font-semibold text-slate-500 truncate max-w-[280px] flex items-center gap-1" title={fileName}>
                {fileName}
                {isUpdating && <Loader2 size={9} className="animate-spin shrink-0" />}
              </p>
            </div>
          </div>
          <button aria-label="Fechar" title="Fechar" onClick={onClose} className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-500 hover:text-slate-700 transition-all shrink-0">
            <X size={18} />
          </button>
        </div>

        {!isLoading && items.length > 0 && (
          <div className="px-5 py-2 border-t border-border flex items-center gap-1.5">
            {modifyCount > 0 && (
              <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-700 px-2 py-0.5 rounded text-[11px] font-bold">
                <Pencil size={10} />
                {modifyCount}
              </span>
            )}
            {formatCount > 0 && (
              <span className="inline-flex items-center gap-1 bg-sky-100 text-sky-700 px-2 py-0.5 rounded text-[11px] font-bold" title="Só a formatação mudou">
                <Paintbrush size={10} />
                {formatCount}
              </span>
            )}
            <span className="inline-flex items-center gap-1 bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded text-[11px] font-bold">
              <Plus size={10} strokeWidth={3} />
              {insertCount}
            </span>
            <span className="inline-flex items-center gap-1 bg-rose-100 text-rose-600 px-2 py-0.5 rounded text-[11px] font-bold">
              <Minus size={10} strokeWidth={3} />
              {deleteCount}
            </span>
            <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-500 px-2 py-0.5 rounded text-[11px] font-bold">
              <Equal size={10} />
              {equalCount}
            </span>
            <button
              onClick={() => setShowEqual(v => !v)}
              className="ml-auto flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-700 transition-colors"
            >
              {showEqual ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              {showEqual ? 'Ocultar iguais' : 'Ver iguais'}
            </button>
          </div>
        )}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-hidden bg-slate-50/40">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center h-full gap-3 text-slate-500">
            <Loader2 size={24} className="animate-spin" />
            <p className="text-sm font-semibold">A comparar documentos...</p>
          </div>
        ) : groups.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-2 text-slate-500 px-8 text-center">
            <GitCompare size={28} />
            <p className="text-sm font-semibold text-slate-600">{formatOnly ? 'Sem diferenças visíveis' : 'Sem diferenças'}</p>
            <p className="text-xs">{formatOnly
              ? 'O texto e a formatação dos parágrafos são iguais; o HTML difere noutro detalhe (imagens, atributos…).'
              : 'O conteúdo do editor é idêntico ao ficheiro de referência.'}</p>
          </div>
        ) : (
          <Virtuoso
            style={{ height: '100%' }}
            data={groups}
            itemContent={(gi, group) => renderGroup(group, gi)}
          />
        )}
      </div>
    </aside>
  );
};

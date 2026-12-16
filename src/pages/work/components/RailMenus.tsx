import React, { useRef, useState } from 'react';
import { placeLabel } from '../../../../shared/app-places.js';
import { Download, Loader2, AlertTriangle, Hash, Shield, Accessibility, Link2 } from 'lucide-react';
import { useMenuDismiss } from '../hooks/useMenuDismiss';
import { fitInViewport } from '../hooks/fitInViewport';

/** Ícone da barra lateral que abre um menu para a esquerda. */
export const RailMenu: React.FC<{ label: string; icon: React.ReactNode; disabled?: boolean; title?: string; children: (close: () => void) => React.ReactNode }> = ({ label, icon, disabled, title, children }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);
  useMenuDismiss(ref, open, close);

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen(!open)} disabled={disabled} title={title} data-tip={title ? undefined : label} aria-label={label} aria-expanded={open}
        className={`h-9 w-9 flex items-center justify-center rounded-lg transition-colors disabled:opacity-40 disabled:pointer-events-none ${open ? 'bg-slate-700 text-white' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'}`}>
        {icon}
      </button>
      {open && (
        <div ref={fitInViewport} role="group" aria-label={label} className="absolute right-full top-0 mr-2 w-max min-w-56 whitespace-nowrap bg-white border border-border rounded-xl shadow-xl py-2 animate-in fade-in slide-in-from-top-2 duration-200 z-[100]">
          {children(close)}
        </div>
      )}
    </div>
  );
};

export const ValidationMenu: React.FC<{
  onValidate: () => void;
  onValidateEpub: () => void;
  onValidateAccessibility: () => void;
  onValidateLinks: () => void;
  onToggleGrammar: () => void;
  grammarAvailable: boolean;
  readOnly?: boolean;
}> = ({ onValidate, onValidateEpub, onValidateAccessibility, onValidateLinks, onToggleGrammar, grammarAvailable, readOnly }) => (
  <RailMenu label="Validações" icon={<Shield size={18} />} disabled={readOnly} title={readOnly ? 'Modo leitura — outro utilizador está a editar' : undefined}>
    {(close) => (
      <>
                {grammarAvailable && (
                  <>
                    <button
                      onClick={() => { onToggleGrammar(); close(); }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-200 transition-colors"
                    >
                      <AlertTriangle size={16} className="text-slate-400" />
                      <span>{placeLabel('grammar')}</span>
                    </button>
                    <div className="h-px bg-slate-100 my-1"></div>
                  </>
                )}
                <button
                  onClick={() => { onValidate(); close(); }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-200 transition-colors"
                >
                  <Hash size={16} className="text-slate-400" />
                  <span>{placeLabel('notes')}</span>
                </button>
                <button
                  onClick={() => { onValidateLinks(); close(); }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-200 transition-colors"
                >
                  <Link2 size={16} className="text-slate-400" />
                  <span>{placeLabel('links')}</span>
                </button>
                <button
                  onClick={() => { onValidateEpub(); close(); }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-200 transition-colors"
                >
                  <Shield size={16} className="text-slate-400" />
                  <span>{placeLabel('epub')}</span>
                </button>
                <button
                  onClick={() => { onValidateAccessibility(); close(); }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-200 transition-colors"
                >
                  <Accessibility size={16} className="text-slate-400" />
                  <span>{placeLabel('ace')}</span>
                </button>
      </>
    )}
  </RailMenu>
);

export const ExportButton: React.FC<{ onExport: () => void; isLoading: boolean; htmlContent: string }> = ({ onExport, isLoading, htmlContent }) => (
  <button type="button" onClick={() => onExport()} disabled={isLoading || !htmlContent} data-tip={placeLabel('export')} aria-label={placeLabel('export')}
    className="h-9 w-9 flex items-center justify-center rounded-lg transition-colors disabled:opacity-40 disabled:pointer-events-none text-slate-500 hover:bg-slate-100 hover:text-slate-800">
    {isLoading ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />}
  </button>
);

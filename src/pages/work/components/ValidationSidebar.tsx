import React from 'react';
import { X, CheckCircle2, AlertCircle } from 'lucide-react';
import type { ValidationResult } from '../../../api/ebooks-api';
import type { ValidationReport } from '../../../services/validation/footnote-validator';
import type { LinkReport } from '../../../services/validation/link-validator';
import { ValidationContent, type IssueTarget } from './ValidationContent';
import { PanelResizeHandle } from './PanelResizeHandle';

interface ValidationSidebarProps {
  results: ValidationResult | null;
  footnoteResults: ValidationReport | null;
  linkResults?: LinkReport | null;
  onClose: () => void;
  onGoToIssue?: (context: string, target?: IssueTarget) => void;
  onFixLinks?: () => void;
  width: number;
  onResize: (width: number) => void;
}

const ValidationSidebarComponent: React.FC<ValidationSidebarProps> = ({
  results,
  footnoteResults,
  linkResults,
  onClose,
  onGoToIssue,
  onFixLinks,
  width,
  onResize
}) => {
  const hasIssues = (results && (!results.valid || (results.warnings && results.warnings.length > 0))) || (footnoteResults && footnoteResults.issues.length > 0) || (linkResults && linkResults.issues.length > 0);
  const totalIssues = (results?.errors.length || 0) + (results?.warnings.length || 0) + (footnoteResults?.issues.length || 0) + (linkResults?.issues.length || 0);

  return (
    <aside style={{ width }} className="fixed right-4 top-[calc(var(--wp-header-h,57px)_+_32px)] bottom-8 bg-white shadow-[-10px_0_30px_rgba(0,0,0,0.05)] border border-border rounded-2xl overflow-hidden flex flex-col z-40 animate-in slide-in-from-right duration-300">
      <PanelResizeHandle width={width} onResize={onResize} />
      {/* Header */}
      <div className="px-5 h-[47px] shrink-0 border-b border-border flex items-center justify-between bg-white">
        <div className="flex items-center gap-3">
          <div className={`w-10 h-10 rounded-full flex items-center justify-center ${
            hasIssues ? 'bg-rose-50 text-rose-500' : 'bg-emerald-50 text-emerald-500'
          }`}>
            {hasIssues ? <AlertCircle size={20} /> : <CheckCircle2 size={20} />}
          </div>
          <div>
            <h3 className="font-black text-slate-900 leading-tight">Validação</h3>
            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">
              {totalIssues === 0 ? 'Tudo em ordem' : `${totalIssues} ${totalIssues === 1 ? 'Problema' : 'Problemas'}`}
            </p>
          </div>
        </div>
        <button aria-label="Fechar" title="Fechar"
          onClick={onClose}
          className="p-2 hover:bg-slate-100 rounded-lg text-slate-500 hover:text-slate-700 transition-all"
        >
          <X size={20} />
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-5 bg-slate-50/50">
        <ValidationContent
          results={results}
          footnoteResults={footnoteResults}
          linkResults={linkResults}
          onGoToIssue={onGoToIssue}
          onFixLinks={onFixLinks}
          variant="sidebar"
        />
      </div>
    </aside>
  );
};

// Memoized export for performance optimization
export const ValidationSidebar = React.memo(ValidationSidebarComponent);

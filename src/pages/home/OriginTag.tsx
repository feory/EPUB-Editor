import React from 'react';
import type { Ebook } from '../../api/ebooks-api';
import { legacyOrigin } from './ebookRow';

/** Etiqueta dos livros vindos da plataforma antiga (nada nos outros). */
export const OriginTag: React.FC<{ ebook: Ebook; className?: string }> = ({ ebook, className = '' }) => ebook.legacy_loaded_at
    ? <span title={legacyOrigin(ebook)} className={`inline-block px-2 py-0.5 rounded-full bg-slate-100 text-[11px] font-medium text-text-muted not-italic whitespace-nowrap ${className}`}>Epub 2</span>
    : null;

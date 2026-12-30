import React from 'react';
import type { Ebook } from '../../api/ebooks-api';
import { legacyOrigin } from './ebookRow';

/** Etiqueta dos livros vindos da plataforma antiga (nada nos outros). */
export const OriginTag: React.FC<{ ebook: Ebook; className?: string }> = ({ ebook, className = '' }) => ebook.legacy_loaded_at
    ? <span title={legacyOrigin(ebook)} className={`inline-block px-2 py-0.5 rounded-full bg-slate-100 text-[11px] font-medium text-text-muted not-italic whitespace-nowrap ${className}`}>Epub 2</span>
    : null;

/** O mesmo, em fita de marcador horizontal, presa ao lado esquerdo da capa (grelha). A sombra é um filtro: o clip-path cortava uma normal. */
export const OriginRibbon: React.FC<{ ebook: Ebook }> = ({ ebook }) => ebook.legacy_loaded_at
    ? (
        <span title={legacyOrigin(ebook)} className="absolute top-3 left-0 [filter:drop-shadow(0_1px_2px_rgb(0_0_0/0.4))]">
            <span className="block pl-2.5 pr-4 py-1.5 bg-slate-700 text-white text-[11px] font-bold tracking-wide leading-none whitespace-nowrap [clip-path:polygon(0_0,100%_0,calc(100%_-_7px)_50%,100%_100%,0_100%)]">EPUB 2</span>
        </span>
    ) : null;

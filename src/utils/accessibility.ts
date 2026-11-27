// O que um EPUB tem de ter para poder declarar conformidade WCAG — a mesma regra na Importação InDesign e no export.
// Apanha falhas, não prova a conformidade. A capa não conta.
import { isPlaceholderAlt } from './image-alt';

/** Alt por escrever numa imagem não decorativa: vazio, genérico, ou o "Imagem {id}" que o export põe no lugar. */
export const missingAlt = (alt: string | null | undefined, id = ''): boolean =>
    isPlaceholderAlt(alt) || alt!.trim() === `Imagem ${id}`;

export type AccessibilityCheck = { images: number; noAlt: number; toc: boolean; language: boolean };

export const accessibilityGaps = (c: AccessibilityCheck): string[] => [
    ...(c.noAlt ? [`${c.noAlt} imagem(ns) sem texto alternativo`] : []),
    ...(c.toc ? [] : ['sem índice de navegação']),
    ...(c.language ? [] : ['sem língua declarada']),
];

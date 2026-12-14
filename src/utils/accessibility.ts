// O que um EPUB tem de ter para poder declarar conformidade WCAG — a mesma regra na Importação InDesign e no export.
// Apanha falhas, não prova a conformidade. A capa não conta.
import { isAutoAlt, isPlaceholderAlt, DECORATIVE_ATTR } from './image-alt';
import type { ValidationResult } from '../api/ebooks-api';
import { placePath } from '../../shared/app-places.js';

/** Alt por escrever numa imagem não decorativa: vazio, genérico, automático, ou o "Imagem {id}" que o export põe no lugar. */
export const missingAlt = (alt: string | null | undefined, id = ''): boolean =>
    isPlaceholderAlt(alt) || isAutoAlt(alt) || alt!.trim() === `Imagem ${id}`;

/** Das etiquetas `<img>` do HTML, quantas há e quantas (não decorativas) estão sem texto alternativo. */
export function countImages(html: string): { images: number; noAlt: number } {
    const images = html.match(/<img\b[^>]*>/gi) ?? [];
    const noAlt = images.filter(tag => {
        const attr = (name: string) => tag.match(new RegExp(`\\s${name}=["']([^"']*)["']`, 'i'))?.[1];
        const decorative = attr(DECORATIVE_ATTR) === 'true' || /^(presentation|none)$/.test(attr('role') ?? '') || attr('aria-hidden') === 'true';
        return !decorative && missingAlt(attr('alt'), attr('data-image-id'));
    }).length;
    return { images: images.length, noAlt };
}

/**
 * O ACE diz "falta schema:accessibilitySummary no content.opf", mas o OPF é gerado pela app, que só declara conformidade sem
 * falhas (accessibilityGaps). Troca a mensagem pelo que o utilizador tem de fazer. Até 200 caracteres (corte do resumo da IA).
 */
export function explainAceIssues(result: ValidationResult, noAlt: number): ValidationResult {
    const todo = noAlt
        ? `Falta texto alternativo em ${noAlt} imagem(ns): em ${placePath('alt')}, preenche ou marca como decorativa. Volta a correr o ACE (não se edita o content.opf).`
        : 'Mostra pelo menos um capítulo no Índice (ícone do olho na Estrutura) e volta a correr o ACE (não se edita o content.opf).';
    const explain = (issues: ValidationResult['errors']) => issues.map(i =>
        i.rule === 'metadata-accessibilitysummary' || (i.rule === 'accessibility-metadata' && /accessibilitySummary|conformsTo/i.test(i.message))
            ? { ...i, message: todo, description: todo }
            : i);
    return { ...result, errors: explain(result.errors), warnings: explain(result.warnings) };
}

export type AccessibilityCheck = { images: number; noAlt: number; toc: boolean; language: boolean };

export const accessibilityGaps = (c: AccessibilityCheck): string[] => [
    ...(c.noAlt ? [`${c.noAlt} imagem(ns) sem texto alternativo`] : []),
    ...(c.toc ? [] : ['sem índice de navegação']),
    ...(c.language ? [] : ['sem língua declarada']),
];

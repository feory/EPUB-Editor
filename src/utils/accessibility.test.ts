import { test, expect } from 'bun:test';
import { countImages, explainAceIssues } from './accessibility';

test('countImages: decorativas não contam como sem texto', () => {
    expect(countImages('<img src="a" alt="Imagem"><img src="b" alt="" data-decorative="true"><img src="c" alt="Um gato">')).toEqual({ images: 3, noAlt: 1 });
});

test('explainAceIssues: as metas em falta viram o passo a dar; o resto fica igual', () => {
    const issue = (rule: string, message: string) => ({ rule, message, description: message });
    const result = {
        valid: false, errors: [issue('image-alt', 'sem alt')],
        warnings: [issue('metadata-accessibilitysummary', 'add schema:accessibilitySummary'), issue('accessibility-metadata', 'ausentes: schema:accessibilitySummary, dcterms:conformsTo')],
    };
    const out = explainAceIssues(result, 2);
    expect(out.errors).toEqual(result.errors);
    for (const w of out.warnings) {
        expect(w.description).toStartWith('Falta texto alternativo em 2 imagem(ns)');
        expect(w.description!.length).toBeLessThanOrEqual(200);
    }
    expect(explainAceIssues(result, 0).warnings[0].message).toContain('olho na Estrutura');
});

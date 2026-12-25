import { getContentBlocks, clearGrammarErrorsInBody, hashString, processBatch, type BatchMapEntry } from './editorDom';
import type { GrammarMatch } from '../hooks/useEbookGrammar';

const OWN_SERVER_CONCURRENCY = 6;
const PUBLIC_CONCURRENCY = 3;

export async function runGrammarCheck(
    body: HTMLElement,
    grammarCache: Record<string, GrammarMatch[]> | undefined,
    onGrammarCheck: ((matches: GrammarMatch[], cache?: Record<string, GrammarMatch[]>, keep?: string[]) => void) | undefined,
    setProgress: (on: boolean) => void,
    /** O corpo é o livro inteiro: os hashes vistos são TODOS os que o livro usa, e o servidor pode apagar os outros da cache. */
    wholeBook = false,
) {
    clearGrammarErrorsInBody(body);

    const paragraphs = getContentBlocks(body);
    if (paragraphs.length === 0) return;

    setProgress(true);
    const allMatches: GrammarMatch[] = [];
    const byParagraph = (list: GrammarMatch[]) => [...list].sort((a, b) => (a.paragraphIndex ?? 0) - (b.paragraphIndex ?? 0));

    try {
        const baseUrl = import.meta.env.VITE_LANGUAGETOOL_URL ?? 'https://api.languagetool.org/v2/check';
        const currentCache = { ...(grammarCache || {}) };
        const newCache: Record<string, GrammarMatch[]> = {};
        const paragraphsToCheck: { index: number; text: string; offset: number }[] = [];
        const keep = () => (wholeBook ? Object.keys(newCache) : undefined);

        paragraphs.forEach((p, idx) => {
            const text = p.textContent || '';
            const hash = hashString(text);
            if (text.trim().length > 0 && currentCache[hash]) {
                allMatches.push(...currentCache[hash].map((m) => ({ ...m, paragraphIndex: idx })));
                newCache[hash] = currentCache[hash];
            } else if (text.trim().length > 0) {
                paragraphsToCheck.push({ index: idx, text, offset: 0 });
            }
        });

        if (paragraphsToCheck.length > 0) {
            const batches: { text: string; map: BatchMapEntry[] }[] = [];
            let batchText = '';
            let batchMap: BatchMapEntry[] = [];

            for (const p of paragraphsToCheck) {
                if (batchText.length > 0 && batchText.length + p.text.length > 8000) {
                    batches.push({ text: batchText, map: batchMap });
                    batchText = '';
                    batchMap = [];
                }
                const needsPeriod = !/[.!?;:]$/.test(p.text.trim());
                const separator = (needsPeriod ? '.' : '') + '\n\n';
                batchMap.push({ ...p, separatorLength: separator.length });
                batchText += p.text + separator;
            }
            if (batchText) batches.push({ text: batchText, map: batchMap });

            // Pool: há sempre CONCURRENCY pedidos em voo (antes: grupos de 3 à espera do mais lento).
            // O LanguageTool próprio (/api/…) escala com os núcleos; o público limita pedidos.
            const concurrency = baseUrl.startsWith('/api/') ? OWN_SERVER_CONCURRENCY : PUBLIC_CONCURRENCY;
            let next = 0;
            const worker = async () => {
                while (next < batches.length) {
                    const b = batches[next++];
                    await processBatch(b.text, b.map, baseUrl, allMatches, newCache);
                    onGrammarCheck?.(byParagraph(allMatches));
                }
            };
            await Promise.all(Array.from({ length: Math.min(concurrency, batches.length) }, worker));
            const addedCache = Object.fromEntries(
                Object.entries(newCache).filter(([h]) => !currentCache[h])
            );
            onGrammarCheck?.(byParagraph(allMatches), addedCache, keep());
        } else if (wholeBook) {
            onGrammarCheck?.(allMatches, {}, keep()); // nada novo, mas grava para o servidor esquecer o texto que já não existe
        } else {
            onGrammarCheck?.(allMatches);
        }
    } catch (err) {
        console.error('LanguageTool Cache Error:', err);
        if (allMatches.length) onGrammarCheck?.(byParagraph(allMatches)); // as marcas só se desenham no fim: também com o que se conseguiu
        alert('Erro na verificação inteligente.');
    } finally {
        setProgress(false);
    }
}

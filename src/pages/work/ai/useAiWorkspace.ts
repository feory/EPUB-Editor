// O adapter de produção do AiWorkspace (aiWorkspace.ts): liga a interface ao editor (`work`) e ao CSS do livro. O objeto é
// estável (não muda entre renders) e cada método lê o estado mais recente quando é chamado.
import { useMemo } from 'react';
import { ebooksApi } from '../../../api/ebooks-api';
import { isIndiceChapterTitle } from '../../../utils/indice-links';
import { savedSubtitleStyles } from '../../../utils/indice-styles';
import { useLive } from '../../../hooks/useLive';
import type { useEbookWork } from '../useEbookWork';
import type { AiWorkspace } from './aiWorkspace';
import type { AiCssSide } from './aiPlan';
import { loadIgnored } from './ignoredDiffs';
import { shareInflight, memoBySignature } from './shareInflight';
import type { ValidationKind } from '../../../utils/validation-digest';
import { locateBlocks } from './aiSelection';
import { collectFacts } from './publicationChecklist';
import { auditPageList, pageLinesFromPages } from '../../../services/page-list/audit';
import type { PrintPdf } from '../../../services/page-list/print-pdf';
import { printPdfs } from '../printPdfs';
import { auditText } from '../../../services/page-list/text-audit';
import { classEffects } from '../../../utils/css-rule';
import { auditFidelity } from '../../../services/page-list/fidelity-audit';

type Work = ReturnType<typeof useEbookWork>;

/** Corre `fn` sobre o PDF de impressão do livro e o HTML atual; null se não há PDF ou não se consegue lê-lo. O PDF é partilhado (ver printPdfs): lê-se uma vez, não por ferramenta. */
async function withPrintPdf<T>({ isbn, work }: { isbn: string | undefined; work: Work }, fn: (pdf: PrintPdf, html: string) => Promise<T>): Promise<T | null> {
    if (!isbn) return null;
    try {
        const entry = await printPdfs.get(isbn);
        return entry ? await fn(entry.pdf, work.getBookParts().join('')) : null;
    } catch { return null; }
}

export function useAiWorkspace({ isbn, work, css }: { isbn: string | undefined; work: Work; css: AiCssSide }): AiWorkspace {
    const live = useLive({ isbn, work, css });
    return useMemo<AiWorkspace>(() => {
        // O EPUBCheck e o ACE constroem o EPUB e vão ao servidor (segundos): (1) duas ferramentas pedidas juntas (check_publication +
        // run_validation "all") partilham a corrida em curso; (2) com o livro igual (texto, CSS e metadados) repete-se o último resultado, em vez
        // de o relatório voltar a correr tudo. Depois de uma correção o livro muda e corre-se de novo.
        // `quiet`: só durante o aquecimento (warmValidations), para não mostrar o aviso "a validar…" de uma validação que ninguém pediu. Lê-se de imediato, no arranque da corrida.
        const quiet = new Set<ValidationKind>();
        const run = (kind: ValidationKind) => (live.current.work.readOnly ? Promise.resolve(null) : live.current.work.runValidation(kind, quiet.has(kind)));
        const signature = (kind: ValidationKind) => {
            if (kind !== 'epub' && kind !== 'accessibility') return null; // notas e links são locais e instantâneos
            const { work, css } = live.current;
            return `${work.getBookParts().join('\u0000')}\u0001${css.get()}\u0001${JSON.stringify(work.ebook)}`;
        };
        const validate = shareInflight(memoBySignature(run, signature));
        return {
            title: () => live.current.work.ebook?.title ?? '',
            parts: () => live.current.work.getBookParts(),
            css: () => live.current.css.get(),
            ignoredDiffs: () => loadIgnored(live.current.isbn ?? ''),
            language: () => live.current.work.language,
            readOnly: () => live.current.work.readOnly,
            apply: (plan, request, summary) => live.current.work.handleApplyAiPlan(plan, request, live.current.css, summary),
            changes: async () => (live.current.isbn ? ebooksApi.listAiChanges(live.current.isbn) : []),
            revert: (change) => live.current.work.handleRevertAiChange(change, live.current.css),
            restore: (change) => live.current.work.handleRestoreAiChange(change, live.current.css),
            validate,
            warmValidations: () => {
                for (const kind of ['epub', 'accessibility'] as const) {
                    quiet.add(kind);
                    void validate(kind).catch(() => {}).finally(() => quiet.delete(kind));
                }
            },
            hasPdf: async () => { try { return !!live.current.isbn && !!(await printPdfs.get(live.current.isbn)); } catch { return false; } },
            publicationFacts: async () => {
                const { isbn, work } = live.current;
                if (!isbn || work.readOnly) return null;
                const hasCover = await ebooksApi.getCover(isbn).then(() => true, () => false);
                return collectFacts({
                    ebook: work.ebook, hasCover, parts: work.getBookParts(),
                    indiceTitles: work.chapters.filter((c) => isIndiceChapterTitle(c.title)).map((c) => c.title),
                    subtitleStyles: savedSubtitleStyles(live.current.isbn ?? '') ?? undefined,
                });
            },
            pageListAudit: () => withPrintPdf(live.current, async (pdf, html) => auditPageList(await pdf.pages(), html)),
            pageLines: () => withPrintPdf(live.current, async (pdf, html) => pageLinesFromPages(await pdf.pages(), html)),
            pdfStyles: () => withPrintPdf(live.current, (pdf) => pdf.styles()),
            textAudit: () => withPrintPdf(live.current, async (pdf, html) => auditText(await pdf.pages(), html)),
            fidelityAudit: () => withPrintPdf(live.current, async (pdf, html) => auditFidelity(await pdf.pages(), html, classEffects(live.current.css.get()))),
            compressImages: async (opts) => {
                const { isbn, work } = live.current;
                if (!isbn || work.readOnly) return null;
                return ebooksApi.compressImages(isbn, opts).then((r) => r.data, () => null);
            },
            locate: (selection) => locateBlocks(live.current.work.getBookParts(), selection, live.current.work.activeChapterIndex),
        };
    }, [live]);
}

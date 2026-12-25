// O livro de teste da avaliação (server/ai-eval-edits.js) aberto num editor em memória, e o que uma proposta lhe faria.
import { memoryWorkspace } from '../src/pages/work/ai/testWorkspace.ts';
import { resolvePlan } from '../src/pages/work/ai/aiPlan.ts';
import { splitChapters } from '../src/utils/chapters.ts';
import { BOOK, BOOK_CSS } from '../server/ai-eval-edits.js';

const parts = splitChapters(BOOK);
export const evalWorkspace = () => memoryWorkspace({ parts, css: BOOK_CSS });

/** A proposta, aplicada, deixa o livro como o caso pede? */
export function outcome(proposal, check) {
  if (!proposal) return false;
  const { html, css, errors } = resolvePlan(parts, BOOK_CSS, proposal);
  return !errors.length && check(new DOMParser().parseFromString(html, 'text/html'), css);
}

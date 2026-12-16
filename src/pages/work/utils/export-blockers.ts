import { validateFootnotes } from '../../../services/validation/footnote-validator';
import { validateLinks } from '../../../services/validation/link-validator';

/** O que se sabe, sem gerar o EPUB, que vai mal: notas e ligações. EPUBCheck e ACE ficam para as Validações (demoram). */
export const exportBlockers = (html: string) => ({
    notes: validateFootnotes(html).issues.length,
    links: validateLinks(html).issues.length,
});

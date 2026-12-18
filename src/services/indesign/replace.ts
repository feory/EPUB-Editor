// Substituir texto no livro (--substituir=de=para): corrige erros do original (ex. um ISBN na Ficha Técnica) sem editar o XHTML à mão.
//   replaceText(bytes, [[de, para], …]) → { bytes, counts }   counts[i] = ocorrências da regra i (em nós de texto do corpo; atributos não)
// Corre ANTES do clean/convert (como moveEndnotes): a verificação compara com o livro já corrigido.
// Um "de" sem nenhuma ocorrência é erro: quase de certeza está mal escrito.
// shortcut: só texto dentro de um mesmo nó de texto; um "de" partido por <span>/<i> não casa, alargar se aparecer.
import { openBook, packEpub } from './book';
import { writeDoc } from './endnotes';

export type Replacement = [from: string, to: string];

export async function replaceText(bytes: Uint8Array, pairs: Replacement[]): Promise<{ bytes: Uint8Array; counts: number[] }> {
    if (!pairs.length) return { bytes, counts: [] };
    const { zip, opfDir, documents, covers } = await openBook(bytes);
    const counts = pairs.map(() => 0);
    const walk = (node: Node) => {
        for (const child of Array.from(node.childNodes)) {
            if (child.nodeType !== 3) { walk(child); continue; }
            let text = child.textContent ?? '';
            pairs.forEach(([from, to], i) => {
                const parts = text.split(from);
                counts[i] += parts.length - 1;
                text = parts.join(to);
            });
            if (text !== child.textContent) child.textContent = text;
        }
    };
    const changed: typeof documents = [];
    for (const d of [...covers, ...documents]) {
        const before = counts.join();
        walk(d.doc.querySelector('body')!);
        if (counts.join() !== before) changed.push(d);
    }
    const missing = pairs.filter((_, i) => !counts[i]).map(([from]) => `«${from}»`);
    if (missing.length) throw new Error(`--substituir: texto não encontrado no livro: ${missing.join(', ')}`);
    for (const { href, doc } of changed) zip.file(opfDir + href, writeDoc(doc));
    return { bytes: await packEpub(zip), counts };
}

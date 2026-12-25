// Troca os bytes de uma imagem do livro (mesmo caminho e tipo): as referências, o id e o texto alternativo ficam como estão.
import { openBook, packEpub } from './book';

export async function replaceImage(bytes: Uint8Array, path: string, image: Uint8Array): Promise<Uint8Array> {
    const { zip, opfDir } = await openBook(bytes);
    if (!zip.file(opfDir + path)) throw new Error(`imagem não encontrada: ${path}`);
    zip.file(opfDir + path, image);
    return packEpub(zip);
}

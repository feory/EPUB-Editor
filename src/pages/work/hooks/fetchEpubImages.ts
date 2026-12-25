export { collectImageIds } from '../../../utils/book-image';

/** Uma falha passageira da rede não pode custar uma imagem ao EPUB: tenta segunda vez. */
export const twice = async <T>(get: () => Promise<T>): Promise<T> => { try { return await get(); } catch { return get(); } };

// Descarrega com concorrência limitada (um pedido de cada vez demorava segundos em livros com centenas de
// imagens). O que falha duas vezes salta-se (quem chama compara com `ids`); o Map mantém a ordem de `ids`.
export async function fetchImages(ids: string[], get: (id: string) => Promise<Blob>, concurrency = 6): Promise<Map<string, Blob>> {
    const results = new Array<Blob | undefined>(ids.length);
    let next = 0;
    const worker = async () => {
        while (next < ids.length) {
            const i = next++;
            try { results[i] = await twice(() => get(ids[i])); } catch { /* image not on server */ }
        }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, ids.length) }, worker));
    const map = new Map<string, Blob>();
    ids.forEach((id, i) => { const blob = results[i]; if (blob) map.set(id, blob); });
    return map;
}

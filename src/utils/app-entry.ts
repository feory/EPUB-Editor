/** O ficheiro de entrada da app numa página HTML; o nome muda em cada versão publicada. */
export const entryOf = (html: string) => html.match(/<script[^>]*type="module"[^>]*src="([^"]+)"/)?.[1] ?? null;

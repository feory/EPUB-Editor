// Convenção do "alt ainda não escrito": o importador e o editor põem um texto genérico para a imagem
// não ficar sem alt; o export só o troca por "Imagem {id}" quando o utilizador não escreveu nenhum.

export const PLACEHOLDER_ALT = 'Imagem';           // imagem inserida no editor / vinda do servidor
export const IMPORTED_ALT = 'Imagem importada';    // imagem extraída de um documento no import

export const isPlaceholderAlt = (alt: string | null | undefined): boolean => {
    const a = (alt ?? '').trim();
    return a === '' || a === PLACEHOLDER_ALT || a === IMPORTED_ALT;
};

// Descrição automática do InDesign/Office (em inglês, "… AI generated content"): ninguém a escreveu nem reviu, por isso
// conta como por escrever; o texto fica no ficheiro até ser substituído.
export const isAutoAlt = (alt: string | null | undefined): boolean =>
    /(AI[- ]generated content|conteúdo gerado por IA)\W*$/i.test(alt ?? '');

// Imagem DECORATIVA (ornamento, logótipo sem informação): alt="" de propósito. Sem marca, o alt vazio é "por escrever" e o
// export troca-o por "Imagem {id}"; com a marca, o export respeita o vazio (alt="" + role="presentation").
export const DECORATIVE_ATTR = 'data-decorative';

/** Alt por escrever: placeholder/vazio E não marcada como decorativa. */
export const needsAlt = (alt: string | null | undefined, decorative: boolean): boolean => !decorative && (isPlaceholderAlt(alt) || isAutoAlt(alt));

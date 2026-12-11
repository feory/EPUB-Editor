// Os estilos que o utilizador escolheu como "subtítulo" neste livro (diálogo "Criação Links Índice"). Valem para o lote,
// para o "Ligar a…" e para a lista de verificação.
const key = (isbn: string) => `indice-subtitle-styles:${isbn}`;

/** null = ainda não escolheu (ou sem localStorage). */
export function savedSubtitleStyles(isbn: string): string[] | null {
    try {
        const saved = JSON.parse(localStorage.getItem(key(isbn)) ?? 'null');
        return Array.isArray(saved) ? saved.filter((c: unknown): c is string => typeof c === 'string') : null;
    } catch { return null; }
}

export function saveSubtitleStyles(isbn: string, styles: string[]): void {
    try { localStorage.setItem(key(isbn), JSON.stringify(styles)); } catch { /* sem localStorage: só não lembra */ }
}

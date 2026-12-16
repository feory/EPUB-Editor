// Os casos de estilo que o utilizador mandou ignorar (mal avaliados contra o PDF, ou diferentes de propósito): deixam de aparecer e de se corrigir.
// shortcut: no localStorage do browser, por livro; se várias pessoas revirem o mesmo livro, passar para o servidor.
const key = (isbn: string) => `epub-ignored-diffs:${isbn}`;

export function loadIgnored(isbn: string): Set<string> {
    try { return new Set(JSON.parse(localStorage.getItem(key(isbn)) ?? '[]') as string[]); } catch { return new Set(); }
}
export function saveIgnored(isbn: string, ignored: ReadonlySet<string>): void {
    try { localStorage.setItem(key(isbn), JSON.stringify([...ignored])); } catch { /* sem espaço: vale só nesta sessão */ }
}

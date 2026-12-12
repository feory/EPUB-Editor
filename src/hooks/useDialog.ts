import { useCallback } from 'react';
import { useLive } from './useLive';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])';

const open: HTMLElement[] = [];
// Os últimos focos: ao fechar volta-se ao que abriu o diálogo (o autoFocus de dentro já mudou o activeElement).
const recent: Element[] = [];
// Quem tinha o anel de foco (teclado): só esses o voltam a ter ao fechar, não quem abriu com o rato.
const ringed = new WeakMap<Element, boolean>();
function remember(el: Element) {
    ringed.set(el, el.matches(':focus-visible'));
    recent.push(el);
    if (recent.length > 20) recent.shift();
}
let titles = 0;
const tracked = new WeakSet<Document>(); // os testes trocam de documento
function track() {
    if (tracked.has(document)) return;
    tracked.add(document);
    document.addEventListener('focusin', (e) => remember(e.target as Element));
    if (document.activeElement) remember(document.activeElement);
}
if (typeof document !== 'undefined') track();

/**
 * Comportamento de diálogo modal para o painel de um modal: papel e nome, foco para dentro, Tab preso,
 * Escape chama `onClose` (só no de cima, e não se um campo já tratou a tecla) e devolve o foco no fim.
 * Uso: `const dialogRef = useDialog(onClose)` antes de qualquer `return null`; `<div ref={dialogRef}>`.
 */
export function useDialog(onClose: () => void) {
    const live = useLive(onClose);
    return useCallback((node: HTMLElement | null) => {
        if (!node) return;
        track();
        const opener = [...recent].reverse().find((el) => !node.contains(el) && el !== node.ownerDocument.body) as HTMLElement | undefined;
        node.setAttribute('role', 'dialog');
        node.setAttribute('aria-modal', 'true');
        node.setAttribute('tabindex', '-1');
        node.style.outline = 'none';
        if (!node.hasAttribute('aria-label') && !node.hasAttribute('aria-labelledby')) {
            const heading = node.querySelector('h1, h2, h3');
            if (heading) {
                heading.id ||= `dialog-title-${++titles}`;
                node.setAttribute('aria-labelledby', heading.id);
            }
        }
        open.push(node);
        if (!node.contains(document.activeElement)) node.focus({ preventScroll: true });

        const onKey = (e: KeyboardEvent) => {
            if (open[open.length - 1] !== node || e.defaultPrevented) return;
            if (e.key === 'Escape') { e.preventDefault(); live.current(); return; }
            if (e.key !== 'Tab') return;
            const items = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.checkVisibility?.() ?? true);
            const first = items[0], last = items[items.length - 1];
            const at = document.activeElement;
            const outside = !node.contains(at);
            const wrapTo = e.shiftKey ? (outside || at === first || at === node ? last : null) : (outside || at === last ? first : null);
            if (wrapTo || !first) { e.preventDefault(); wrapTo?.focus(); }
        };
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('keydown', onKey);
            open.splice(open.indexOf(node), 1);
            // Só quando o painel sai mesmo do documento (o StrictMode desliga e volta a ligar o ref).
            queueMicrotask(() => { if (!node.isConnected && opener?.isConnected) opener.focus({ focusVisible: ringed.get(opener) } as FocusOptions); });
        };
    }, [live]);
}

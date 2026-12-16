import { useEffect, type RefObject } from 'react';

/** Fecha um menu aberto com clique fora (também no iframe do editor, que não propaga para `document`) ou Escape. */
export function useMenuDismiss(ref: RefObject<HTMLElement | null>, open: boolean, close: () => void, escape: () => void = close) {
  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) close();
    };
    const handleEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') escape(); };
    const iframeDoc = document.querySelector<HTMLIFrameElement>('.tox-edit-area__iframe')?.contentDocument;
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    iframeDoc?.addEventListener('mousedown', close);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
      iframeDoc?.removeEventListener('mousedown', close);
    };
  });
}

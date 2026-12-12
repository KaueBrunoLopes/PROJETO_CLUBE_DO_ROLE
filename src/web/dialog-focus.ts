import { useEffect, useRef } from 'react';

/** Foco inicial, Escape, contenção de Tab e retorno ao controle que abriu a folha. */
export function useDialogFocus<T extends HTMLElement>(open: boolean, close: () => void) {
  const ref = useRef<T>(null);
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open || !ref.current) return;
    const el = ref.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusable = () => [...el.querySelectorAll<HTMLElement>('a[href],button,input,select,textarea,[tabindex]')].filter(x => !x.matches(':disabled') && x.tabIndex >= 0 && x.getClientRects().length > 0);
    const first = focusable()[0];
    (first ?? el).focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); closeRef.current(); return; }
      if (e.key !== 'Tab') return;
      const f = focusable(), start = f[0], end = f[f.length - 1];
      if (!start || !end) { e.preventDefault(); el.focus(); return; }
      if (!el.contains(document.activeElement) || (e.shiftKey && document.activeElement === start) || (!e.shiftKey && document.activeElement === end)) {
        e.preventDefault(); (e.shiftKey ? end : start).focus();
      }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, [open]);
  return ref;
}

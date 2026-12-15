import { useLayoutEffect, useRef } from 'react';

/**
 * Entrada breve do conteúdo real, sem manter telas antigas nem bloquear toques.
 * Não transformar o contêiner do aplicativo: ele contém controles fixos.
 * WAAPI é aprimoramento progressivo; se indisponível, renderização imediata.
 */
export function useEntrance<T extends HTMLElement>(key: string | number | boolean = '', enabled = true, app = false) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!enabled || !el || typeof el.animate !== 'function' || typeof window.matchMedia !== 'function') return;
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (preference.matches) return;
    // Somente regiões de conteúdo, não o shell, barra fixa, câmera ou QR.
    const regions = app ? Array.from(el.children).filter(x => x.matches('.cr-head, .cr-scroll')) : Array.from(el.children).filter(x => !x.matches('.cdr-loading, .ux-admin-nav'));
    const animations: Animation[] = [];
    for (const region of regions) {
      if (region.matches('.cdr-loading') || region.closest('[hidden], .vd-preparing') || region.querySelector('.code-svg, .cr-scanner')) continue;
      try {
        animations.push(region.animate([{ opacity: .82 }, { opacity: 1 }], { duration: 210, easing: 'cubic-bezier(.2,.75,.25,1)' }));
      } catch { /* animação opcional, nunca interrompe a ação */ }
    }
    const cancel = () => animations.forEach(a => a.cancel());
    const change = () => { if (preference.matches) cancel(); };
    preference.addEventListener?.('change', change);
    return () => { preference.removeEventListener?.('change', change); cancel(); };
  }, [key, enabled, app]);
  return ref;
}

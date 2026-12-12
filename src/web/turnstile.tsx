import { useCallback, useRef, useState } from 'react';

declare global { interface Window { turnstile?: { render: (el: HTMLElement, o: Record<string, unknown>) => string; reset: (id?: string) => void; remove?: (id?: string) => void } } }

let turnstileScript: Promise<void> | null = null;
function loadTurnstile(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  turnstileScript ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { turnstileScript = null; reject(new Error('turnstile')); };
    document.head.appendChild(s);
  });
  return turnstileScript;
}

/**
 * Widget do Turnstile (anti-robô gratuito da Cloudflare). Sem chave configurada (local), não aparece.
 * Usa ref de callback: o widget monta quando o elemento aparece na tela, mesmo que a página
 * tenha mostrado "Carregando…" antes (era isso que deixava o botão de pagamento travado).
 */
export function useTurnstile(siteKey: string | null | undefined) {
  const [token, setToken] = useState<string | undefined>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const id = useRef<string | undefined>(undefined);
  const node = useRef<HTMLDivElement | null>(null);
  const ref = useCallback((el: HTMLDivElement | null) => {
    if (el === node.current) return;
    if (!el && id.current && window.turnstile?.remove) { window.turnstile.remove(id.current); }
    if (!el) { id.current = undefined; setToken(undefined); }
    node.current = el;
    if (!el || !siteKey) return;
    void loadTurnstile().then(() => {
      if (node.current === el && window.turnstile && !id.current) {
        id.current = window.turnstile.render(el, { sitekey: siteKey, callback: (t: string) => { setFailed(false); setToken(t); }, 'expired-callback': () => { setToken(undefined); setFailed(true); }, 'error-callback': () => { setToken(undefined); setFailed(true); }, language: 'pt-br' });
      }
    }).catch(() => { if (node.current === el) setFailed(true); });
  }, [siteKey]);
  const reset = () => { setToken(undefined); if (window.turnstile && id.current) window.turnstile.reset(id.current); };
  const retry = () => { setFailed(false); setToken(undefined); setAttempt(n => n + 1); };
  return { el: siteKey ? <div key={attempt} ref={ref} className="turnstile" /> : null, token, ready: !siteKey || !!token, failed, reset, retry };
}


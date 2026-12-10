import { useCallback, useEffect, useRef, useState } from 'react';
import { get, post } from '../api';
import { ErrorBox, Field, go, useAction } from '../ui';

type Config = { termsVersion: string; turnstileSiteKey: string | null; google: boolean };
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
  const id = useRef<string | undefined>(undefined);
  const node = useRef<HTMLDivElement | null>(null);
  const ref = useCallback((el: HTMLDivElement | null) => {
    if (el === node.current) return;
    if (!el && id.current && window.turnstile?.remove) { window.turnstile.remove(id.current); }
    if (!el) { id.current = undefined; setToken(undefined); }
    node.current = el;
    if (!el || !siteKey) return;
    loadTurnstile().then(() => {
      if (node.current === el && window.turnstile && !id.current) {
        id.current = window.turnstile.render(el, { sitekey: siteKey, callback: (t: string) => setToken(t), 'expired-callback': () => setToken(undefined), 'error-callback': () => setToken(undefined), language: 'pt-br' });
      }
    }, () => setFailed(true));
  }, [siteKey]);
  const reset = () => { setToken(undefined); if (window.turnstile && id.current) window.turnstile.reset(id.current); };
  return { el: siteKey ? <div ref={ref} className="turnstile" /> : null, token, ready: !siteKey || !!token, failed, reset };
}

export function Login({ next = '#/conta' }: { next?: string }) {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const a = useAction();
  const ts = useTurnstile(cfg?.turnstileSiteKey);
  useEffect(() => { get<Config>('/api/public/config').then(setCfg, () => undefined); }, []);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await a.run(() => post('/api/auth/email/start', { email, turnstileToken: ts.token }));
    ts.reset();
    if (ok) setSent(true);
  };
  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await a.run(() => post('/api/auth/email/verify', { email, code }))) { go(next.replace(/^#/, '')); window.location.reload(); }
  };
  return (
    <section className="card narrow">
      <h1 className="h2">Entrar</h1>
      <p className="muted">Sem senha: use sua conta Google ou receba um código no e-mail.</p>
      {cfg?.google && <a className="btn quiet block" href={`/api/auth/google/start?next=${encodeURIComponent('/' + next)}`}>Continuar com Google</a>}
      {cfg?.google && <div className="divider"><span>ou</span></div>}
      {!sent ? (
        <form onSubmit={send} className="stack">
          <Field label="Seu e-mail"><input type="email" required autoComplete="email" inputMode="email" value={email} onChange={e => setEmail(e.target.value)} /></Field>
          {ts.el}
          <button className="btn primary block" disabled={a.busy || !ts.ready}>{a.busy ? 'Enviando…' : 'Receber código'}</button>
        </form>
      ) : (
        <form onSubmit={verify} className="stack">
          <p>Enviamos um código de 6 dígitos para <b>{email}</b>. Ele vale por 10 minutos.</p>
          <Field label="Código"><input required inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} className="code-input" /></Field>
          <button className="btn primary block" disabled={a.busy || code.length !== 6}>{a.busy ? 'Entrando…' : 'Entrar'}</button>
          <button type="button" className="link" onClick={() => { setSent(false); setCode(''); }}>Usar outro e-mail ou reenviar</button>
        </form>
      )}
      <ErrorBox error={a.error} />
    </section>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { get, post } from '../api';
import { go, useAction } from '../ui';
import { CrApp, CrError, Foot } from '../cliente';
import { Skyline } from '../icons';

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
    <CrApp>
      <header className="cr-head support tall">
        <Skyline />
        <a href="#/" aria-label="Clube do Rolê, início"><img className="cr-logo-img" src="/marca/clube-do-role-192.png" alt="" width={64} height={64} /></a>
        <h1 className="cr-display" style={{ marginTop: 40 }}>Seu rolê com <span className="cr-marker" style={{ color: 'var(--laranja-500)' }}>desconto</span></h1>
        <p style={{ margin: 0, opacity: .9 }}>Entre para ver as ofertas dos parceiros perto de você. Sem senha: enviamos um código para o seu e-mail.</p>
      </header>
      <div className="cr-scroll">
        {cfg?.google && <a className="cr-btn cr-btn-quiet cr-btn-block" href={`/api/auth/google/start?next=${encodeURIComponent('/' + next)}`}>Continuar com Google</a>}
        {!sent ? (
          <form onSubmit={send} className="cr-stack">
            <label className="cr-field"><span>Seu e-mail</span><input type="email" required autoComplete="email" inputMode="email" placeholder="voce@exemplo.com" value={email} onChange={e => setEmail(e.target.value)} /></label>
            {ts.el}
            <button className="cr-btn cr-btn-primary cr-btn-block" disabled={a.busy || !ts.ready}>{a.busy ? 'Enviando…' : 'Receber código'}</button>
          </form>
        ) : (
          <form onSubmit={verify} className="cr-stack">
            <p style={{ margin: 0 }}>Enviamos um código de 6 dígitos para <b>{email}</b>. Ele vale por 10 minutos.</p>
            <label className="cr-field"><span>Código</span><input required inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} className="cr-otp" /></label>
            <button className="cr-btn cr-btn-primary cr-btn-block" disabled={a.busy || code.length !== 6}>{a.busy ? 'Entrando…' : 'Entrar'}</button>
            <button type="button" className="cr-link" onClick={() => { setSent(false); setCode(''); }}>Usar outro e-mail ou reenviar</button>
          </form>
        )}
        <CrError error={a.error} />
        <p className="cr-caption cr-muted" style={{ textAlign: 'center', margin: 0 }}>Ainda não é assinante? <a className="cr-link" href="#/">Conheça o clube</a></p>
        <Foot />
      </div>
    </CrApp>
  );
}

import { useEffect, useState } from 'react';
import { useTurnstile } from '../turnstile';
import { get, post } from '../api';
import { go, useAction, useLoad } from '../ui';
import { Brand, CrApp, CrError, Foot, Head } from '../cliente';

type Config = { termsVersion: string; turnstileSiteKey: string | null; google: boolean };
export function Login({ next = '#/conta' }: { next?: string }) {
  const config = useLoad(() => get<Config>('/api/public/config'));
  const cfg = config.data;
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const a = useAction();
  const ts = useTurnstile(cfg?.turnstileSiteKey);
  const [resendAt, setResendAt] = useState(0);
  const [clock, setClock] = useState(Date.now());
  useEffect(() => { if (!sent) return; const timer = setInterval(() => setClock(Date.now()), 1000); return () => clearInterval(timer); }, [sent]);
  const remaining = Math.max(0, Math.ceil((resendAt - clock) / 1000));

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (a.busy || config.loading || config.error || !ts.ready) return;
    const ok = await a.run(() => post('/api/auth/email/start', { email, turnstileToken: ts.token }));
    ts.reset();
    if (ok) { setSent(true); setCode(''); setClock(Date.now()); setResendAt(Date.now() + 30000); }
  };
  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await a.run(() => post('/api/auth/email/verify', { email, code }))) { go(next.replace(/^#/, '')); window.location.reload(); }
  };
  return (
    <CrApp className="cr-login-wide">
      <Head scene="cidade">
        <Brand />
        <h1 className="cr-greet">Seu rolê com desconto</h1>
        <p style={{ margin: 0, maxWidth: 260, fontWeight: 600 }}>Entre para ver as ofertas dos parceiros perto de você. Sem senha: enviamos um código para o seu e-mail.</p>
      </Head>
      <div className="cr-scroll lift">
        <div className="cr-card sombra cr-pad cr-stack">
        {next.startsWith('#/comprar/') && <p className="ux-step">1 de 3 · Sua conta</p>}
        <CrError error={config.error} onRetry={config.reload} />
        {cfg?.google && <a className="cr-btn cr-btn-quiet cr-btn-block" href={`/api/auth/google/start?next=${encodeURIComponent('/' + next)}`}>Continuar com Google</a>}
        {!sent ? (
          <form onSubmit={send} className="cr-stack">
            <label className="cr-field"><span>Seu e-mail</span><input type="email" required autoComplete="email" inputMode="email" placeholder="voce@exemplo.com" value={email} onChange={e => setEmail(e.target.value)} /></label>
            {ts.el}
            {!ts.ready && !ts.failed && <p className="cr-caption cr-muted" role="status">Verificando segurança…</p>}
            {ts.failed && <CrError error="Não foi possível verificar a segurança." onRetry={ts.retry} />}
            <button className="cr-btn cr-btn-primary cr-btn-block" disabled={a.busy || config.loading || !!config.error || !ts.ready}>{a.busy ? 'Enviando…' : 'Receber código'}</button>
          </form>
        ) : (
          <form onSubmit={verify} className="cr-stack">
            <p style={{ margin: 0 }}>Enviamos um código de 6 dígitos para <b>{email}</b>. Ele vale por 10 minutos.</p>
            <label className="cr-field"><span>Código</span><input required inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} className="cr-otp" /></label>
            <button className="cr-btn cr-btn-primary cr-btn-block" disabled={a.busy || code.length !== 6}>{a.busy ? 'Entrando…' : 'Entrar'}</button>
            <p className="cr-caption cr-muted">Não chegou? Confira spam e se o endereço está correto.</p>
            <button type="button" className="cr-link" disabled={remaining > 0 || a.busy} onClick={() => { setSent(false); setCode(''); a.setError(null); }}>{remaining > 0 ? `Reenviar em ${remaining}s` : 'Solicitar novo código'}</button>
            <button type="button" className="cr-link" disabled={a.busy} onClick={() => { setSent(false); setCode(''); a.setError(null); }}>Usar outro e-mail</button>
          </form>
        )}
        <CrError error={a.error} />
        </div>
        <p className="cr-caption cr-muted" style={{ textAlign: 'center', margin: 0 }}>Ainda não é assinante? <a className="cr-link" href="#/">Conheça o clube</a></p>
        <Foot />
      </div>
    </CrApp>
  );
}

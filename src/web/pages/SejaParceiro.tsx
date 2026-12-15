import { useState } from 'react';
import { get, post } from '../api';
import { useAction, useLoad } from '../ui';
import { CrApp, CrError, Head } from '../cliente';
import { Icon } from '../icons';
import { useTurnstile } from '../turnstile';
import type { City } from './Venda';

/** "Quero ser parceiro": estabelecimento deixa o contato; o clube vê a lista no painel e retorna. */
export function SejaParceiro() {
  const cities = useLoad(() => get<{ cities: City[] }>('/api/public/cities'));
  const city = cities.data?.cities[0];
  const cfg = useLoad(() => get<{ turnstileSiteKey: string | null }>('/api/public/config'));
  const ts = useTurnstile(cfg.data?.turnstileSiteKey);
  const [f, setF] = useState({ business: '', contactName: '', phone: '', email: '', instagram: '', segment: '', message: '' });
  const [consent, setConsent] = useState(false);
  const [done, setDone] = useState(false);
  const a = useAction();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!city) return;
    const ok = await a.run(() => post('/api/public/partner-lead', { ...f, city: city.slug, consent: true, turnstileToken: ts.token }));
    ts.reset();
    if (ok) setDone(true);
  };
  return (
    <CrApp>
      <Head title="Seja parceiro" back="#/" lifted />
      <div className="cr-scroll lift">
        <div className="cr-card sombra cr-pad cr-stack vd-parceiro-form">
          {done ? (
            <div className="cr-stack" role="status">
              <span className="bola bg-sol" aria-hidden="true"><Icon name="check" size={26} /></span>
              <h2 className="cr-title">Recebemos seu contato!</h2>
              <p>A equipe do Clube do Rolê vai falar com você pelo WhatsApp informado para apresentar como funciona a parceria.</p>
              <a className="cr-btn cr-btn-quiet cr-btn-block" href="#/">Voltar para o Clube</a>
            </div>
          ) : (
            <form className="cr-stack" onSubmit={send} aria-labelledby="sp-titulo">
              <h2 id="sp-titulo" className="cr-title">Quero ser parceiro{city ? ` em ${city.name}` : ''}</h2>
              <p className="cr-muted" style={{ margin: 0 }}>Conte um pouco sobre o seu negócio. A gente retorna para explicar como funciona a parceria.</p>
              <label className="cr-field"><span>Nome do estabelecimento</span><input required minLength={2} maxLength={120} autoComplete="organization" value={f.business} onChange={set('business')} /></label>
              <label className="cr-field"><span>Seu nome</span><input required minLength={2} maxLength={120} autoComplete="name" value={f.contactName} onChange={set('contactName')} /></label>
              <label className="cr-field"><span>WhatsApp com DDD</span><input required type="tel" inputMode="tel" autoComplete="tel" placeholder="(67) 99999-9999" maxLength={20} value={f.phone} onChange={set('phone')} /></label>
              <label className="cr-field"><span>E-mail <small>(opcional)</small></span><input type="email" inputMode="email" autoComplete="email" maxLength={254} value={f.email} onChange={set('email')} /></label>
              <label className="cr-field"><span>Instagram do negócio <small>(opcional)</small></span><input maxLength={60} placeholder="@seunegocio" value={f.instagram} onChange={set('instagram')} /></label>
              <label className="cr-field"><span>Segmento <small>(opcional)</small></span><input maxLength={60} placeholder="ex.: hamburgueria, academia, salão" value={f.segment} onChange={set('segment')} /></label>
              <label className="cr-field"><span>Mensagem <small>(opcional)</small></span><textarea rows={3} maxLength={500} value={f.message} onChange={set('message')} /></label>
              <label className="cr-check"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} required /><span>Autorizo o Clube do Rolê a usar estes dados só para entrar em contato sobre a parceria. Veja a <a href="#/privacidade">Política de privacidade</a>.</span></label>
              {ts.el}
              <button className="cr-btn cr-btn-primary cr-btn-block" disabled={!consent || !ts.ready || a.busy || !city}>Enviar contato</button>
              <CrError error={a.error ?? cities.error} />
            </form>
          )}
        </div>
      </div>
    </CrApp>
  );
}

import { useEffect, useState } from 'react';
import { get, post } from '../api';
import { brl, date, useAction, useLoad } from '../ui';
import { CrApp, CrError, CrLoading, Head, Tag } from '../cliente';
import { Icon } from '../icons';
import { useTurnstile } from '../turnstile';
import type { City } from './Venda';

export type Me = {
  user: { id: string; email: string; name: string | null }; termsAccepted: boolean; termsVersion: string;
  roles: Array<{ role: string; location_id: string | null }>; admin: { mfaEnabled: boolean; mfaOk: boolean } | null; operatorLocations: number; financeViewer?: boolean;
  entitlements: Array<{ id: string; status: string; source: string; scope?: 'ALL' | 'OFFERS'; courtesy_until?: number | null; courtesy_offers?: number; valid_from: number; valid_until: number; edition: string; city: string; city_slug: string }>; now: number;
};

/** Aceite dos termos com declaração de maioridade (DEC-022). */
export function TermsGate({ me, onDone }: { me: Me; onDone: () => void }) {
  const [adult, setAdult] = useState(false);
  const [agree, setAgree] = useState(false);
  const [name, setName] = useState(me.user.name ?? '');
  const a = useAction();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await a.run(() => post('/api/auth/terms', { version: me.termsVersion, adult, name: name.trim() || undefined }))) onDone();
  };
  return (
    <CrApp>
      <Head title="Termos do clube" back="#/" lifted />
      <form className="cr-scroll lift" onSubmit={submit}>
        <div className="cr-card sombra cr-pad cr-stack">
          <h2 className="cr-h2">Antes de começar</h2>
          <p className="cr-caption cr-muted" style={{ margin: 0 }}>Como funciona o uso dos benefícios, seus direitos de cancelamento e como cuidamos dos seus dados.</p>
          <a className="cr-link" href="#/termos" target="_blank" style={{ padding: 0, alignSelf: 'flex-start' }}>Ler termos completos</a>
        </div>
        <label className="cr-field"><span>Como podemos te chamar?</span><input value={name} maxLength={120} autoComplete="name" onChange={e => setName(e.target.value)} /></label>
        <label className="cr-check"><input type="checkbox" checked={adult} onChange={e => setAdult(e.target.checked)} /><span>Declaro que tenho 18 anos ou mais.</span></label>
        <label className="cr-check"><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} /><span>Li e aceito os <a href="#/termos" target="_blank">Termos de Uso e a Política de Privacidade</a>.</span></label>
        <button className="cr-btn cr-btn-primary cr-btn-block" disabled={!adult || !agree || a.busy}>Continuar</button>
        <CrError error={a.error} />
      </form>
    </CrApp>
  );
}

export function Comprar({ me, editionId, gift, reloadMe }: { me: Me; editionId: string; gift: boolean; reloadMe: () => void }) {
  const cities = useLoad(() => get<{ cities: City[] }>('/api/public/cities'));
  const edition = cities.data?.cities.flatMap(c => c.editions.map(e => ({ ...e, city: c.name }))).find(e => e.id === editionId);
  const [promo, setPromo] = useState('');
  const [quote, setQuote] = useState<{ originalCents: number; discountCents: number; amountCents: number; maxInstallments: number } | null>(null);
  const q = useAction();
  const buy = useAction();
  const cfg = useLoad(() => get<{ turnstileSiteKey: string | null }>('/api/public/config'));
  const ts = useTurnstile(cfg.data?.turnstileSiteKey);
  useEffect(() => { if (edition?.onSale) void q.run(async () => setQuote(await post('/api/purchases/quote', { editionId }))); }, [edition?.onSale, editionId]);  

  if (!me.termsAccepted) return <TermsGate me={me} onDone={reloadMe} />;
  if (cities.loading) return <CrApp><Head title="Escolha seu plano" back="#/" /><CrLoading /></CrApp>;
  if (!edition) return <CrApp><Head title="Escolha seu plano" back="#/" /><div className="cr-scroll"><CrError error="Edição não encontrada." /></div></CrApp>;
  // Cortesia limitada (cupons escolhidos ou prazo próprio) não impede comprar: a compra libera tudo.
  const has = me.entitlements.some(e => e.status !== 'REVOKED' && !cortesiaLimitada(e) && e.edition === edition.name && e.city === edition.city);
  const applyPromo = (e: React.FormEvent) => { e.preventDefault(); void q.run(async () => setQuote(await post('/api/purchases/quote', { editionId, promoCode: promo }))); };
  const pay = async () => {
    const r = await buy.run(() => post<{ checkoutUrl: string; purchaseId: string }>('/api/purchases', { editionId, kind: gift ? 'GIFT' : 'SELF', promoCode: promo || undefined, turnstileToken: ts.token }));
    ts.reset();
    if (r) window.location.href = r.checkoutUrl;
  };
  return (
    <CrApp>
      <Head title={gift ? 'Dar de presente' : 'Escolha seu plano'} back="#/" lifted />
      <div className="cr-scroll lift">
        <section className="cr-price">
          <div><Tag tone="sol">{gift ? 'Presente' : 'Plano único'}</Tag></div>
          <h2 className="cr-title">{edition.name}</h2>
          <p className="cr-caption cr-muted" style={{ margin: 0 }}>{edition.city}. Vale de {date(edition.validFrom)} até {date(edition.validUntil - 1)}.</p>
          {quote ? <>
            {quote.discountCents > 0 && <p className="cr-caption" style={{ margin: 0 }}><s className="cr-muted">{brl(quote.originalCents)}</s> <Tag tone="ok">Cupom − {brl(quote.discountCents)}</Tag></p>}
            <span className="v">{brl(quote.amountCents)}</span>
          </> : <span className="v">{brl(edition.priceCents)}</span>}
          <p className="cr-caption cr-muted" style={{ margin: 0 }}>{gift ? 'Você recebe um código de ativação por e-mail para entregar a quem quiser.' : 'O acesso é liberado assim que o pagamento for confirmado.'}</p>
        </section>
        {!gift && has && <p className="cr-alert">Você já tem acesso a esta edição. <a className="cr-link" href="#/conta">Ver meus cupons</a></p>}
        <div className="cr-list">
          <div className="cr-row"><Icon name="ticket" /><div className="grow">Ofertas de uso único por parceiro</div></div>
          <div className="cr-row"><Icon name="card" /><div className="grow">Pix ou cartão{quote && quote.maxInstallments > 1 ? ` em até ${quote.maxInstallments}x` : ''}</div></div>
          <div className="cr-row"><Icon name="shield" /><div className="grow">Arrependeu? Cancele em até 7 dias</div></div>
        </div>
        <form className="cr-search" onSubmit={applyPromo} style={{ boxShadow: 'none' }}>
          <Icon name="percent" size={18} />
          <input aria-label="Cupom de desconto" placeholder="Tem cupom de desconto?" value={promo} maxLength={32} onChange={e => setPromo(e.target.value.toUpperCase())} />
          <button className="cidade" style={{ minHeight: 40 }} disabled={!promo || q.busy}>Aplicar</button>
        </form>
        <CrError error={q.error} />
        {ts.el}
        {!ts.ready && !ts.failed && <small className="cr-caption cr-muted" style={{ textAlign: 'center' }}>Aguarde a verificação anti-robô acima para liberar o pagamento.</small>}
        {ts.failed && <p className="cr-alert">Não carregou a verificação anti-robô. Recarregue a página.</p>}
        <button className="cr-btn cr-btn-primary cr-btn-block" disabled={buy.busy || !quote || (!gift && has) || !ts.ready} onClick={pay}>{buy.busy ? 'Abrindo pagamento…' : 'Ir para o pagamento'}</button>
        <CrError error={buy.error} />
        <p className="cr-note">Pagamento processado pelo Asaas. CPF e dados de pagamento são pedidos lá, não aqui.</p>
      </div>
    </CrApp>
  );
}

/** Retorno do checkout: acompanha a confirmação (webhook + conciliação). */
export function CompraStatus({ id }: { id: string }) {
  const [p, setP] = useState<{ status: string; kind: string } | null>(null);
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    let stop = false, n = 0;
    const tick = async () => {
      try { const r = await get<{ status: string; kind: string }>(`/api/purchases/${id}`); setP(r); if (r.status !== 'PENDING' && r.status !== 'CREATED') return; } catch (e) { setErr(e); return; }
      if (!stop && ++n < 60) setTimeout(tick, n < 10 ? 3000 : 10000);
    };
    void tick();
    return () => { stop = true; };
  }, [id]);
  const ok = p?.status === 'CONFIRMED';
  return (
    <CrApp>
      <Head title="Pagamento" close="#/conta" />
      <div className="cr-scroll cr-center" style={{ paddingTop: 40 }}>
        {!p && !err && <CrLoading label="Conferindo pagamento…" />}
        {ok && <>
          <div className="cr-okmark"><Icon name="check" size={48} /></div>
          <Tag tone="ok">Pagamento confirmado</Tag>
          <h2 className="cr-h1">{p.kind === 'GIFT' ? 'Presente pronto!' : 'Bem-vindo ao clube!'}</h2>
          <p className="cr-muted" style={{ margin: 0 }}>{p.kind === 'GIFT' ? 'O código de ativação está em Conta > Compras e pagamentos e no seu e-mail.' : 'Seu acesso está garantido. Os cupons aparecem em Início.'}</p>
          <a className="cr-btn cr-btn-primary cr-btn-block" href={p.kind === 'GIFT' ? '#/conta/compras' : '#/conta'}>{p.kind === 'GIFT' ? 'Ver código do presente' : 'Ver meus cupons'}</a>
        </>}
        {(p?.status === 'PENDING' || p?.status === 'CREATED') && <>
          <div className="cr-okmark bg-sol"><Icon name="clock" size={44} /></div>
          <h2 className="cr-title">Aguardando confirmação</h2>
          <p className="cr-muted" style={{ margin: 0 }}>Pix costuma confirmar em segundos; cartão pode levar alguns minutos. Pode fechar esta tela: avisamos por e-mail.</p>
        </>}
        {p && ['EXPIRED', 'CANCELLED', 'FAILED'].includes(p.status) && <>
          <h2 className="cr-title">Pagamento não concluído</h2>
          <p className="cr-muted" style={{ margin: 0 }}>Nenhuma cobrança foi feita. Você pode tentar de novo.</p>
          <a className="cr-btn cr-btn-primary cr-btn-block" href="#/">Voltar</a>
        </>}
        {p?.status === 'REVIEW' && <p className="cr-alert">Recebemos seu pagamento e ele está em análise. Entraremos em contato por e-mail.</p>}
        <CrError error={err} />
      </div>
    </CrApp>
  );
}

/** Cortesia que não é o acesso completo da campanha toda (mesma regra do servidor). */
export const cortesiaLimitada = (e: Me['entitlements'][number]) => e.source === 'COURTESY' && (e.scope === 'OFFERS' || !!e.courtesy_until);

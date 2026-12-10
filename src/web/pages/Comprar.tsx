import { useEffect, useState } from 'react';
import { get, post } from '../api';
import { Badge, brl, ErrorBox, Field, Loading, useAction, useLoad } from '../ui';
import { useTurnstile } from './Login';
import type { City } from './Venda';

export type Me = {
  user: { id: string; email: string; name: string | null }; termsAccepted: boolean; termsVersion: string;
  roles: Array<{ role: string; location_id: string | null }>; admin: { mfaEnabled: boolean; mfaOk: boolean } | null; operatorLocations: number;
  entitlements: Array<{ id: string; status: string; source: string; valid_from: number; valid_until: number; edition: string; city: string; city_slug: string }>; now: number;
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
    <form className="card narrow stack" onSubmit={submit}>
      <h1 className="h2">Antes de começar</h1>
      <Field label="Como podemos te chamar?"><input value={name} maxLength={120} autoComplete="name" onChange={e => setName(e.target.value)} /></Field>
      <label className="check"><input type="checkbox" checked={adult} onChange={e => setAdult(e.target.checked)} /> Declaro que tenho 18 anos ou mais.</label>
      <label className="check"><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} /> Li e aceito os <a href="#/termos" target="_blank">Termos de Uso e a Política de Privacidade</a>.</label>
      <button className="btn primary block" disabled={!adult || !agree || a.busy}>Continuar</button>
      <ErrorBox error={a.error} />
    </form>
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
  if (cities.loading) return <Loading />;
  if (!edition) return <ErrorBox error="Edição não encontrada." />;
  const has = me.entitlements.some(e => e.status !== 'REVOKED' && e.edition === edition.name && e.city === edition.city);
  const applyPromo = (e: React.FormEvent) => { e.preventDefault(); void q.run(async () => setQuote(await post('/api/purchases/quote', { editionId, promoCode: promo }))); };
  const pay = async () => {
    const r = await buy.run(() => post<{ checkoutUrl: string; purchaseId: string }>('/api/purchases', { editionId, kind: gift ? 'GIFT' : 'SELF', promoCode: promo || undefined, turnstileToken: ts.token }));
    ts.reset();
    if (r) window.location.href = r.checkoutUrl;
  };
  return (
    <section className="card narrow stack">
      <h1 className="h2">{gift ? 'Dar de presente' : 'Assinar'} · {edition.name}</h1>
      <p className="muted">{edition.city}. {gift ? 'Você recebe um código de ativação por e-mail para entregar a quem quiser.' : 'O acesso é liberado assim que o pagamento for confirmado.'}</p>
      {!gift && has && <p className="alert">Você já tem acesso a esta edição. <a href="#/conta">Ver meus cupons</a></p>}
      {quote && (
        <div className="summary">
          <div className="row"><span>Valor</span><span>{brl(quote.originalCents)}</span></div>
          {quote.discountCents > 0 && <div className="row ok"><span>Cupom</span><span>− {brl(quote.discountCents)}</span></div>}
          <div className="row total"><span>Total</span><span>{brl(quote.amountCents)}</span></div>
          {quote.maxInstallments > 1 && <small className="muted">Pix ou cartão em até {quote.maxInstallments}x.</small>}
        </div>
      )}
      <form className="inline" onSubmit={applyPromo}>
        <input aria-label="Cupom de desconto" placeholder="Cupom de desconto" value={promo} maxLength={32} onChange={e => setPromo(e.target.value.toUpperCase())} />
        <button className="btn quiet" disabled={!promo || q.busy}>Aplicar</button>
      </form>
      <ErrorBox error={q.error} />
      {ts.el}
      {!ts.ready && !ts.failed && <small className="muted">Aguarde a verificação anti-robô acima para liberar o pagamento.</small>}
      {ts.failed && <p className="alert">Não carregou a verificação anti-robô. Recarregue a página.</p>}
      <button className="btn primary block" disabled={buy.busy || !quote || (!gift && has) || !ts.ready} onClick={pay}>{buy.busy ? 'Abrindo pagamento…' : 'Ir para o pagamento'}</button>
      <small className="muted">Pagamento processado pelo Asaas. CPF e dados de pagamento são pedidos lá, não aqui.</small>
      <ErrorBox error={buy.error} />
    </section>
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
  return (
    <section className="card narrow stack center">
      {!p && !err && <Loading label="Conferindo pagamento…" />}
      {p?.status === 'CONFIRMED' && <>
        <Badge tone="ok">Pagamento confirmado</Badge>
        <h1 className="h2">{p.kind === 'GIFT' ? 'Presente pronto!' : 'Bem-vindo ao Clube!'}</h1>
        <p>{p.kind === 'GIFT' ? 'O código de ativação está em Minhas compras e no seu e-mail.' : 'Seus cupons já estão liberados.'}</p>
        <a className="btn primary block" href={p.kind === 'GIFT' ? '#/conta/compras' : '#/conta'}>{p.kind === 'GIFT' ? 'Ver código do presente' : 'Ver meus cupons'}</a>
      </>}
      {(p?.status === 'PENDING' || p?.status === 'CREATED') && <>
        <h1 className="h2">Aguardando confirmação</h1>
        <p className="muted">Pix costuma confirmar em segundos; cartão pode levar alguns minutos. Pode fechar esta tela: avisamos por e-mail.</p>
      </>}
      {p && ['EXPIRED', 'CANCELLED', 'FAILED'].includes(p.status) && <>
        <h1 className="h2">Pagamento não concluído</h1>
        <p className="muted">Nenhuma cobrança foi feita. Você pode tentar de novo.</p>
        <a className="btn primary block" href="#/">Voltar</a>
      </>}
      {p?.status === 'REVIEW' && <p className="alert">Recebemos seu pagamento e ele está em análise. Entraremos em contato por e-mail.</p>}
      <ErrorBox error={err} />
    </section>
  );
}

import { useEffect, useState } from 'react';
import { ApiFail, api, get, post } from '../api';
import { SupportLink } from '../support';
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
          <p className="ux-step">1 de 3 · Sua conta</p>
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
  const [priced, setPriced] = useState<{ editionId: string; code: string; originalCents: number; discountCents: number; amountCents: number; maxInstallments: number } | null>(null);
  const quote = priced?.editionId === editionId && priced.code === promo.trim() ? priced : null;
  const q = useAction();
  const buy = useAction();
  const cfg = useLoad(() => get<{ turnstileSiteKey: string | null }>('/api/public/config'));
  const ts = useTurnstile(cfg.data?.turnstileSiteKey);
  const refreshQuote = (code: string) => {
    setPriced(null);
    void q.run(async () => {
      const value = await post<{ originalCents: number; discountCents: number; amountCents: number; maxInstallments: number }>('/api/purchases/quote', { editionId, promoCode: code || undefined });
      setPriced({ ...value, editionId, code });
    });
  };
  useEffect(() => {
    setPromo('');
    if (edition?.onSale && me.termsAccepted) refreshQuote('');
  }, [edition?.onSale, editionId, me.termsAccepted]);  

  if (!me.termsAccepted) return <TermsGate me={me} onDone={reloadMe} />;
  if (cities.loading) return <CrApp><Head title="Escolha seu plano" back="#/" /><CrLoading /></CrApp>;
  if (cities.error) return <CrApp><Head title="Sua compra" back="#/" /><div className="cr-scroll"><CrError error={cities.error} onRetry={cities.reload} /></div></CrApp>;
  if (!edition) return <CrApp><Head title="Sua compra" back="#/" /><div className="cr-scroll"><CrError error="Edição não encontrada." /><a className="cr-link" href="#/">Voltar às ofertas</a></div></CrApp>;
  // Cortesia limitada (cupons escolhidos ou prazo próprio) não impede comprar: a compra libera tudo.
  const has = me.entitlements.some(e => e.status !== 'REVOKED' && !cortesiaLimitada(e) && e.edition === edition.name && e.city === edition.city);
  const applyPromo = (e: React.FormEvent) => { e.preventDefault(); if (!q.busy && !buy.busy) refreshQuote(promo.trim()); };
  const pay = async () => {
    if (!quote || q.busy || buy.busy || cfg.loading || cfg.error || !edition.onSale || !ts.ready) return;
    const r = await buy.run(async () => {
      try { return await post<{ checkoutUrl: string; purchaseId: string }>('/api/purchases', { editionId, kind: gift ? 'GIFT' : 'SELF', promoCode: quote.code || undefined, expected: { amountCents: quote.amountCents, maxInstallments: quote.maxInstallments }, turnstileToken: ts.token }); }
      catch (e) { if (e instanceof ApiFail && e.code === 'QUOTE_CHANGED') setPriced(null); throw e; }
    });
    ts.reset();
    if (r) window.location.href = r.checkoutUrl;
  };
  return (
    <CrApp>
      <Head title={gift ? 'Dar de presente' : 'Revise sua compra'} back="#/" lifted />
      <div className="cr-scroll lift">
        <p className="ux-step" aria-label="Etapa 2 de 3">2 de 3 · Revise sua compra</p>
        <section className="cr-price" aria-live="polite">
          <div><Tag tone="sol">{gift ? 'Presente' : 'Plano único'}</Tag></div>
          <h2 className="cr-title">{edition.name}</h2>
          <p className="cr-caption cr-muted" style={{ margin: 0 }}>{edition.city}. Vale de {date(edition.validFrom)} até {date(edition.validUntil - 1)}.</p>
          {quote ? <>
            {quote.discountCents > 0 && <p className="cr-caption" style={{ margin: 0 }}><s className="cr-muted">{brl(quote.originalCents)}</s> <Tag tone="ok">Cupom − {brl(quote.discountCents)}</Tag></p>}
            <span className="v">{brl(quote.amountCents)}</span>
          </> : <span className="v">{brl(edition.priceCents)}</span>}
          <p className="cr-caption cr-muted" style={{ margin: 0 }}>Compra única, sem renovação automática.</p>
          {edition.validFrom > me.now && <p className="cr-alert" style={{ margin: 0 }}>Pré-venda: os benefícios estarão disponíveis a partir de {date(edition.validFrom)}.</p>}
          <p className="cr-caption cr-muted" style={{ margin: 0 }}>{gift ? 'Você recebe um código de ativação por e-mail para entregar a quem quiser.' : 'O acesso é liberado assim que o pagamento for confirmado.'}</p>
        </section>
        {!gift && has && <p className="cr-alert">Você já tem acesso a esta edição. <a className="cr-link" href="#/conta">Ver meus cupons</a></p>}
        <div className="cr-list">
          <div className="cr-row"><Icon name="ticket" /><div className="grow">Benefícios conforme o limite de usos de cada cupom</div></div>
          <div className="cr-row"><Icon name="card" /><div className="grow">Pix ou cartão{quote && quote.maxInstallments > 1 ? ` em até ${quote.maxInstallments}x` : ''}</div></div>
          <div className="cr-row"><Icon name="shield" /><div className="grow">Arrependeu? Cancele em até 7 dias</div></div>
        </div>
        <form className="cr-search" onSubmit={applyPromo} style={{ boxShadow: 'none' }}>
          <Icon name="percent" size={18} />
          <input aria-label="Cupom de desconto" placeholder="Tem cupom de desconto?" value={promo} maxLength={32} disabled={q.busy || buy.busy} onChange={e => { setPromo(e.target.value.toUpperCase()); setPriced(null); q.setError(null); }} />
          <button className="cidade" style={{ minHeight: 40 }} disabled={q.busy || buy.busy || !edition.onSale}>{q.busy ? 'Conferindo…' : 'Aplicar'}</button>
        </form>
        {promo && <button type="button" className="cr-link" disabled={q.busy || buy.busy} onClick={() => { setPromo(''); refreshQuote(''); }}>Remover cupom</button>}
        {!quote && !q.busy && !q.error && <p className="cr-caption cr-muted" role="status">Confira o valor antes de continuar. Toque em Aplicar para atualizar.</p>}
        <CrError error={q.error} onRetry={() => refreshQuote(promo.trim())} />
        <CrError error={cfg.error} onRetry={cfg.reload} />
        {ts.el}
        {!ts.ready && !ts.failed && <small className="cr-caption cr-muted" style={{ textAlign: 'center' }}>Aguarde a verificação anti-robô acima para liberar o pagamento.</small>}
        {ts.failed && <CrError error="Não foi possível verificar a segurança. Tente novamente." onRetry={ts.retry} />}
        <button className="cr-btn cr-btn-primary cr-btn-block" disabled={buy.busy || q.busy || !quote || (!gift && has) || !edition.onSale || cfg.loading || !!cfg.error || !ts.ready} onClick={pay}>{buy.busy ? 'Abrindo pagamento…' : 'Ir para o pagamento'}</button>
        <CrError error={buy.error} />
        {buy.error && <><a className="cr-link" href="#/conta/compras">Conferir compras e pagamentos</a><SupportLink /></>}
        <p className="cr-note">Pagamento processado pelo Asaas. CPF e dados de pagamento são pedidos lá, não aqui.</p>
      </div>
    </CrApp>
  );
}

/** Retorno do checkout: acompanha a confirmação (webhook + conciliação). */
export function CompraStatus({ id }: { id: string }) {
  const [p, setP] = useState<{ status: string; kind: string } | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    let stop = false, n = 0, timer: ReturnType<typeof setTimeout>;
    let abort: AbortController | undefined;
    setPaused(false); setErr(null);
    const tick = async () => {
      const request = new AbortController(); abort = request;
      const deadline = setTimeout(() => request.abort(), 12000);
      try {
        const r = await api<{ status: string; kind: string }>('GET', `/api/purchases/${id}`, undefined, request.signal);
        if (stop) return;
        setP(r); setErr(null);
        if (r.status !== 'PENDING' && r.status !== 'CREATED') return;
      } catch (e) {
        if (stop) return;
        setErr(e);
        if (e instanceof ApiFail && [401, 403, 404].includes(e.status)) { setPaused(true); return; }
      } finally { clearTimeout(deadline); }
      if (!stop && ++n < 60) timer = setTimeout(tick, n < 10 ? 3000 : 10000);
      else if (!stop) setPaused(true);
    };
    void tick();
    return () => { stop = true; abort?.abort(); clearTimeout(timer); };
  }, [id, attempt]);
  const ok = p?.status === 'CONFIRMED';
  return (
    <CrApp>
      <Head title="Pagamento" close="#/conta" />
      <div className="cr-scroll cr-center" style={{ paddingTop: 40 }}>
        <p className="ux-step">3 de 3 · Pagamento</p>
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
          <p className="cr-muted" style={{ margin: 0 }}>Confira o status em Compras e pagamentos antes de tentar novamente. Se houve cobrança, procure o suporte do clube.</p>
          <a className="cr-btn cr-btn-primary cr-btn-block" href="#/">Voltar</a>
        </>}
        {p?.status === 'REVIEW' && <p className="cr-alert">Recebemos seu pagamento e ele está em análise. Entraremos em contato por e-mail.</p>}
        {p?.status === 'DISPUTED' && <p role="status" className="cr-alert">Pagamento em contestação. Confira sua compra e fale com o clube antes de pagar novamente.</p>}
        {p?.status === 'REFUNDED' && <p role="status" className="cr-alert">Compra reembolsada. Confira os detalhes na sua conta.</p>}
        {!!err && <p role="status" className="cr-alert">Não conseguimos consultar o pagamento agora. {paused ? 'Confira novamente quando quiser.' : 'Vamos tentar novamente. Não pague outra vez.'}</p>}
        {paused && !err && <p role="status" className="cr-caption cr-muted">A consulta automática foi pausada. Consulte novamente quando quiser.</p>}
        {(paused || !!err) && <button className="cr-btn cr-btn-quiet" onClick={() => setAttempt(n => n + 1)}>Consultar novamente</button>}
        {!ok && <a className="cr-link" href="#/conta/compras">Ver compras e pagamentos</a>}
        {!ok && <SupportLink />}
      </div>
    </CrApp>
  );
}

/** Cortesia que não é o acesso completo da campanha toda (mesma regra do servidor). */
export const cortesiaLimitada = (e: Me['entitlements'][number]) => e.source === 'COURTESY' && (e.scope === 'OFFERS' || !!e.courtesy_until);

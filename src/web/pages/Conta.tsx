import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { get, post } from '../api';
import { Badge, brl, date, dateTime, ErrorBox, Field, go, Loading, Tabs, useAction, useLoad } from '../ui';
import { TermsGate, type Me } from './Comprar';

type Offer = {
  id: string; title: string; benefit: string; when: string; availableNow: boolean; remaining: number; usage_limit: number; partner: string; partner_description: string | null;
  instagram: string | null; category: string; min_people: number | null; eligible_items: string | null; excluded_items: string | null; rules_text: string | null; ref_value_cents: number | null;
  locations: Array<{ name: string; address: string; district: string | null; hours: string | null; phone: string | null }>;
};
type Receipt = { receiptCode: string; at: number; offerTitle: string; partner: string; location: string; useNumber: number; usageLimit: number };

export function Conta({ me, tab, reloadMe }: { me: Me; tab?: string; reloadMe: () => void }) {
  if (!me.termsAccepted) return <TermsGate me={me} onDone={reloadMe} />;
  const active = me.entitlements.find(e => e.status === 'ACTIVE' && e.valid_from <= me.now && me.now < e.valid_until);
  // Comprou uma edição que ainda não começou: o acesso já é dele, só passa a valer na data da edição (definida no painel).
  const upcoming = active ? undefined : me.entitlements.filter(e => e.status === 'ACTIVE' && e.valid_from > me.now).sort((a, b) => a.valid_from - b.valid_from)[0];
  const t = (tab ?? (active || upcoming ? 'cupons' : 'compras')) as 'cupons' | 'uso' | 'compras' | 'presente';
  return (
    <>
      <div className="row wrap">
        <div><p className="muted">Olá{me.user.name ? `, ${me.user.name.split(' ')[0]}` : ''}!</p>
          {active ? <p><Badge tone="ok">Acesso ativo</Badge> {active.edition} · {active.city} · até {date(active.valid_until - 1)}</p>
            : upcoming ? <p><Badge tone="ok">Acesso garantido</Badge> {upcoming.edition} · {upcoming.city} · começa em {date(upcoming.valid_from)}</p>
            : me.entitlements.some(e => e.status === 'SUSPENDED') ? <p><Badge tone="bad">Acesso suspenso</Badge> Fale com o suporte do clube.</p>
              : <p><Badge>Sem acesso ativo</Badge> <a href="#/">Assinar</a> ou ative um presente.</p>}
        </div>
      </div>
      <Tabs value={t} onChange={v => go(`/conta/${v}`)} items={[['cupons', 'Cupons'], ['uso', 'Meu uso'], ['compras', 'Compras'], ['presente', 'Ativar presente']]} />
      {t === 'cupons' && (active ? <Cupons citySlug={active.city_slug} />
        : upcoming ? <p className="alert">Sua assinatura está confirmada. Os cupons ficam disponíveis a partir de {date(upcoming.valid_from)}. <a href="#/">Ver parceiros</a></p>
        : <p className="alert">Assine para ver e usar os cupons. <a href="#/">Ver planos</a></p>)}
      {t === 'uso' && <Uso />}
      {t === 'compras' && <Compras />}
      {t === 'presente' && <Presente onDone={() => { reloadMe(); go('/conta/cupons'); }} />}
    </>
  );
}

function Cupons({ citySlug }: { citySlug: string }) {
  const l = useLoad(() => get<{ city: string; offers: Offer[] }>(`/api/offers?city=${citySlug}`), [citySlug]);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const [open, setOpen] = useState<Offer | null>(null);
  const offers = l.data?.offers ?? [];
  const cats = useMemo(() => [...new Set(offers.map(o => o.category))], [offers]);
  const shown = offers.filter(o => (!cat || o.category === cat) && (!q || `${o.title} ${o.partner}`.toLowerCase().includes(q.toLowerCase())));
  if (l.loading && !l.data) return <Loading />;
  if (l.error) return <ErrorBox error={l.error} onRetry={l.reload} />;
  if (open) return <Detalhe offer={open} onBack={() => { setOpen(null); l.reload(); }} />;
  return (
    <>
      <input className="search" type="search" placeholder="Buscar parceiro ou benefício" value={q} onChange={e => setQ(e.target.value)} />
      <div className="chips"><button className={`chip${!cat ? ' on' : ''}`} onClick={() => setCat(null)}>Todos</button>{cats.map(c => <button key={c} className={`chip${cat === c ? ' on' : ''}`} onClick={() => setCat(c)}>{c}</button>)}</div>
      <div className="list">
        {shown.map(o => (
          <button key={o.id} className="offer" onClick={() => setOpen(o)} disabled={o.remaining === 0}>
            <div className="grow"><b>{o.partner}</b><span>{o.title}</span><small className="muted">{o.benefit} · {o.when}</small></div>
            {o.remaining === 0 ? <Badge>Usado</Badge> : o.availableNow ? <Badge tone="ok">Disponível</Badge> : <Badge>Fora do horário</Badge>}
          </button>
        ))}
        {!shown.length && <p className="muted">Nenhum benefício encontrado.</p>}
      </div>
    </>
  );
}

function Detalhe({ offer: o, onBack }: { offer: Offer; onBack: () => void }) {
  const [coupon, setCoupon] = useState<{ challengeId: string; qr: string; shortCode: string; expiresAt: number } | null>(null);
  const a = useAction();
  const gen = () => a.run(async () => setCoupon(await post(`/api/offers/${o.id}/challenge`)));
  if (coupon) return <Cupom coupon={coupon} offer={o} onClose={onBack} onRenew={gen} />;
  return (
    <section className="card stack">
      <button className="link" onClick={onBack}>← Voltar</button>
      <Badge tone="member">{o.category}</Badge>
      <h2 className="h2">{o.title}</h2>
      <p><b>{o.partner}</b>{o.partner_description ? ` · ${o.partner_description}` : ''}</p>
      <dl className="rules">
        <dt>Benefício</dt><dd>{o.benefit}</dd>
        <dt>Quando vale</dt><dd>{o.when}</dd>
        {o.min_people && <><dt>Mínimo de pessoas</dt><dd>{o.min_people}</dd></>}
        {o.eligible_items && <><dt>Vale para</dt><dd>{o.eligible_items}</dd></>}
        {o.excluded_items && <><dt>Não vale para</dt><dd>{o.excluded_items}</dd></>}
        <dt>Usos nesta edição</dt><dd>{o.usage_limit - o.remaining} de {o.usage_limit}</dd>
        {o.rules_text && <><dt>Regras</dt><dd className="pre">{o.rules_text}</dd></>}
        <dt>Onde</dt><dd>{o.locations.map((l, i) => <div key={i}>{l.name}: {l.address}{l.district ? `, ${l.district}` : ''}{l.hours ? ` · ${l.hours}` : ''}</div>)}</dd>
      </dl>
      {o.instagram && <a href={`https://instagram.com/${o.instagram.replace(/^@/, '')}`} target="_blank" rel="noreferrer">{o.instagram}</a>}
      <button className="btn primary block" disabled={a.busy || o.remaining === 0 || !o.availableNow} onClick={gen}>
        {o.remaining === 0 ? 'Já utilizado' : !o.availableNow ? 'Disponível só nos dias e horários acima' : 'Usar agora no balcão'}
      </button>
      <small className="muted">Gere o cupom só quando estiver no estabelecimento. Ele vale por 5 minutos.</small>
      <ErrorBox error={a.error} />
    </section>
  );
}

function Cupom({ coupon, offer, onClose, onRenew }: { coupon: { challengeId: string; qr: string; shortCode: string; expiresAt: number }; offer: Offer; onClose: () => void; onRenew: () => void }) {
  const [svg, setSvg] = useState('');
  const [left, setLeft] = useState(Math.max(0, coupon.expiresAt - Date.now()));
  const [status, setStatus] = useState<{ status: string; receipt: Receipt | null }>({ status: 'ISSUED', receipt: null });
  useEffect(() => { void QRCode.toString(coupon.qr, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }).then(setSvg); }, [coupon.qr]);
  useEffect(() => {
    const t = setInterval(() => setLeft(Math.max(0, coupon.expiresAt - Date.now())), 1000);
    let stop = false;
    const poll = async () => {
      if (stop) return;
      try { const s = await get<{ status: string; receipt: Receipt | null }>(`/api/challenges/${coupon.challengeId}`); setStatus(s); if (s.status !== 'ISSUED') return; } catch { /* tenta de novo */ }
      setTimeout(poll, 2500);
    };
    void poll();
    return () => { stop = true; clearInterval(t); };
  }, [coupon]);
  if (status.status === 'USED' && status.receipt) {
    const r = status.receipt;
    return (
      <section className="card stack center receipt">
        <Badge tone="ok">Cupom utilizado</Badge>
        <h2 className="h2">{r.offerTitle}</h2>
        <p>{r.partner} · {r.location}</p>
        <p className="code">{r.receiptCode}</p>
        <small className="muted">{dateTime(r.at)} · uso {r.useNumber} de {r.usageLimit}</small>
        <button className="btn primary block" onClick={onClose}>Concluir</button>
      </section>
    );
  }
  const expired = left === 0 || status.status === 'EXPIRED' || status.status === 'INVALIDATED';
  const mm = String(Math.floor(left / 60000)).padStart(2, '0'), ss = String(Math.floor(left / 1000) % 60).padStart(2, '0');
  return (
    <section className="card stack center coupon">
      <p className="muted">Mostre ao atendente</p>
      <h2 className="h2">{offer.partner}</h2>
      <p>{offer.title}</p>
      {expired ? <p className="alert">Cupom expirado. Gere outro quando estiver no balcão.</p> : <>
        <div className="qr" aria-label="QR code do cupom" dangerouslySetInnerHTML={{ __html: svg }} />
        <p className="muted">ou informe o código</p>
        <p className="code" aria-label="Código do cupom">{coupon.shortCode.split('').join(' ')}</p>
        <p className="timer" role="timer">Expira em {mm}:{ss}</p>
      </>}
      {expired ? <button className="btn primary block" onClick={onRenew}>Gerar novo cupom</button> : null}
      <button className="link" onClick={onClose}>Cancelar</button>
    </section>
  );
}

function Uso() {
  const l = useLoad(() => get<{ redemptions: Array<{ id: string; receiptCode: string; at: number; reversed: boolean; title: string; partner: string; location: string }>; estimatedSavingsCents: number }>('/api/redemptions'));
  if (l.loading) return <Loading />;
  if (l.error) return <ErrorBox error={l.error} onRetry={l.reload} />;
  return (
    <>
      {l.data!.estimatedSavingsCents > 0 && <div className="card"><span className="muted">Economia estimada</span><strong className="price">{brl(l.data!.estimatedSavingsCents)}</strong></div>}
      <div className="list">
        {l.data!.redemptions.map(r => (
          <div key={r.id} className="item"><div className="grow"><b>{r.partner}</b><span>{r.title}</span><small className="muted">{dateTime(r.at)} · {r.location} · {r.receiptCode}</small></div>{r.reversed && <Badge tone="bad">Estornado</Badge>}</div>
        ))}
        {!l.data!.redemptions.length && <p className="muted">Você ainda não usou nenhum cupom.</p>}
      </div>
    </>
  );
}

const STATUS: Record<string, [string, 'ok' | 'bad' | 'neutral' | 'deal']> = {
  PENDING: ['Aguardando pagamento', 'deal'], CONFIRMED: ['Confirmada', 'ok'], EXPIRED: ['Expirada', 'neutral'], CANCELLED: ['Cancelada', 'neutral'],
  FAILED: ['Falhou', 'bad'], REFUNDED: ['Reembolsada', 'neutral'], REVIEW: ['Em análise', 'deal'],
};
function Compras() {
  const l = useLoad(() => get<{ purchases: Array<{ id: string; kind: string; status: string; amount_cents: number; created_at: number; confirmed_at: number | null; checkout_url: string | null; cancel_requested_at: number | null; edition: string; giftCode: string | null; gift_status: string | null }> }>('/api/purchases'));
  const [cancel, setCancel] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const a = useAction();
  if (l.loading) return <Loading />;
  if (l.error) return <ErrorBox error={l.error} onRetry={l.reload} />;
  const doCancel = async (id: string) => {
    const r = await a.run(() => post<{ status: string }>(`/api/purchases/${id}/cancel`, { reason }));
    if (r) { setCancel(null); setReason(''); l.reload(); a.setError(r.status === 'EM_ANALISE' ? 'Pedido enviado para análise. Responderemos por e-mail.' : null); }
  };
  return (
    <div className="list">
      <ErrorBox error={a.error} />
      {l.data!.purchases.map(p => {
        const [label, tone] = STATUS[p.status] ?? [p.status, 'neutral'];
        return (
          <div key={p.id} className="item column">
            <div className="row"><b>{p.edition}{p.kind === 'GIFT' ? ' (presente)' : ''}</b><Badge tone={tone}>{label}</Badge></div>
            <small className="muted">{dateTime(p.created_at)} · {brl(p.amount_cents)}</small>
            {p.giftCode && <p>Código do presente: <span className="code small">{p.giftCode}</span></p>}
            {p.gift_status === 'REDEEMED' && <small className="muted">Presente já ativado.</small>}
            {p.checkout_url && <a className="btn quiet" href={p.checkout_url}>Concluir pagamento</a>}
            {p.status === 'CONFIRMED' && !p.cancel_requested_at && (cancel === p.id ? (
              <div className="stack">
                <Field label="Motivo do cancelamento"><input value={reason} maxLength={500} onChange={e => setReason(e.target.value)} /></Field>
                <button className="btn quiet" disabled={reason.trim().length < 3 || a.busy} onClick={() => doCancel(p.id)}>Confirmar cancelamento</button>
              </div>
            ) : <button className="link" onClick={() => setCancel(p.id)}>Cancelar compra</button>)}
            {p.cancel_requested_at && p.status === 'CONFIRMED' && <small className="muted">Cancelamento solicitado em {date(p.cancel_requested_at)}.</small>}
          </div>
        );
      })}
      {!l.data!.purchases.length && <p className="muted">Nenhuma compra ainda.</p>}
    </div>
  );
}

function Presente({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState('');
  const a = useAction();
  const submit = async (e: React.FormEvent) => { e.preventDefault(); if (await a.run(() => post('/api/gifts/redeem', { code }))) onDone(); };
  return (
    <form className="card stack narrow" onSubmit={submit}>
      <h2 className="h2">Ativar presente</h2>
      <Field label="Código recebido" help="Formato ROLE-XXXX-XXXX"><input value={code} maxLength={32} autoCapitalize="characters" onChange={e => setCode(e.target.value.toUpperCase())} /></Field>
      <button className="btn primary block" disabled={code.length < 8 || a.busy}>Ativar</button>
      <ErrorBox error={a.error} />
    </form>
  );
}

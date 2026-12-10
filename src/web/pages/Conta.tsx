import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { get, post } from '../api';
import { brl, date, dateTime, go, useAction, useLoad } from '../ui';
import { BottomNav, CrApp, CrError, CrLoading, Foot, Head, Tag, Thumb, benefitTag, initials, type NavTab } from '../cliente';
import { Icon, categoryIcon } from '../icons';
import { TermsGate, type Me } from './Comprar';

type Offer = {
  id: string; title: string; type: string; value: number | null; benefit: string; when: string; availableNow: boolean; remaining: number; usage_limit: number; partner: string; partner_description: string | null;
  instagram: string | null; category: string; min_people: number | null; eligible_items: string | null; excluded_items: string | null; rules_text: string | null; ref_value_cents: number | null;
  locations: Array<{ name: string; address: string; district: string | null; hours: string | null; phone: string | null }>;
};
type Receipt = { receiptCode: string; at: number; offerTitle: string; partner: string; location: string; useNumber: number; usageLimit: number };
type Ent = Me['entitlements'][number];

/** Área do assinante (jornada 2.x): Início/catálogo, Compras, Histórico e Conta, com navegação inferior. */
export function Conta({ me, tab, reloadMe, logout }: { me: Me; tab?: string; reloadMe: () => void; logout: () => void }) {
  if (!me.termsAccepted) return <TermsGate me={me} onDone={reloadMe} />;
  const active = me.entitlements.find(e => e.status === 'ACTIVE' && e.valid_from <= me.now && me.now < e.valid_until);
  // Comprou uma edição que ainda não começou: o acesso já é dele, só passa a valer na data da edição (definida no painel).
  const upcoming = active ? undefined : me.entitlements.filter(e => e.status === 'ACTIVE' && e.valid_from > me.now).sort((a, b) => a.valid_from - b.valid_from)[0];
  const suspended = !active && !upcoming && me.entitlements.some(e => e.status === 'SUSPENDED');
  const t = tab === 'compras' || tab === 'uso' || tab === 'perfil' || tab === 'presente' ? tab : 'inicio';
  const on: NavTab = t === 'presente' ? 'perfil' : t;
  const first = me.user.name?.split(' ')[0];
  return (
    <CrApp nav={<BottomNav on={on} />}>
      {t === 'inicio' && <Inicio me={me} first={first} active={active} upcoming={upcoming} suspended={suspended} />}
      {t === 'compras' && <><Head title="Compras" /><div className="cr-scroll lift"><Compras /></div></>}
      {t === 'uso' && <Uso />}
      {t === 'perfil' && <Perfil me={me} plan={active ?? upcoming} logout={logout} />}
      {t === 'presente' && <><Head title="Ativar presente" back="#/conta/perfil" /><div className="cr-scroll"><Presente onDone={() => { reloadMe(); go('/conta'); }} /></div></>}
    </CrApp>
  );
}

function Inicio({ me, first, active, upcoming, suspended }: { me: Me; first?: string; active?: Ent; upcoming?: Ent; suspended: boolean }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Offer | null>(null);
  const [nonce, setNonce] = useState(0);
  if (open) return <Detalhe offer={open} onBack={() => { setOpen(null); setNonce(n => n + 1); }} />;
  const city = (active ?? upcoming ?? me.entitlements[0])?.city;
  return (
    <>
      <Head>
        <div className="cr-topbar">
          <div style={{ flex: 1, minWidth: 0 }}>
            {city && <div className="cr-caption" style={{ display: 'flex', gap: 4, alignItems: 'center' }}><Icon name="pin" size={14} /> {city}</div>}
            <h1 className="cr-display" style={{ fontSize: 22, lineHeight: '28px' }}>Bora pro <span className="cr-marker" style={{ fontSize: 24 }}>rolê</span>{first ? `, ${first}` : ''}?</h1>
          </div>
        </div>
        {active && <label className="cr-search"><Icon name="search" size={18} /><input type="search" aria-label="Buscar parceiro ou benefício" placeholder="Buscar parceiro ou benefício" value={q} onChange={e => setQ(e.target.value)} /></label>}
      </Head>
      <div className="cr-scroll">
        {active ? <Catalogo citySlug={active.city_slug} q={q} onOpen={setOpen} until={active.valid_until} edition={active.edition} key={nonce} />
          : upcoming ? <>
            <div className="cr-feature"><Icon name="star" size={24} /><div style={{ flex: 1 }}><div className="k"><Tag tone="ok">Acesso garantido</Tag></div><div className="v" style={{ marginTop: 6 }}>{upcoming.edition} · {upcoming.city} · começa em {date(upcoming.valid_from)}</div></div></div>
            <p className="cr-alert">Sua assinatura está confirmada. Os cupons ficam disponíveis a partir de {date(upcoming.valid_from)}. <a className="cr-link" href="#/">Ver parceiros</a></p>
          </>
          : suspended ? <div className="cr-card cr-pad cr-stack"><div><Tag tone="bad">Acesso suspenso</Tag></div><p style={{ margin: 0 }}>Fale com o suporte do clube.</p></div>
          : <div className="cr-card cr-pad cr-stack">
            <div><Tag>Sem acesso ativo</Tag></div>
            <h2 className="cr-title">Assine para ver e usar os cupons</h2>
            <p className="cr-caption cr-muted" style={{ margin: 0 }}>Ou ative um presente que você recebeu.</p>
            <a className="cr-btn cr-btn-primary cr-btn-block" href="#/">Assinar</a>
            <a className="cr-btn cr-btn-quiet cr-btn-block" href="#/conta/presente"><Icon name="gift" size={18} /> Ativar presente</a>
          </div>}
      </div>
    </>
  );
}

function Catalogo({ citySlug, q, onOpen, until, edition }: { citySlug: string; q: string; onOpen: (o: Offer) => void; until: number; edition: string }) {
  const l = useLoad(() => get<{ city: string; offers: Offer[] }>(`/api/offers?city=${citySlug}`), [citySlug]);
  const [cat, setCat] = useState<string | null>(null);
  const offers = l.data?.offers ?? [];
  const cats = useMemo(() => [...new Set(offers.map(o => o.category))], [offers]);
  const shown = offers.filter(o => (!cat || o.category === cat) && (!q || `${o.title} ${o.partner}`.toLowerCase().includes(q.toLowerCase())));
  const now = offers.filter(o => o.availableNow && o.remaining > 0).length;
  if (l.loading && !l.data) return <CrLoading />;
  if (l.error) return <CrError error={l.error} onRetry={l.reload} />;
  return (
    <>
      <div className="cr-cats" role="group" aria-label="Categorias">
        <button className={`cr-cat${!cat ? ' on' : ''}`} onClick={() => setCat(null)}><span className="tile"><Icon name="percent" size={24} /></span><span>Todos</span></button>
        {cats.map(c => <button key={c} className={`cr-cat${cat === c ? ' on' : ''}`} onClick={() => setCat(c)}><span className="tile"><Icon name={categoryIcon(c)} size={24} /></span><span>{c}</span></button>)}
      </div>
      <div className="cr-feature">
        <Icon name="star" size={24} />
        <div style={{ flex: 1 }}><div className="k">{edition} · até {date(until - 1)}</div><div className="v">{now ? `${now} ${now === 1 ? 'benefício disponível' : 'benefícios disponíveis'} agora` : `${offers.length} benefícios na sua assinatura`}</div></div>
      </div>
      <div className="cr-sec"><h2>Benefícios</h2><span className="cr-caption cr-muted">{shown.length} de {offers.length}</span></div>
      <div className="cr-stack">
        {shown.map(o => (
          <button key={o.id} className="cr-card cr-offer" onClick={() => onOpen(o)} disabled={o.remaining === 0}>
            <Thumb name={o.partner} />
            <span className="body">
              <span className="tags">
                <Tag tone="deal">{benefitTag(o.type, o.value)}</Tag>
                {o.remaining === 0 ? <Tag>Usado</Tag> : o.availableNow ? <Tag tone="ok">Disponível</Tag> : <Tag>Fora do horário</Tag>}
              </span>
              <span className="name">{o.partner}</span>
              <span className="meta"><span>{o.title}{o.locations[0]?.district ? ` · ${o.locations[0].district}` : ''}</span></span>
            </span>
            <span className="go" aria-hidden="true"><Icon name="right" size={18} /></span>
          </button>
        ))}
        {!shown.length && <p className="cr-muted" style={{ textAlign: 'center' }}>Nenhum benefício encontrado.</p>}
      </div>
    </>
  );
}

function Detalhe({ offer: o, onBack }: { offer: Offer; onBack: () => void }) {
  const [coupon, setCoupon] = useState<{ challengeId: string; qr: string; shortCode: string; expiresAt: number } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const a = useAction();
  const gen = () => a.run(async () => { setCoupon(await post(`/api/offers/${o.id}/challenge`)); setConfirm(false); });
  if (coupon) return <Cupom coupon={coupon} offer={o} onClose={onBack} onRenew={gen} />;
  const loc = o.locations[0];
  return (
    <>
      <Head title="Oferta" back={onBack}>
        <div style={{ display: 'flex', gap: 14, alignItems: 'center', paddingBottom: 12 }}>
          <Thumb name={o.partner} size="lg" />
          <div style={{ minWidth: 0 }}>
            <h2 className="cr-title">{o.partner}</h2>
            <div className="cr-caption">{o.category}{loc?.district ? ` · ${loc.district}` : ''}</div>
          </div>
        </div>
      </Head>
      <div className="cr-scroll lift">
        <section className="cr-card cr-pad cr-stack">
          <div><Tag tone="member">Incluso na assinatura</Tag></div>
          <p className="cr-big">{benefitTag(o.type, o.value)}</p>
          <p style={{ margin: 0, fontWeight: 600 }}>{o.title}</p>
          <p className="cr-muted" style={{ margin: 0, fontSize: 14 }}>{o.benefit}{o.partner_description ? `. ${o.partner_description}` : ''}</p>
        </section>
        <div className="cr-sec"><h2>Regras desta oferta</h2></div>
        <div className="cr-list">
          <div className="cr-row"><Icon name="calendar" /><div className="grow"><span>Quando vale</span><span className="sub">{o.when}</span></div></div>
          {o.min_people && <div className="cr-row"><Icon name="users" /><div className="grow"><span>Mínimo de pessoas</span><span className="sub">{o.min_people}</span></div></div>}
          {o.eligible_items && <div className="cr-row"><Icon name="utensils" /><div className="grow"><span>Vale para</span><span className="sub">{o.eligible_items}</span></div></div>}
          {o.excluded_items && <div className="cr-row"><Icon name="x" /><div className="grow"><span>Não vale para</span><span className="sub">{o.excluded_items}</span></div></div>}
          <div className="cr-row"><Icon name="ticket" /><div className="grow"><span>Usos nesta edição</span><span className="sub">{o.usage_limit - o.remaining} de {o.usage_limit}</span></div></div>
          {o.rules_text && <div className="cr-row"><Icon name="info" /><div className="grow"><span>Regras</span><span className="sub" style={{ whiteSpace: 'pre-wrap' }}>{o.rules_text}</span></div></div>}
          {o.locations.map((l, i) => <div key={i} className="cr-row"><Icon name="pin" /><div className="grow"><span>{l.name}</span><span className="sub">{l.address}{l.district ? `, ${l.district}` : ''}{l.hours ? ` · ${l.hours}` : ''}</span></div></div>)}
        </div>
        {o.instagram && <a className="cr-link" href={`https://instagram.com/${o.instagram.replace(/^@/, '')}`} target="_blank" rel="noreferrer">{o.instagram}</a>}
        <button className="cr-btn cr-btn-primary cr-btn-block" disabled={a.busy || o.remaining === 0 || !o.availableNow} onClick={() => setConfirm(true)}>
          <Icon name="qr" size={18} />{o.remaining === 0 ? 'Já utilizado' : !o.availableNow ? 'Disponível só nos dias e horários acima' : 'Usar agora no balcão'}
        </button>
        <p className="cr-note">Gere o código só quando estiver no estabelecimento. Ele vale por 5 minutos.</p>
        <CrError error={a.error} />
      </div>
      {confirm && (
        <div className="cr-sheet-back" onClick={() => setConfirm(false)}>
          <div className="cr-sheet" role="dialog" aria-modal="true" aria-label={`Você está no ${o.partner}?`} onClick={e => e.stopPropagation()}>
            <h2 className="cr-title">Você está no {o.partner}?</h2>
            <p className="cr-muted" style={{ margin: 0, fontSize: 14 }}>Gere o código só quando for mostrar no balcão. Ele vale por poucos minutos e o uso só conta quando o parceiro confirmar.</p>
            <button className="cr-btn cr-btn-primary cr-btn-block" disabled={a.busy} onClick={gen}><Icon name="qr" size={18} />{a.busy ? 'Gerando…' : 'Estou aqui, gerar código'}</button>
            <button className="cr-link" onClick={() => setConfirm(false)}>Agora não</button>
          </div>
        </div>
      )}
    </>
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
      <>
        <Head title="Resgate" close={onClose} support />
        <div className="cr-scroll cr-center" style={{ paddingTop: 32 }}>
          <div className="cr-okmark"><Icon name="check" size={48} /></div>
          <h2 className="cr-title">Cupom utilizado</h2>
          <p className="cr-muted" style={{ margin: 0 }}>{r.partner} confirmou seu {r.offerTitle} em {dateTime(r.at)}. Bom rolê!</p>
          <div className="cr-card cr-pad" style={{ width: '100%', textAlign: 'left' }}>
            <div className="cr-kv"><span>Comprovante</span><b>{r.receiptCode}</b></div>
            <div className="cr-kv"><span>Local</span><b>{r.location}</b></div>
            <div className="cr-kv"><span>Uso</span><b>{r.useNumber} de {r.usageLimit}</b></div>
            <div className="cr-kv"><span>Status</span><Tag tone="ok">Resgatado</Tag></div>
          </div>
          <button className="cr-btn cr-btn-primary cr-btn-block" onClick={onClose}>Concluir</button>
        </div>
      </>
    );
  }
  const expired = left === 0 || status.status === 'EXPIRED' || status.status === 'INVALIDATED';
  const mm = String(Math.floor(left / 60000)).padStart(2, '0'), ss = String(Math.floor(left / 1000) % 60).padStart(2, '0');
  return (
    <>
      <Head title="Mostre ao atendente" close={onClose} support>
        <p style={{ margin: 0, fontSize: 14 }}>{offer.partner} · {offer.title}</p>
      </Head>
      <div className="cr-scroll">
        {expired ? <>
          <p className="cr-alert">Código expirado sem uso. Seu benefício continua intacto: gere outro quando estiver no balcão.</p>
          <button className="cr-btn cr-btn-primary cr-btn-block" onClick={onRenew}><Icon name="qr" size={18} />Gerar novo código</button>
        </> : <>
          <div className="cr-qr">
            <div className="code-svg" aria-label="QR code do cupom" role="img" dangerouslySetInnerHTML={{ __html: svg }} />
            <p className="cr-code" aria-label="Código do cupom">{coupon.shortCode.split('').join(' ')}</p>
            <span className="cr-caption cr-muted">Se o leitor falhar, o atendente digita o código</span>
          </div>
          <span className="cr-timer" role="timer"><Icon name="clock" size={16} /> Código válido por {mm}:{ss}</span>
        </>}
        <div className="cr-card cr-pad" style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <Icon name="shield" />
          <span className="cr-caption">Uso único. Depois de confirmado pelo parceiro, este código não vale de novo, mesmo em outro aparelho.</span>
        </div>
        <button className="cr-link" onClick={onClose}>Cancelar</button>
      </div>
    </>
  );
}

function Uso() {
  const l = useLoad(() => get<{ redemptions: Array<{ id: string; receiptCode: string; at: number; reversed: boolean; title: string; partner: string; location: string }>; estimatedSavingsCents: number }>('/api/redemptions'));
  const rs = l.data?.redemptions ?? [];
  return (
    <>
      <Head title="Histórico" />
      <div className="cr-scroll lift">
        {l.loading && <CrLoading />}
        <CrError error={l.error} onRetry={l.reload} />
        {l.data && <>
          <div className="cr-card cr-pad" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12 }}>
            <div><div className="cr-caption cr-muted">Resgates</div><div className="cr-big">{rs.filter(r => !r.reversed).length}</div></div>
            {l.data.estimatedSavingsCents > 0 && <div style={{ textAlign: 'right' }}><div className="cr-caption cr-muted">Economia estimada</div><div className="cr-title">{brl(l.data.estimatedSavingsCents)}</div></div>}
          </div>
          {rs.length ? <div className="cr-list">
            {rs.map(r => (
              <div key={r.id} className="cr-row">
                <Thumb name={r.partner} size="sm" />
                <div className="grow"><span>{r.partner}</span><span className="sub">{r.title} · {dateTime(r.at)} · {r.receiptCode}</span></div>
                {r.reversed ? <Tag tone="bad">Estornado</Tag> : <Tag tone="ok">Resgatado</Tag>}
              </div>
            ))}
          </div> : <p className="cr-muted" style={{ textAlign: 'center' }}>Você ainda não usou nenhum cupom.</p>}
        </>}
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
  const [failed, setFailed] = useState(false);
  const a = useAction();
  if (l.loading) return <CrLoading />;
  if (l.error) return <CrError error={l.error} onRetry={l.reload} />;
  const doCancel = async (id: string) => {
    const r = await a.run(() => post<{ status: string }>(`/api/purchases/${id}/cancel`, { reason }));
    if (r) { setCancel(null); setReason(''); l.reload(); a.setError(r.status === 'EM_ANALISE' ? 'Pedido enviado para análise. Responderemos por e-mail.' : null); }
  };
  const all = l.data!.purchases;
  // Tentativas que não viraram cobrança não poluem a lista: ficam atrás de um botão.
  const quiet = all.filter(p => ['FAILED', 'EXPIRED', 'CANCELLED'].includes(p.status));
  const list = failed ? all : all.filter(p => !quiet.includes(p));
  return (
    <div className="cr-stack">
      <CrError error={a.error} />
      {list.map(p => {
        const [label, tone] = STATUS[p.status] ?? [p.status, 'neutral'];
        return (
          <div key={p.id} className="cr-card cr-pad cr-stack">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}><b className="cr-title" style={{ fontSize: 16 }}>{p.edition}{p.kind === 'GIFT' ? ' (presente)' : ''}</b><Tag tone={tone}>{label}</Tag></div>
            <span className="cr-caption cr-muted">{dateTime(p.created_at)} · {brl(p.amount_cents)}</span>
            {p.giftCode && <p style={{ margin: 0 }}>Código do presente: <b className="cr-code" style={{ fontSize: 16 }}>{p.giftCode}</b></p>}
            {p.gift_status === 'REDEEMED' && <span className="cr-caption cr-muted">Presente já ativado.</span>}
            {p.checkout_url && <a className="cr-btn cr-btn-primary" href={p.checkout_url}>Concluir pagamento</a>}
            {p.status === 'CONFIRMED' && !p.cancel_requested_at && (cancel === p.id ? (
              <div className="cr-stack">
                <label className="cr-field"><span>Motivo do cancelamento</span><input value={reason} maxLength={500} onChange={e => setReason(e.target.value)} /></label>
                <button className="cr-btn cr-btn-quiet" disabled={reason.trim().length < 3 || a.busy} onClick={() => doCancel(p.id)}>Confirmar cancelamento</button>
              </div>
            ) : <button className="cr-link" style={{ alignSelf: 'flex-start', padding: 0, color: 'var(--ink-muted)' }} onClick={() => setCancel(p.id)}>Cancelar compra</button>)}
            {p.cancel_requested_at && p.status === 'CONFIRMED' && <span className="cr-caption cr-muted">Cancelamento solicitado em {date(p.cancel_requested_at)}.</span>}
          </div>
        );
      })}
      {quiet.length > 0 && !failed && <button className="cr-link" onClick={() => setFailed(true)}>Mostrar {quiet.length} {quiet.length === 1 ? 'tentativa não concluída' : 'tentativas não concluídas'}</button>}
      {!all.length && <p className="cr-muted" style={{ textAlign: 'center' }}>Nenhuma compra ainda. <a className="cr-link" href="#/">Ver planos</a></p>}
    </div>
  );
}

function Perfil({ me, plan, logout }: { me: Me; plan?: Ent; logout: () => void }) {
  const started = plan && plan.valid_from <= me.now;
  return (
    <>
      <Head title="Minha conta">
        <div style={{ display: 'flex', gap: 14, alignItems: 'center', paddingBottom: 8 }}>
          <div className="cr-thumb lg" style={{ borderRadius: '50%' }} aria-hidden="true">{initials(me.user.name || me.user.email)}</div>
          <div style={{ minWidth: 0 }}><h2 className="cr-title">{me.user.name || 'Assinante'}</h2><div className="cr-caption" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{me.user.email}</div></div>
        </div>
      </Head>
      <div className="cr-scroll">
        {plan ? (
          <section className="cr-plan">
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span className="k">Plano</span><Tag tone="onroxo">{started ? 'Ativo' : 'Garantido'}</Tag></div>
            <span className="n">Clube do <span className="cr-marker">Rolê</span></span>
            <span className="s">{plan.edition} · {plan.city} · {started ? `até ${date(plan.valid_until - 1)}` : `começa em ${date(plan.valid_from)}`}</span>
          </section>
        ) : (
          <section className="cr-plan"><span className="k">Plano</span><span className="n">Sem assinatura</span><a className="cr-btn cr-btn-primary" href="#/">Assinar</a></section>
        )}
        <div className="cr-list">
          <a className="cr-row" href="#/conta/compras"><Icon name="card" /><div className="grow">Compras e pagamentos</div><Icon name="right" className="ri" /></a>
          <a className="cr-row" href="#/conta/presente"><Icon name="gift" /><div className="grow">Ativar presente</div><Icon name="right" className="ri" /></a>
          {me.operatorLocations > 0 && <a className="cr-row" href="#/parceiro"><Icon name="scan" /><div className="grow">Validar cupom (parceiro)</div><Icon name="right" className="ri" /></a>}
          {me.admin && <a className="cr-row" href="#/admin"><Icon name="chart" /><div className="grow">Painel administrativo</div><Icon name="right" className="ri" /></a>}
          <a className="cr-row" href="#/termos"><Icon name="shield" /><div className="grow">Privacidade e termos</div><Icon name="right" className="ri" /></a>
          <button className="cr-row danger" onClick={logout}><Icon name="logout" /><div className="grow">Sair</div></button>
        </div>
        <Foot />
      </div>
    </>
  );
}

function Presente({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState('');
  const a = useAction();
  const submit = async (e: React.FormEvent) => { e.preventDefault(); if (await a.run(() => post('/api/gifts/redeem', { code }))) onDone(); };
  return (
    <form className="cr-card cr-pad cr-stack" onSubmit={submit}>
      <h2 className="cr-title">Ganhou um <span className="cr-marker" style={{ color: 'var(--laranja-ink)' }}>presente</span>?</h2>
      <label className="cr-field"><span>Código recebido</span><input value={code} maxLength={32} autoCapitalize="characters" placeholder="ROLE-XXXX-XXXX" onChange={e => setCode(e.target.value.toUpperCase())} /><small>Formato ROLE-XXXX-XXXX</small></label>
      <button className="cr-btn cr-btn-primary cr-btn-block" disabled={code.length < 8 || a.busy}>Ativar</button>
      <CrError error={a.error} />
    </form>
  );
}

import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { get, post } from '../api';
import { brl, date, dateTime, go, useAction, useLoad } from '../ui';
import { BottomNav, Brand, Categorias, CrApp, CrError, CrLoading, Foot, Head, LOGO, Passos, RoundBack, Tag, Thumb, arte, benefitTag, grafite, initials, seal, type NavTab } from '../cliente';
import { Icon } from '../icons';
import { TermsGate, type Me } from './Comprar';
import { Bairros, ComoChegar, Mapa, PertoBar, distanceLabel, districtsOf, usePerto, useGeoConfig, type MapPoint, type Perto } from '../perto';
import { byProximity, distanceKm, isValidLatLng } from '../../shared/geo';

type Offer = {
  id: string; title: string; type: string; value: number | null; benefit: string; when: string; availableNow: boolean; remaining: number; usage_limit: number; partner: string; partner_description: string | null;
  instagram: string | null; category: string; min_people: number | null; eligible_items: string | null; excluded_items: string | null; rules_text: string | null; ref_value_cents: number | null;
  locations: Array<{ id: string; name: string; address: string; district: string | null; hours: string | null; phone: string | null; lat: number | null; lng: number | null }>;
};
type Receipt = { receiptCode: string; at: number; offerTitle: string; partner: string; location: string; useNumber: number; usageLimit: number };
type Ent = Me['entitlements'][number];

/** Área do assinante (V2): Início, Compras, Usar cupom, Histórico e Conta, com navegação flutuante. */
export function Conta({ me, tab, reloadMe, logout }: { me: Me; tab?: string; reloadMe: () => void; logout: () => void }) {
  const [open, setOpen] = useState<Offer | null>(null);
  // Fica no topo para não perder a localização ao abrir e fechar uma oferta (só em memória, DEC-037).
  const perto = usePerto();
  if (!me.termsAccepted) return <TermsGate me={me} onDone={reloadMe} />;
  const active = me.entitlements.find(e => e.status === 'ACTIVE' && e.valid_from <= me.now && me.now < e.valid_until);
  // Comprou uma edição que ainda não começou: o acesso já é dele, só passa a valer na data da edição (definida no painel).
  const upcoming = active ? undefined : me.entitlements.filter(e => e.status === 'ACTIVE' && e.valid_from > me.now).sort((a, b) => a.valid_from - b.valid_from)[0];
  const suspended = !active && !upcoming && me.entitlements.some(e => e.status === 'SUSPENDED');
  const t = tab === 'compras' || tab === 'uso' || tab === 'perfil' || tab === 'presente' || tab === 'cupons' ? tab : 'inicio';
  const on: NavTab = t === 'presente' ? 'perfil' : t;
  const first = me.user.name?.split(' ')[0];
  // Oferta aberta: tela própria, sem a navegação (botão fixo embaixo); o cupom é sempre Noite.
  if (open) return <Detalhe offer={open} onBack={() => setOpen(null)} perto={perto} />;
  return (
    <CrApp nav={<BottomNav on={on} />}>
      {(t === 'inicio' || t === 'cupons') && <Inicio me={me} first={first} active={active} upcoming={upcoming} suspended={suspended} onOpen={setOpen} lista={t === 'cupons'} perto={perto} />}
      {t === 'compras' && <><Head title="Compras" lifted /><div className="cr-scroll lift"><Compras /></div></>}
      {t === 'uso' && <Uso />}
      {t === 'perfil' && <Perfil me={me} plan={active ?? upcoming} logout={logout} />}
      {t === 'presente' && <><Head title="Ativar presente" back="#/conta/perfil" lifted /><div className="cr-scroll lift"><Presente onDone={() => { reloadMe(); go('/conta'); }} /></div></>}
    </CrApp>
  );
}

function Inicio({ me, first, active, upcoming, suspended, onOpen, lista, perto }: { me: Me; first?: string; active?: Ent; upcoming?: Ent; suspended: boolean; onOpen: (o: Offer) => void; lista: boolean; perto: Perto }) {
  const [q, setQ] = useState('');
  const city = (active ?? upcoming ?? me.entitlements[0])?.city;
  return (
    <>
      {lista
        ? <Head title="Usar cupom" lifted><p style={{ margin: 0, fontWeight: 600 }}>Escolha o benefício e gere o código quando estiver no balcão.</p></Head>
        : <Head scene="cidade">
          <Brand />
          <h1 className="cr-greet">Bora pro rolê{first ? `, ${first}` : ''}?</h1>
        </Head>}
      <div className="cr-scroll lift">
        {active && (
          <label className="cr-search">
            <Icon name="search" size={20} />
            <input type="search" aria-label="Buscar parceiro ou benefício" placeholder="Buscar" value={q} onChange={e => setQ(e.target.value)} />
            {city && <span className="cidade"><Icon name="pin" size={14} />{city}</span>}
          </label>
        )}
        {active ? <Catalogo citySlug={active.city_slug} q={q} onOpen={onOpen} until={active.valid_until} edition={active.edition} lista={lista} perto={perto} />
          : upcoming ? <>
            <div className="cr-destaque"><div><div className="k">Acesso garantido</div><div className="m" style={{ textAlign: 'left' }}>{upcoming.edition} · {upcoming.city}</div></div><span className="v">{date(upcoming.valid_from)}</span></div>
            <p className="cr-alert">Sua assinatura está confirmada. Os cupons ficam disponíveis a partir de {date(upcoming.valid_from)}. <a className="cr-link" href="#/">Ver parceiros</a></p>
          </>
          : suspended ? <div className="cr-card sombra cr-pad cr-stack"><div><Tag tone="bad">Acesso suspenso</Tag></div><p style={{ margin: 0 }}>Fale com o suporte do clube.</p></div>
          : <div className="cr-card sombra cr-pad cr-stack">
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

const livre = (o: Offer) => o.availableNow && o.remaining > 0;
function Catalogo({ citySlug, q, onOpen, until, edition, lista, perto }: { citySlug: string; q: string; onOpen: (o: Offer) => void; until: number; edition: string; lista: boolean; perto: Perto }) {
  const l = useLoad(() => get<{ city: string; offers: Offer[] }>(`/api/offers?city=${citySlug}`), [citySlug]);
  const geo = useGeoConfig();
  const [cat, setCat] = useState<string | null>(null);
  const [bairro, setBairro] = useState<string | null>(null);
  const [agora, setAgora] = useState(false);
  const [radius, setRadius] = useState<number | null>(null);
  const [view, setView] = useState<'lista' | 'mapa'>('lista');
  const offers = l.data?.offers ?? [];
  const cats = useMemo(() => [...new Set(offers.map(o => o.category))], [offers]);
  const bairros = useMemo(() => districtsOf(offers.flatMap(o => o.locations)), [offers]);
  const filtered = offers.filter(o => (!cat || o.category === cat) && (!q || `${o.title} ${o.partner}`.toLowerCase().includes(q.toLowerCase()))
    && (!bairro || o.locations.some(x => x.district?.trim() === bairro)) && (!agora || livre(o)));
  // DEC-038: a ordem do admin vale até a pessoa tocar em "Perto de mim"; aí ordena pela unidade mais próxima.
  const near = perto.status === 'on' && perto.origin ? byProximity(filtered, perto.origin, o => o.locations, radius) : null;
  const shown = near ? near.map(n => n.item) : filtered;
  const km = new Map(near?.map(n => [n.item.id, n.km]) ?? []);
  const now = offers.filter(livre).length;
  if (l.loading && !l.data) return <CrLoading />;
  if (l.error) return <CrError error={l.error} onRetry={l.reload} />;
  const filtrando = !!near || agora || !!bairro;
  // Cada oferta aparece uma vez só: as disponíveis agora em destaque, o resto na lista.
  const destaque = lista || filtrando ? [] : shown.filter(livre).slice(0, 6);
  const resto = shown.filter(o => !destaque.includes(o));
  if (!near) resto.sort((a, b) => Number(livre(b)) - Number(livre(a)));
  return (
    <>
      {cats.length > 1 && <Categorias cats={cats} on={cat} set={setCat} />}
      <PertoBar perto={perto} radii={geo.radiusKm} radius={radius} setRadius={setRadius} agora={agora} setAgora={setAgora} view={view} setView={setView} />
      {perto.status !== 'on' && <Bairros all={bairros} on={bairro} set={setBairro} />}
      {view === 'mapa' && <Mapa points={mapPoints(shown, onOpen)} origin={perto.origin} styleUrl={geo.mapStyle} city={l.data?.city} />}
      {lista
        ? <Passos items={['Escolha o benefício', 'Gere o código no balcão', 'O atendente confirma']} />
        : <div className="cr-destaque"><div><div className="k">{now ? 'Pra usar agora' : 'Na sua assinatura'}</div><div className="v">{now || offers.length}</div></div><span className="m">{edition}<br />até {date(until - 1)}</span></div>}
      {view === 'lista' && destaque.length > 0 && <>
        <div className="cr-sec"><h2>Em destaque</h2></div>
        <div className="cr-carousel">{destaque.map(o => <OfferCard key={o.id} o={o} onOpen={onOpen} />)}</div>
      </>}
      {view === 'lista' && resto.length > 0 && <>
        <div className="cr-sec"><h2>{near ? 'Mais perto de você' : lista ? 'Benefícios' : destaque.length ? 'Mais benefícios' : 'Benefícios'}</h2><span className="cr-caption cr-muted">{shown.length} de {offers.length}</span></div>
        <div className="cr-stack">{resto.map(o => <OfferRow key={o.id} o={o} onOpen={onOpen} km={km.get(o.id)} />)}</div>
      </>}
      {!shown.length && <p className="cr-muted" style={{ textAlign: 'center' }}>Nenhum benefício encontrado.</p>}
    </>
  );
}

/** Card com arte em grafite (palavra do nome do parceiro) e selo do benefício. */
function OfferCard({ o, onOpen }: { o: Offer; onOpen: (o: Offer) => void }) {
  const cor = arte(o.partner);
  const [v, r] = seal(o.type, o.value);
  return (
    <button type="button" className="cr-ocard" onClick={() => onOpen(o)}>
      <span className={`arte bg-${cor}`}>
        <span className="cr-grafite" aria-hidden="true">{grafite(o.partner)}</span>
        <span className={`cr-selo ${cor === 'sol' || cor === 'ceu' ? 'bg-brasa' : 'bg-sol'}`} style={{ transform: `rotate(${cor === 'spray' ? 8 : -10}deg)` }}><span className="v">{v}</span>{r && <span className="r">{r}</span>}</span>
      </span>
      <span className="info"><b>{o.partner}</b><span>{o.title}{o.locations[0]?.district ? ` · ${o.locations[0].district}` : ''}</span></span>
    </button>
  );
}

/** Um pino por unidade; o toque abre o primeiro benefício daquela unidade. */
function mapPoints(offers: Offer[], onOpen: (o: Offer) => void): MapPoint[] {
  const by = new Map<string, MapPoint & { titles: string[] }>();
  for (const o of offers) for (const x of o.locations) {
    if (!isValidLatLng({ lat: x.lat ?? undefined, lng: x.lng ?? undefined })) continue;
    const p = by.get(x.id) ?? { id: x.id, lat: x.lat!, lng: x.lng!, title: o.partner, titles: [], onOpen: () => onOpen(o), dest: x };
    p.titles.push(o.title);
    p.subtitle = `${x.name}${x.district ? ` · ${x.district}` : ''} — ${p.titles.join(' · ')}`;
    by.set(x.id, p);
  }
  return [...by.values()];
}

function OfferRow({ o, onOpen, km }: { o: Offer; onOpen: (o: Offer) => void; km?: number | null }) {
  return (
    <button type="button" className="cr-orow" onClick={() => onOpen(o)} disabled={o.remaining === 0}>
      <span className={`tile bg-${arte(o.partner)}`} aria-hidden="true">{seal(o.type, o.value)[0]}</span>
      <span className="body">
        <b>{o.partner}</b>
        <span className="meta">{km !== undefined && km !== null && <span className="cr-dist">{distanceLabel(km)} · </span>}{o.title}{o.locations[0]?.district ? ` · ${o.locations[0].district}` : ''}</span>
        <span className="tags">
          <Tag tone="sol">{benefitTag(o.type, o.value)}</Tag>
          {o.remaining === 0 ? <Tag>Usado</Tag> : o.availableNow ? <Tag tone="ok">Disponível</Tag> : <Tag>Fora do horário</Tag>}
        </span>
      </span>
      <Icon name="right" size={20} />
    </button>
  );
}

function Detalhe({ offer: o, onBack, perto }: { offer: Offer; onBack: () => void; perto: Perto }) {
  const [coupon, setCoupon] = useState<{ challengeId: string; qr: string; shortCode: string; expiresAt: number } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const a = useAction();
  const gen = () => a.run(async () => { setCoupon(await post(`/api/offers/${o.id}/challenge`)); setConfirm(false); });
  if (coupon) return <Cupom coupon={coupon} offer={o} onClose={onBack} onRenew={gen} />;
  const origin = perto.status === 'on' ? perto.origin : null;
  const dist = (x: Offer['locations'][number]) => (origin && isValidLatLng({ lat: x.lat ?? undefined, lng: x.lng ?? undefined }) ? distanceKm(origin, { lat: x.lat!, lng: x.lng! }) : null);
  // Com "Perto de mim" ligado, a unidade mais próxima vem primeiro.
  const locs = origin ? byProximity(o.locations, origin, x => [x]).map(n => n.item) : o.locations;
  const loc = locs[0];
  const [v, r] = seal(o.type, o.value);
  return (
    <CrApp cta>
      <Head tone="sol" back={onBack}>
        <span className="cr-grafite-titulo" aria-hidden="true">{grafite(o.partner)}</span>
        <span className="cr-tagline">{o.category}</span>
        <div className="cr-selo-grande" aria-hidden="true"><span className="v">{v}</span>{r && <span className="r">{r}</span>}</div>
      </Head>
      <div className="cr-scroll" style={{ paddingTop: 24 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingRight: 110 }}>
          <h1 className="cr-title" style={{ fontSize: 24 }}>{o.partner}</h1>
          <span style={{ fontSize: 15, fontWeight: 600 }}>{o.title}</span>
        </div>
        <p className="cr-muted" style={{ margin: '-8px 0 0', fontSize: 15 }}>{o.benefit}{o.partner_description ? `. ${o.partner_description}` : ''}</p>
        {loc && <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14, fontWeight: 600, marginTop: -8 }}><Icon name="pin" size={16} />{loc.address}{loc.district ? `, ${loc.district}` : ''}{dist(loc) !== null && <span className="cr-dist"> · {distanceLabel(dist(loc))}</span>}</span>}
        {loc && <ComoChegar loc={loc} />}
        <div className="cr-chips">
          <span className="cr-chip"><Icon name="calendar" size={15} />{o.when}</span>
          <span className="cr-chip"><Icon name="ticket" size={15} />Usos nesta edição: {o.usage_limit - o.remaining} de {o.usage_limit}</span>
          {o.min_people && <span className="cr-chip"><Icon name="users" size={15} />Mínimo de {o.min_people} pessoas</span>}
        </div>
        <h2 className="cr-h2" style={{ fontSize: 20 }}>Como funciona</h2>
        <Passos items={['Toque em usar no balcão', 'Mostre o QR ou o código', 'O atendente confirma']} />
        <section className="cr-regras" aria-label="Regras desta oferta">
          <b>Regras desta oferta</b>
          <ul>
            <li><b>Quando vale:</b> {o.when}</li>
            {o.eligible_items && <li><b>Vale para:</b> {o.eligible_items}</li>}
            {o.excluded_items && <li><b>Não vale para:</b> {o.excluded_items}</li>}
            {o.rules_text && <li style={{ whiteSpace: 'pre-wrap' }}>{o.rules_text}</li>}
            {locs.map((l, i) => <li key={i}><b>{l.name}:</b> {l.address}{l.district ? `, ${l.district}` : ''}{l.hours ? ` · ${l.hours}` : ''}{l.phone ? ` · ${l.phone}` : ''}{dist(l) !== null ? ` · ${distanceLabel(dist(l))}` : ''}{locs.length > 1 && <> <ComoChegar loc={l} /></>}</li>)}
          </ul>
        </section>
        {o.instagram && <a className="cr-link" style={{ alignSelf: 'flex-start', padding: 0 }} href={`https://instagram.com/${o.instagram.replace(/^@/, '')}`} target="_blank" rel="noreferrer">{o.instagram}</a>}
        <CrError error={a.error} />
      </div>
      <div className="cr-cta">
        <button className="cr-btn cr-btn-primary cr-btn-block" disabled={a.busy || o.remaining === 0 || !o.availableNow} onClick={() => setConfirm(true)}>
          <Icon name="qr" size={20} />{o.remaining === 0 ? 'Já utilizado' : !o.availableNow ? 'Disponível só nos dias e horários acima' : 'Usar agora no balcão'}
        </button>
        <p className="cr-note">Gere o código só quando estiver no estabelecimento. Ele vale por 5 minutos.</p>
      </div>
      {confirm && (
        <div className="cr-sheet-back" onClick={() => setConfirm(false)}>
          <div className="cr-sheet" role="dialog" aria-modal="true" aria-label={`Você está no ${o.partner}?`} onClick={e => e.stopPropagation()}>
            <span className="alca" aria-hidden="true" />
            <h2 className="cr-h2">Você está no {o.partner}?</h2>
            <p className="cr-muted" style={{ margin: 0, fontSize: 15 }}>Gere o código só quando for mostrar no balcão. Ele vale por poucos minutos e o uso só conta quando o parceiro confirmar.</p>
            <button className="cr-btn cr-btn-primary cr-btn-block" disabled={a.busy} onClick={gen}><Icon name="qr" size={20} />{a.busy ? 'Gerando…' : 'Estou aqui, gerar código'}</button>
            <button className="cr-link" onClick={() => setConfirm(false)}>Agora não</button>
          </div>
        </div>
      )}
    </CrApp>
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
  const [v] = seal(offer.type, offer.value);
  if (status.status === 'USED' && status.receipt) {
    const r = status.receipt;
    return (
      <CrApp noite>
        <div className="cr-scroll" style={{ paddingTop: 'calc(20px + env(safe-area-inset-top))' }}>
          <div className="cr-topbar"><RoundBack to={onClose} label="Fechar" icon="x" /><h1 className="t">Resgate</h1></div>
          <div className="cr-okmark"><Icon name="check" size={48} /></div>
          <h2 className="cr-h1" style={{ textAlign: 'center' }}>Cupom utilizado</h2>
          <p style={{ margin: 0, textAlign: 'center' }}>{r.partner} confirmou seu {r.offerTitle} em {dateTime(r.at)}. Bom rolê!</p>
          <div className="cr-ingresso">
            <div className="corpo" style={{ alignItems: 'stretch', textAlign: 'left', paddingTop: 18 }}>
              <div className="cr-kv"><span>Comprovante</span><b className="cr-anton" style={{ fontSize: 20 }}>{r.receiptCode}</b></div>
              <div className="cr-kv"><span>Local</span><b>{r.location}</b></div>
              <div className="cr-kv"><span>Uso</span><b>{r.useNumber} de {r.usageLimit}</b></div>
              <div className="cr-kv"><span>Status</span><Tag tone="ok">Resgatado</Tag></div>
            </div>
          </div>
          <button className="cr-btn cr-btn-primary cr-btn-block" onClick={onClose}>Concluir</button>
        </div>
      </CrApp>
    );
  }
  const expired = left === 0 || status.status === 'EXPIRED' || status.status === 'INVALIDATED';
  const mm = String(Math.floor(left / 60000)).padStart(2, '0'), ss = String(Math.floor(left / 1000) % 60).padStart(2, '0');
  return (
    <CrApp noite>
      <div className="cr-scroll" style={{ paddingTop: 'calc(20px + env(safe-area-inset-top))', gap: 18 }}>
        <div className="cr-topbar"><RoundBack to={onClose} label="Fechar" icon="x" /><h1 className="t">Mostre ao atendente</h1></div>
        <div className="cr-ingresso">
          <div className="topo">
            <img src={LOGO} alt="" width={50} height={48} />
            <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
              <b style={{ fontSize: 17 }}>{offer.partner}</b>
              <span className="v">{v} <span style={{ font: '700 14px/1.2 var(--font-texto)' }}>{offer.title}</span></span>
            </div>
          </div>
          <div className="picote" aria-hidden="true"><span /></div>
          <div className="corpo">
            {expired ? <>
              <p className="cr-alert" style={{ margin: 0 }}>Código expirado sem uso. Seu benefício continua intacto: gere outro quando estiver no balcão.</p>
              <button className="cr-btn cr-btn-primary cr-btn-block" onClick={onRenew}><Icon name="qr" size={20} />Gerar novo código</button>
            </> : <>
              <div className="cr-qr"><div className="code-svg" aria-label="QR code do cupom" role="img" dangerouslySetInnerHTML={{ __html: svg }} /></div>
              <p className="cr-code" aria-label="Código do cupom">{coupon.shortCode.split('').join(' ')}</p>
              <span className="cr-caption cr-muted" style={{ marginTop: -6 }}>Se o leitor falhar, o atendente digita o código</span>
            </>}
          </div>
        </div>
        {!expired && <span className="cr-timer" role="timer"><Icon name="clock" size={18} /> Código válido por {mm}:{ss}</span>}
        <div className="cr-alert" style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <Icon name="shield" />
          <span className="cr-caption">Uso único. Depois de confirmado pelo parceiro, este código não vale de novo, mesmo em outro aparelho.</span>
        </div>
        <button className="cr-btn cr-btn-ghost cr-btn-block" onClick={onClose}>Cancelar</button>
      </div>
    </CrApp>
  );
}

type Resgates = { redemptions: Array<{ id: string; receiptCode: string; at: number; reversed: boolean; title: string; partner: string; location: string }>; estimatedSavingsCents: number };
function Economia({ data }: { data: Resgates }) {
  const n = data.redemptions.filter(r => !r.reversed).length;
  return data.estimatedSavingsCents > 0
    ? <div className="cr-destaque"><div><div className="k">Você já economizou</div><div className="v">{brl(data.estimatedSavingsCents)}</div></div><span className="m">em {n} {n === 1 ? 'rolê' : 'rolês'}</span></div>
    : <div className="cr-destaque"><div><div className="k">Resgates</div><div className="v">{n}</div></div><span className="m">{n ? 'bom rolê!' : 'o primeiro tá te esperando'}</span></div>;
}

function Uso() {
  const l = useLoad(() => get<Resgates>('/api/redemptions'));
  const rs = l.data?.redemptions ?? [];
  return (
    <>
      <Head title="Histórico" lifted />
      <div className="cr-scroll lift">
        {l.loading && <CrLoading />}
        <CrError error={l.error} onRetry={l.reload} />
        {l.data && <>
          <Economia data={l.data} />
          {rs.length ? <div className="cr-list">
            {rs.map(r => (
              <div key={r.id} className="cr-row">
                <Thumb name={r.partner} />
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

const STATUS: Record<string, [string, 'ok' | 'bad' | 'neutral' | 'sol']> = {
  PENDING: ['Aguardando pagamento', 'sol'], CONFIRMED: ['Confirmada', 'ok'], EXPIRED: ['Expirada', 'neutral'], CANCELLED: ['Cancelada', 'neutral'],
  FAILED: ['Falhou', 'bad'], REFUNDED: ['Reembolsada', 'neutral'], REVIEW: ['Em análise', 'sol'],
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
          <div key={p.id} className="cr-card sombra cr-pad cr-stack">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}><b className="cr-title" style={{ fontSize: 16 }}>{p.edition}{p.kind === 'GIFT' ? ' (presente)' : ''}</b><Tag tone={tone}>{label}</Tag></div>
            <span className="cr-caption cr-muted">{dateTime(p.created_at)} · {brl(p.amount_cents)}</span>
            {p.giftCode && <p style={{ margin: 0 }}>Código do presente: <b className="cr-anton" style={{ fontSize: 18, letterSpacing: '.08em' }}>{p.giftCode}</b></p>}
            {p.gift_status === 'REDEEMED' && <span className="cr-caption cr-muted">Presente já ativado.</span>}
            {p.checkout_url && <a className="cr-btn cr-btn-primary" href={p.checkout_url}>Concluir pagamento</a>}
            {p.status === 'CONFIRMED' && !p.cancel_requested_at && (cancel === p.id ? (
              <div className="cr-stack">
                <label className="cr-field"><span>Motivo do cancelamento</span><input value={reason} maxLength={500} onChange={e => setReason(e.target.value)} /></label>
                <button className="cr-btn cr-btn-quiet" disabled={reason.trim().length < 3 || a.busy} onClick={() => doCancel(p.id)}>Confirmar cancelamento</button>
              </div>
            ) : <button className="cr-link" style={{ alignSelf: 'flex-start', padding: 0 }} onClick={() => setCancel(p.id)}>Cancelar compra</button>)}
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
  const l = useLoad(() => get<Resgates>('/api/redemptions'));
  return (
    <>
      <Head title="Minha conta" lifted>
        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          <div className="cr-avatar" aria-hidden="true">{initials(me.user.name || me.user.email)}</div>
          <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
            <b style={{ fontSize: 22, lineHeight: 1.2 }}>{me.user.name || 'Assinante'}</b>
            <span className="cr-caption" style={{ overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>{me.user.email}</span>
            {plan && <Tag tone="sol"><Icon name="crown" size={14} />{started ? 'Assinante ativo' : 'Acesso garantido'}</Tag>}
          </div>
        </div>
      </Head>
      <div className="cr-scroll lift">
        {plan ? (
          <section className="cr-carteirinha" aria-label="Carteirinha">
            <img src={LOGO} alt="" width={76} height={73} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
              <span className="cr-marker" style={{ fontSize: 16 }}>Carteirinha</span>
              <span className="cr-anton" style={{ fontSize: 22, letterSpacing: '.04em' }}>{plan.edition}</span>
              <span className="cr-caption cr-muted">{plan.city} · {started ? `até ${date(plan.valid_until - 1)}` : `começa em ${date(plan.valid_from)}`}</span>
            </div>
            <span className="faixa" aria-hidden="true" />
          </section>
        ) : (
          <section className="cr-card sombra cr-pad cr-stack"><span className="cr-marker" style={{ fontSize: 16 }}>Carteirinha</span><b className="cr-title">Sem assinatura</b><a className="cr-btn cr-btn-primary" href="#/">Assinar</a></section>
        )}
        {l.data && <Economia data={l.data} />}
        <nav className="cr-list" aria-label="Conta">
          <a className="cr-row" href="#/conta/compras"><Icon name="card" /><div className="grow">Compras e pagamentos</div><Icon name="right" /></a>
          <a className="cr-row" href="#/conta/presente"><Icon name="gift" /><div className="grow">Ativar presente</div><Icon name="right" /></a>
          {me.operatorLocations > 0 && <a className="cr-row" href="#/parceiro"><Icon name="scan" /><div className="grow">Validar cupom (parceiro)</div><Icon name="right" /></a>}
          {me.admin && <a className="cr-row" href="#/admin"><Icon name="chart" /><div className="grow">Painel administrativo</div><Icon name="right" /></a>}
          <a className="cr-row" href="#/termos"><Icon name="shield" /><div className="grow">Privacidade e termos</div><Icon name="right" /></a>
          <button className="cr-row danger" onClick={logout}><Icon name="logout" /><div className="grow">Sair</div></button>
        </nav>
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
    <form className="cr-card sombra cr-pad cr-stack" onSubmit={submit}>
      <h2 className="cr-h2">Ganhou um presente?</h2>
      <label className="cr-field"><span>Código recebido</span><input value={code} maxLength={32} autoCapitalize="characters" placeholder="ROLE-XXXX-XXXX" onChange={e => setCode(e.target.value.toUpperCase())} /><small>Formato ROLE-XXXX-XXXX</small></label>
      <button className="cr-btn cr-btn-primary cr-btn-block" disabled={code.length < 8 || a.busy}>Ativar</button>
      <CrError error={a.error} />
    </form>
  );
}

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, get, post } from '../api';
import { SupportLink } from '../support';
import { useDialogFocus } from '../dialog-focus';
import { brl, date, dateTime, go, useAction, useLoad, useView } from '../ui';
import { BottomNav, Brand, Categorias, CrApp, CrError, CrLoading, Foot, Head, LOGO, Passos, RoundBack, Tag, arte, benefitTag, grafite, initials, seal, type NavTab } from '../cliente';
import { Icon } from '../icons';
import { TermsGate, cortesiaLimitada, type Me } from './Comprar';
import { Bairros, ComoChegar, Mapa, PertoBar, distanceLabel, districtsOf, usePerto, useGeoConfig, type MapPoint, type Perto } from '../perto';
import { byProximity, distanceKm, isValidLatLng } from '../../shared/geo';
import { usePush } from '../push';
import { useInstalar } from '../instalar';
import { Carimbo, Foto, TicketGrande, TicketMini } from '../ticket';
import { instagramUrl } from '../../shared/instagram';
import type { TicketCor } from '../../shared/categorias';
import { EconomiaTela, PesquisaRapida } from '../economia';
import { Roteiros } from '../roteiros';

type Offer = {
  id: string; title: string; type: string; value: number | null; benefit: string; when: string; availableNow: boolean; validToday: boolean; isNew: boolean; favorite: boolean; remaining: number; usage_limit: number; partner: string; partner_description: string | null; partner_photo: string | null; partner_logo?: string | null; category_color: TicketCor;
  instagram: string | null; category: string; min_people: number | null; eligible_items: string | null; excluded_items: string | null; rules_text: string | null; ref_value_cents: number | null;
  locations: Array<{ id: string; name: string; address: string; district: string | null; hours: string | null; phone: string | null; lat: number | null; lng: number | null }>;
};
type Receipt = { redemptionId: string; receiptCode: string; at: number; offerTitle: string; partner: string; location: string; useNumber: number; usageLimit: number };
type Ent = Me['entitlements'][number];

/** Favoritos (DEC-046): troca na hora na tela e grava na conta; se falhar, volta como estava. */
type Favs = { is: (o: Offer) => boolean; toggle: (o: Offer) => void };
function useFavs(): Favs {
  const [over, setOver] = useState<Record<string, boolean>>({});
  const is = useCallback((o: Offer) => over[o.id] ?? o.favorite, [over]);
  const toggle = useCallback((o: Offer) => {
    const on = !(over[o.id] ?? o.favorite);
    setOver(m => ({ ...m, [o.id]: on }));
    post(`/api/favorites/${o.id}`, { on }).catch(() => setOver(m => ({ ...m, [o.id]: !on })));
  }, [over]);
  return { is, toggle };
}
function FavButton({ o, favs, big }: { o: Offer; favs: Favs; big?: boolean }) {
  const on = favs.is(o);
  return (
    <button type="button" className={`cr-fav${big ? ' big' : ''}`} aria-pressed={on} aria-label={on ? `Tirar ${o.partner} dos favoritos` : `Favoritar ${o.partner}`}
      onClick={e => { e.stopPropagation(); favs.toggle(o); }}>
      <Icon name="heart" size={big ? 22 : 20} />
    </button>
  );
}

/** Área do assinante (V2): Início, Economia, Usar cupom, Histórico e Conta, com navegação flutuante. Compras ficam em Conta. */
export function Conta({ me, tab, reloadMe, logout }: { me: Me; tab?: string; reloadMe: () => void; logout: () => void }) {
  const [open, setOpen] = useState<Offer | null>(null);
  const previous = useRef<{ y: number; element: HTMLElement | null } | null>(null);
  const [refresh, setRefresh] = useState(0);
  const openOffer = (offer: Offer) => {
    previous.current = { y: window.scrollY, element: document.activeElement instanceof HTMLElement ? document.activeElement : null };
    setOpen(offer);
  };
  const closeOffer = () => { setOpen(null); setRefresh(n => n + 1); };
  useLayoutEffect(() => {
    if (open) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      document.querySelector<HTMLElement>('.ux-detail .cr-roundbtn')?.focus({ preventScroll: true });
    } else if (previous.current) {
      const saved = previous.current; previous.current = null;
      if (saved.element?.isConnected) saved.element.focus({ preventScroll: true });
      window.scrollTo({ top: saved.y, left: 0, behavior: 'instant' });
    }
  }, [open]);
  // Fica no topo para não perder a localização ao abrir e fechar uma oferta (só em memória, DEC-037).
  const perto = usePerto();
  const favs = useFavs();
  if (!me.termsAccepted) return <TermsGate me={me} onDone={reloadMe} />;
  const active = me.entitlements.find(e => e.status === 'ACTIVE' && e.valid_from <= me.now && me.now < e.valid_until);
  // Comprou uma edição que ainda não começou: o acesso já é dele, só passa a valer na data da edição (definida no painel).
  const upcoming = active ? undefined : me.entitlements.filter(e => e.status === 'ACTIVE' && e.valid_from > me.now).sort((a, b) => a.valid_from - b.valid_from)[0];
  const suspended = !active && !upcoming && me.entitlements.some(e => e.status === 'SUSPENDED');
  const t = tab === 'compras' || tab === 'economia' || tab === 'uso' || tab === 'perfil' || tab === 'presente' || tab === 'cupons' ? tab : 'inicio';
  const on: NavTab = t === 'presente' || t === 'compras' ? 'perfil' : t;
  const first = me.user.name?.split(' ')[0];
  // Oferta aberta: tela própria, sem a navegação (botão fixo embaixo); o cupom é sempre Noite.
  return (<>
    <div hidden={!!open} inert={!!open}>
    <CrApp motionKey={t} motion={!open} className={t === 'inicio' || t === 'cupons' ? 'cr-catalog-wide' : 'cr-account-wide'} nav={<BottomNav on={on} />}>
      {(t === 'inicio' || t === 'cupons') && <Inicio me={me} first={first} active={active} upcoming={upcoming} suspended={suspended} onOpen={openOffer} lista={t === 'cupons'} perto={perto} favs={favs} refresh={refresh} />}
      {t === 'economia' && <EconomiaTela />}
      {t === 'compras' && <><Head title="Compras e pagamentos" back="#/conta/perfil" lifted /><div className="cr-scroll lift"><Compras /></div></>}
      {t === 'uso' && <Uso />}
      {t === 'perfil' && <Perfil me={me} plan={active ?? upcoming} logout={logout} />}
      {t === 'presente' && <><Head title="Ativar presente" back="#/conta/perfil" lifted /><div className="cr-scroll lift"><Presente onDone={() => { reloadMe(); go('/conta'); }} /></div></>}
    </CrApp>
    </div>
    {open && <div className="ux-detail"><Detalhe offer={open} onBack={closeOffer} perto={perto} favs={favs} /></div>}
  </>);
}

function Inicio({ me, first, active, upcoming, suspended, onOpen, lista, perto, favs, refresh }: { me: Me; first?: string; active?: Ent; upcoming?: Ent; suspended: boolean; onOpen: (o: Offer) => void; lista: boolean; perto: Perto; favs: Favs; refresh: number }) {
  const [q, setQ] = useState('');
  const [guide, setGuide] = useState(() => { try { return localStorage.getItem('cdr-guia-v2') !== '1'; } catch { return true; } });
  const dismissGuide = () => { setGuide(false); try { localStorage.setItem('cdr-guia-v2', '1'); } catch { /* navegação continua */ } };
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
          <div className="cr-search">
            <Icon name="search" size={20} />
            <input type="search" aria-label="Buscar parceiro ou benefício" placeholder="Buscar" value={q} onChange={e => setQ(e.target.value)} />
            {q && <button type="button" className="ux-clear" aria-label="Limpar busca" onClick={() => setQ('')}><Icon name="x" size={18} /></button>}
            {city && <span className="cidade"><Icon name="pin" size={14} />{city}</span>}
          </div>
        )}
        {!lista && active && !q && guide && <PrimeiroRole dismiss={dismissGuide} />}
        {!lista && !q && (!active || !guide) && <Convite />}
        {active && cortesiaLimitada(active) && <AvisoCortesia e={active} />}
        {active ? <Catalogo citySlug={active.city_slug} q={q} onOpen={onOpen} until={active.valid_until} edition={active.edition} lista={lista} perto={perto} favs={favs} refresh={refresh} clearSearch={() => setQ('')} />
          : upcoming ? <>
            <div className="cr-destaque"><div><div className="k">Acesso garantido</div><div className="m" style={{ textAlign: 'left' }}>{upcoming.edition} · {upcoming.city}</div></div><span className="v">{date(upcoming.valid_from)}</span></div>
            <p className="cr-alert">Sua assinatura está confirmada. Os cupons ficam disponíveis a partir de {date(upcoming.valid_from)}. <a className="cr-link" href="#/">Ver parceiros</a></p>
          </>
          : suspended ? <div className="cr-card sombra cr-pad cr-stack"><div><Tag tone="bad">Acesso suspenso</Tag></div><p style={{ margin: 0 }}>Confira a situação do pagamento ou fale com o clube pelos canais informados na página de vendas.</p><a className="cr-btn cr-btn-quiet" href="#/conta/compras">Compras e pagamentos</a><SupportLink /></div>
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

/** Cortesia limitada: diz o que está liberado e até quando, com convite para assinar e liberar tudo. */
function AvisoCortesia({ e }: { e: Ent }) {
  const n = e.courtesy_offers ?? 0;
  return (
    <div className="cr-card sombra cr-pad cr-stack" role="note">
      <div><Tag tone="sol">Cortesia</Tag></div>
      <p style={{ margin: 0, fontWeight: 600 }}>{e.scope === 'OFFERS' ? `Sua cortesia libera ${n} ${n === 1 ? 'cupom' : 'cupons'}` : 'Sua cortesia libera todos os cupons'} até {date(e.valid_until - 1)}.</p>
      <a className="cr-link" style={{ padding: 0, alignSelf: 'flex-start' }} href="#/">Quer todos os cupons durante a edição inteira? Assine o clube</a>
    </div>
  );
}

const livre = (o: Offer) => o.availableNow && o.remaining > 0;
function normalizeSearch(value: string) { return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(); }

function PrimeiroRole({ dismiss }: { dismiss: () => void }) {
  return <section className="cr-card cr-pad cr-stack ux-guide" aria-label="Primeiro rolê"><div className="ux-guide-head"><b>Seu primeiro rolê</b><button type="button" className="ux-clear" aria-label="Dispensar guia" onClick={dismiss}><Icon name="x" size={18} /></button></div><p className="cr-caption" style={{ margin: 0 }}>Escolha um benefício, confira as regras e gere o código somente quando estiver no balcão.</p><a href="#/conta/cupons" className="cr-btn cr-btn-quiet" onClick={dismiss}>Encontrar meu primeiro cupom</a></section>;
}

function Catalogo({ citySlug, q, onOpen, until, edition, lista, perto, favs, refresh, clearSearch }: { citySlug: string; q: string; onOpen: (o: Offer) => void; until: number; edition: string; lista: boolean; perto: Perto; favs: Favs; refresh: number; clearSearch: () => void }) {
  const l = useView<{ city: string; offers: Offer[] }>(`/api/offers?city=${citySlug}`, refresh);
  const geo = useGeoConfig();
  const [cat, setCat] = useState<string | null>(null);
  const [bairro, setBairro] = useState<string | null>(null);
  const [agora, setAgora] = useState(false);
  const [hoje, setHoje] = useState(false);
  const [soFav, setSoFav] = useState(false);
  const [radius, setRadius] = useState<number | null>(null);
  const [view, setView] = useState<'lista' | 'mapa'>('lista');
  const [limit, setLimit] = useState(30);
  useEffect(() => { setLimit(30); }, [citySlug, q, cat, bairro, agora, hoje, soFav, radius, lista, perto.status]);
  const offers = l.data?.offers ?? [];
  const cats = useMemo(() => [...new Set(offers.map(o => o.category))], [offers]);
  const bairros = useMemo(() => districtsOf(offers.flatMap(o => o.locations)), [offers]);
  const query = normalizeSearch(q);
  const filtered = offers.filter(o => (!cat || o.category === cat) && (!query || normalizeSearch(`${o.title} ${o.partner}`).includes(query))
    && (!bairro || o.locations.some(x => x.district?.trim() === bairro)) && (!agora || livre(o)) && (!hoje || (o.validToday && o.remaining > 0)) && (!soFav || favs.is(o)));
  // DEC-038: a ordem do admin vale até a pessoa tocar em "Perto de mim"; aí ordena pela unidade mais próxima.
  const near = perto.status === 'on' && perto.origin ? byProximity(filtered, perto.origin, o => o.locations, radius) : null;
  const shown = near ? near.map(n => n.item) : filtered;
  const km = new Map(near?.map(n => [n.item.id, n.km]) ?? []);
  const now = offers.filter(livre).length;
  if (l.loading && !l.data) return <CrLoading />;
  if (l.error) return <CrError error={l.error} onRetry={l.reload} />;
  const filtrando = !!near || agora || hoje || soFav || !!bairro || !!q.trim() || !!cat;
  const temFav = offers.some(o => favs.is(o));
  // Cada oferta aparece uma vez só: novidades (DEC-044), depois as disponíveis agora em destaque, o resto na lista.
  const novas = lista || filtrando ? [] : shown.filter(o => o.isNew && o.remaining > 0).slice(0, 8);
  const destaque = lista || filtrando ? [] : shown.filter(o => livre(o) && !novas.includes(o)).slice(0, 6);
  const resto = shown.filter(o => !destaque.includes(o) && !novas.includes(o));
  if (!near) resto.sort((a, b) => Number(livre(b)) - Number(livre(a)));
  return (
    <>
      {l.refreshing && l.data && <span className="sr-only" role="status">Atualizando benefícios…</span>}
      {/* Início ≠ Usar cupom: no Início, os roteiros prontos de economia vêm primeiro (DEC-068). */}
      {!lista && !filtrando && !q && !cat && <Roteiros citySlug={citySlug} offers={offers} onOpen={onOpen} />}
      {cats.length > 1 && <Categorias cats={cats} on={cat} set={setCat} cores={Object.fromEntries(offers.map(o => [o.category, o.category_color]))} />}
      <PertoBar perto={perto} radii={geo.radiusKm} radius={radius} setRadius={setRadius} agora={agora} setAgora={setAgora} view={view} setView={setView}
        extra={<>
          <button type="button" className="cr-chip" aria-pressed={hoje} onClick={() => setHoje(!hoje)}><Icon name="calendar" size={16} />Vale hoje</button>
          {(temFav || soFav) && <button type="button" className="cr-chip" aria-pressed={soFav} onClick={() => setSoFav(!soFav)}><Icon name="heart" size={16} />Favoritos</button>}
        </>} />
      {perto.status !== 'on' && <Bairros all={bairros} on={bairro} set={setBairro} />}
      {filtrando && <button className="cr-link" onClick={() => { clearSearch(); setCat(null); setBairro(null); setAgora(false); setHoje(false); setSoFav(false); setRadius(null); perto.off(); setView('lista'); }}>Limpar filtros</button>}
      {view === 'mapa' && <Mapa points={mapPoints(shown, onOpen)} origin={perto.origin} styleUrl={geo.mapStyle} city={l.data?.city} />}
      {lista
        ? <Passos items={['Escolha o benefício', 'Gere o código no balcão', 'O atendente confirma']} />
        : <div className="cr-destaque"><div><div className="k">{now ? 'Pra usar agora' : 'Na sua assinatura'}</div><div className="v">{now || offers.length}</div></div><span className="m">{edition}<br />até {date(until - 1)}</span></div>}
      {view === 'lista' && novas.length > 0 && <>
        <div className="cr-sec"><h2>Novidades</h2></div>
        <div className="cr-carousel">{novas.map(o => <OfferCard key={o.id} o={o} onOpen={onOpen} />)}</div>
      </>}
      {view === 'lista' && destaque.length > 0 && <>
        <div className="cr-sec"><h2>Em destaque</h2></div>
        <div className="cr-carousel">{destaque.map(o => <OfferCard key={o.id} o={o} onOpen={onOpen} />)}</div>
      </>}
      {view === 'lista' && resto.length > 0 && <>
        <div className="cr-sec"><h2>{near ? 'Mais perto de você' : soFav ? 'Seus favoritos' : hoje ? 'Valem hoje' : lista ? 'Benefícios' : destaque.length || novas.length ? 'Mais benefícios' : 'Benefícios'}</h2><span className="cr-caption cr-muted">{shown.length} de {offers.length}</span></div>
        {lista
          ? <div className="cr-stack cr-offer-grid">{resto.slice(0, limit).map(o => <OfferTicket key={o.id} o={o} onOpen={onOpen} km={km.get(o.id)} fav={favs.is(o)} />)}</div>
          : <div className="cr-stack cr-offer-grid">{resto.slice(0, limit).map(o => <OfferRow key={o.id} o={o} onOpen={onOpen} km={km.get(o.id)} fav={favs.is(o)} />)}</div>}
        {resto.length > limit && <button type="button" className="cr-btn cr-btn-quiet cr-btn-block" onClick={() => setLimit(n => n + 30)}>Mostrar mais benefícios ({resto.length - limit} restantes)</button>}
      </>}
      {!shown.length && <p className="cr-muted" style={{ textAlign: 'center' }}>{soFav ? 'Toque no coração de um benefício para guardar aqui.' : hoje ? 'Nenhum benefício vale mais hoje.' : 'Nenhum benefício encontrado.'}</p>}
      {!lista && <SugerirLugar citySlug={citySlug} />}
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
        <Foto src={o.partner_photo} className="cr-foto" fallback={<span className="cr-grafite" aria-hidden="true">{grafite(o.partner)}</span>} />
        <span className={`cr-selo ${cor === 'sol' || cor === 'ceu' ? 'bg-brasa' : 'bg-sol'}`} style={{ transform: `rotate(${cor === 'spray' ? 8 : -10}deg)` }}><span className="v">{v}</span>{r && <span className="r">{r}</span>}</span>
        {o.isNew && <span className="cr-nova">Nova</span>}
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

/** Situação do cupom agora (DEC-043): disponível, mais tarde hoje ou fora do horário. */
function Situacao({ o }: { o: Offer }) {
  if (o.remaining === 0) return <Tag>Usado</Tag>;
  if (o.availableNow) return <Tag tone="ok">Disponível</Tag>;
  if (o.validToday) return <Tag tone="hot">Mais tarde hoje</Tag>;
  return <Tag>Fora do horário</Tag>;
}
function OfferRow({ o, onOpen, km, fav }: { o: Offer; onOpen: (o: Offer) => void; km?: number | null; fav?: boolean }) {
  return (
    <button type="button" className="cr-orow" onClick={() => onOpen(o)} disabled={o.remaining === 0}>
      <span className={`tile bg-${arte(o.partner)}${o.partner_photo ? ' com-foto' : ''}`} aria-hidden="true"><Foto src={o.partner_photo} className="cr-foto" fallback={seal(o.type, o.value)[0]} /></span>
      <span className="body">
        <b>{o.partner}</b>
        <span className="meta">{km !== undefined && km !== null && <span className="cr-dist">{distanceLabel(km)} · </span>}{o.title}{o.locations[0]?.district ? ` · ${o.locations[0].district}` : ''}</span>
        <span className="tags">
          <Tag tone="sol">{benefitTag(o.type, o.value)}</Tag>
          {o.isNew && o.remaining > 0 && <Tag tone="spray">Nova</Tag>}
          <Situacao o={o} />
          {fav && <span className="cr-fav-mark" role="img" aria-label="Favorito"><Icon name="heart" size={16} /></span>}
        </span>
      </span>
      <Icon name="right" size={20} />
    </button>
  );
}

/** "Usar cupom": cada benefício é um ticket; o que já foi todo usado aparece com o canhoto destacado (DEC-055). */
function OfferTicket({ o, onOpen, km, fav }: { o: Offer; onOpen: (o: Offer) => void; km?: number | null; fav?: boolean }) {
  const usado = o.remaining === 0;
  return (
    <TicketMini cor={o.category_color} partner={o.partner} photo={o.partner_photo} logo={o.partner_logo} title={o.title} type={o.type} value={o.value} rasgado={usado} disabled={usado}
      onClick={() => onOpen(o)} label={`${o.partner}: ${o.title}. ${o.category}.${usado ? ' Já utilizado.' : ''}`}
      carimbo={usado ? <Carimbo>Usado</Carimbo> : undefined}
      meta={<>{km !== undefined && km !== null && <span className="cr-dist">{distanceLabel(km)} · </span>}{o.category}{o.locations[0]?.district ? ` · ${o.locations[0].district}` : ''}</>}
      tags={usado ? undefined : <>
        {o.isNew && <Tag tone="spray">Nova</Tag>}
        <Situacao o={o} />
        {fav && <span className="cr-fav-mark" role="img" aria-label="Favorito"><Icon name="heart" size={16} /></span>}
      </>} />
  );
}

function Detalhe({ offer: o, onBack, perto, favs }: { offer: Offer; onBack: () => void; perto: Perto; favs: Favs }) {
  const [coupon, setCoupon] = useState<{ challengeId: string; qr: string; shortCode: string; expiresAt: number } | null>(null);
  const [confirm, setConfirm] = useState(false);
  useLayoutEffect(() => { if (coupon) window.scrollTo({ top: 0, left: 0, behavior: 'instant' }); }, [coupon]);
  const a = useAction();
  const lock = useRef(false);
  const gen = async () => {
    if (lock.current) return;
    lock.current = true;
    try { await a.run(async () => { setCoupon(await post(`/api/offers/${o.id}/challenge`)); setConfirm(false); }); }
    finally { lock.current = false; }
  };
  const closeConfirm = () => { if (!lock.current) setConfirm(false); };
  const dialog = useDialogFocus<HTMLDivElement>(confirm, closeConfirm);
  if (coupon) return <Cupom key={coupon.challengeId} coupon={coupon} offer={o} onClose={onBack} onRenew={gen} renewing={a.busy} renewError={a.error} />;
  const origin = perto.status === 'on' ? perto.origin : null;
  const dist = (x: Offer['locations'][number]) => (origin && isValidLatLng({ lat: x.lat ?? undefined, lng: x.lng ?? undefined }) ? distanceKm(origin, { lat: x.lat!, lng: x.lng! }) : null);
  // Com "Perto de mim" ligado, a unidade mais próxima vem primeiro.
  const locs = origin ? byProximity(o.locations, origin, x => [x]).map(n => n.item) : o.locations;
  const loc = locs[0];
  const [v, r] = seal(o.type, o.value);
  return (
    <CrApp cta>
      <Head tone="sol" back={onBack} right={<FavButton o={o} favs={favs} big />}>
        {o.partner_photo && <><Foto src={o.partner_photo} className="cr-head-foto" alt={`Foto de ${o.partner}`} /><span className="cr-head-veu" aria-hidden="true" /></>}
        <span className={`cr-grafite-titulo${o.partner_photo ? ' sobre-foto' : ''}`} aria-hidden="true">{grafite(o.partner)}</span>
        <span className="cr-tagline">{o.category}</span>
        <div className="cr-selo-grande" aria-hidden="true"><span className="v">{v}</span>{r && <span className="r">{r}</span>}</div>
      </Head>
      <div className="cr-scroll" style={{ paddingTop: 24 }}>
        <div className="cr-oferta-nome">
          <Foto src={o.partner_logo} className="tk-plogo" alt={`Logo de ${o.partner}`} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
            <h1 className="cr-title" style={{ fontSize: 24 }}>{o.partner}</h1>
            <span style={{ fontSize: 15, fontWeight: 600 }}>{o.title}</span>
          </div>
        </div>
        <p className="cr-muted" style={{ margin: '-8px 0 0', fontSize: 15 }}>{o.benefit}{o.partner_description ? `. ${o.partner_description}` : ''}</p>
        {loc && <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14, fontWeight: 600, marginTop: -8 }}><Icon name="pin" size={16} />{loc.address}{loc.district ? `, ${loc.district}` : ''}{dist(loc) !== null && <span className="cr-dist"> · {distanceLabel(dist(loc))}</span>}</span>}
        {loc && <ComoChegar loc={loc} />}
        {o.instagram && <span className="cr-chips"><a className="cr-chip cr-chip-ig" href={instagramUrl(o.instagram)} target="_blank" rel="noreferrer" aria-label={`Abrir o Instagram de ${o.partner}`}><Icon name="instagram" size={16} />Ver no Instagram · @{o.instagram}</a></span>}
        <div className="cr-chips">
          {o.isNew && <span className="cr-chip"><Icon name="sparkles" size={15} />Nova no clube</span>}
          <span className="cr-chip"><Icon name="calendar" size={15} />{o.when}{!o.availableNow && o.validToday && o.remaining > 0 ? ' · vale mais tarde hoje' : ''}</span>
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
        {!confirm && <CrError error={a.error} />}
      </div>
      <div className="cr-cta">
        <button className="cr-btn cr-btn-primary cr-btn-block" disabled={a.busy || o.remaining === 0 || !o.availableNow} onClick={() => setConfirm(true)}>
          <Icon name="qr" size={20} />{o.remaining === 0 ? 'Já utilizado' : !o.availableNow ? 'Disponível só nos dias e horários acima' : 'Usar agora no balcão'}
        </button>
        <p className="cr-note">Gere o código só quando estiver no estabelecimento. Ele vale por 5 minutos.</p>
      </div>
      {confirm && (
        <div className="cr-sheet-back" onClick={closeConfirm}>
          <div ref={dialog} tabIndex={-1} className="cr-sheet" role="dialog" aria-modal="true" aria-label={`Você está no ${o.partner}?`} onClick={e => e.stopPropagation()}>
            <span className="alca" aria-hidden="true" />
            <h2 className="cr-h2">Você está no {o.partner}?</h2>
            <p className="cr-muted" style={{ margin: 0, fontSize: 15 }}>Gere o código só quando for mostrar no balcão. Ele vale por poucos minutos e o uso só conta quando o parceiro confirmar.</p>
            <button className="cr-btn cr-btn-primary cr-btn-block" disabled={a.busy} onClick={gen}><Icon name="qr" size={20} />{a.busy ? 'Gerando…' : 'Estou aqui, gerar código'}</button>
            <CrError error={a.error} />
            <button className="cr-link" disabled={a.busy} onClick={closeConfirm}>Agora não</button>
          </div>
        </div>
      )}
    </CrApp>
  );
}

function Cupom({ coupon, offer, onClose, onRenew, renewing, renewError }: { coupon: { challengeId: string; qr: string; shortCode: string; expiresAt: number }; offer: Offer; onClose: () => void; onRenew: () => void; renewing: boolean; renewError: string | null }) {
  const [svg, setSvg] = useState('');
  const [qrFailed, setQrFailed] = useState(false);
  const [network, setNetwork] = useState(false);
  const [check, setCheck] = useState(0);
  const [left, setLeft] = useState(Math.max(0, coupon.expiresAt - Date.now()));
  const [status, setStatus] = useState<{ status: string; receipt: Receipt | null; survey?: boolean }>({ status: 'ISSUED', receipt: null });
  useEffect(() => {
    let active = true;
    setSvg('');
    // Código curto aparece imediatamente; gerador gráfico baixa só ao abrir o cupom.
    void import('qrcode').then(m => m.default.toString(coupon.qr, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' })).then(
      value => { if (active) setSvg(value); },
      () => { if (active) setQrFailed(true); },
    );
    return () => { active = false; };
  }, [coupon.qr]);
  useEffect(() => {
    const t = setInterval(() => setLeft(Math.max(0, coupon.expiresAt - Date.now())), 1000);
    let stop = false, timer: ReturnType<typeof setTimeout>;
    let abort: AbortController | undefined;
    const poll = async () => {
      if (stop) return;
      const request = new AbortController(); abort = request;
      const deadline = setTimeout(() => request.abort(), 10000);
      try {
        const s = await api<{ status: string; receipt: Receipt | null; survey?: boolean }>('GET', `/api/challenges/${coupon.challengeId}`, undefined, request.signal);
        if (stop) return;
        setStatus(s); setNetwork(false); if (s.status !== 'ISSUED') return;
      } catch { if (!stop) setNetwork(true); }
      finally { clearTimeout(deadline); }
      if (!stop) timer = setTimeout(poll, 2500);
    };
    void poll();
    return () => { stop = true; abort?.abort(); clearInterval(t); clearTimeout(timer); };
  }, [coupon, check]);
  if (status.status === 'USED' && status.receipt) {
    const r = status.receipt;
    return (
      <CrApp noite motionKey="resgate">
        <div className="cr-scroll" style={{ paddingTop: 'calc(20px + env(safe-area-inset-top))' }}>
          <div className="cr-topbar"><RoundBack to={onClose} label="Fechar" icon="x" /><h1 className="t">Resgate</h1></div>
          <div className="cr-okmark"><Icon name="check" size={48} /></div>
          <h2 className="cr-h1" style={{ textAlign: 'center' }}>Cupom utilizado</h2>
          <p style={{ margin: 0, textAlign: 'center' }}>{r.partner} confirmou seu {r.offerTitle} em {dateTime(r.at)}. Bom rolê!</p>
          <TicketGrande cor={offer.category_color} category={offer.category} partner={offer.partner} logo={offer.partner_logo} title={offer.title} type={offer.type} value={offer.value} rasgado>
            <div style={{ alignSelf: 'stretch', textAlign: 'left' }}>
              <div className="cr-kv"><span>Comprovante</span><b className="cr-anton" style={{ fontSize: 20 }}>{r.receiptCode}</b></div>
              <div className="cr-kv"><span>Local</span><b>{r.location}</b></div>
              <div className="cr-kv"><span>Uso</span><b>{r.useNumber} de {r.usageLimit}</b></div>
            </div>
            <Carimbo>Utilizado</Carimbo>
          </TicketGrande>
          {status.survey && <PesquisaRapida redemptionId={r.redemptionId} partner={r.partner} />}
          <button className="cr-btn cr-btn-primary cr-btn-block" onClick={onClose}>Concluir</button>
        </div>
      </CrApp>
    );
  }
  const expired = left === 0 || status.status === 'EXPIRED' || status.status === 'INVALIDATED';
  const mm = String(Math.floor(left / 60000)).padStart(2, '0'), ss = String(Math.floor(left / 1000) % 60).padStart(2, '0');
  return (
    <CrApp noite motion={false} motionKey="codigo">
      <div className="cr-scroll" style={{ paddingTop: 'calc(20px + env(safe-area-inset-top))', gap: 18 }}>
        <div className="cr-topbar"><RoundBack to={onClose} label="Fechar" icon="x" /><h1 className="t">Mostre ao atendente</h1></div>
        <TicketGrande cor={offer.category_color} category={offer.category} partner={offer.partner} logo={offer.partner_logo} title={offer.title} type={offer.type} value={offer.value}>
            {expired ? <>
              <p className="cr-alert" style={{ margin: 0 }}>{status.status === 'EXPIRED' || status.status === 'INVALIDATED' ? 'Este código não está mais válido. Gere outro no balcão.' : 'O tempo do código terminou. Confira a confirmação do atendente antes de gerar outro.'}</p>
              <button className="cr-btn cr-btn-primary cr-btn-block" disabled={renewing || network || status.status === 'ISSUED'} onClick={onRenew}><Icon name="qr" size={20} />{renewing ? 'Gerando…' : 'Gerar novo código'}</button>
              {status.status === 'ISSUED' && <button type="button" className="cr-link" onClick={() => setCheck(n => n + 1)}>Consultar confirmação</button>}
              <CrError error={renewError} />
            </> : <>
              {svg ? <div className="cr-qr"><div className="code-svg" aria-label="QR code do cupom" role="img" dangerouslySetInnerHTML={{ __html: svg }} /></div> : <p role="status" className="cr-caption">{qrFailed ? 'QR indisponível. Use o código abaixo.' : 'Preparando QR Code…'}</p>}
              <p className="cr-code" aria-label="Código do cupom">{coupon.shortCode.split('').join(' ')}</p>
              <span className="cr-caption cr-muted" style={{ marginTop: -6 }}>Se o leitor falhar, o atendente digita o código</span>
            </>}
        </TicketGrande>
        {network && <div className="cr-alert" role="status">Sem confirmação do servidor. Não considere o uso concluído até receber o comprovante.<button type="button" className="cr-link" onClick={() => setCheck(n => n + 1)}>Consultar novamente</button></div>}
        {!expired && <span className="cr-timer" role="timer"><Icon name="clock" size={18} /> Código válido por {mm}:{ss}</span>}
        <div className="cr-alert" style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <Icon name="shield" />
          <span className="cr-caption">Uso único. Depois de confirmado pelo parceiro, este código não vale de novo, mesmo em outro aparelho.</span>
        </div>
        <button className="cr-btn cr-btn-ghost cr-btn-block" disabled={renewing} onClick={onClose}>Fechar código</button>
        {(network || renewError || expired) && <SupportLink />}
      </div>
    </CrApp>
  );
}

type Resgates = { redemptions: Array<{ id: string; receiptCode: string; at: number; reversed: boolean; title: string; partner: string; location: string; type: string | null; value: number | null; photo: string | null; logo?: string | null; category: string; categoryColor: TicketCor }>; estimatedSavingsCents: number };
function Economia({ data }: { data: Resgates }) {
  const n = data.redemptions.filter(r => !r.reversed).length;
  return data.estimatedSavingsCents > 0
    ? <div className="cr-destaque"><div><div className="k">Economia estimada nos seus rolês</div><div className="v">{brl(data.estimatedSavingsCents)}</div></div><span className="m">em {n} {n === 1 ? 'rolê' : 'rolês'}</span></div>
    : <div className="cr-destaque"><div><div className="k">Resgates</div><div className="v">{n}</div></div><span className="m">{n ? 'bom rolê!' : 'o primeiro tá te esperando'}</span></div>;
}

function Uso() {
  const l = useView<Resgates>('/api/redemptions');
  const rs = l.data?.redemptions ?? [];
  return (
    <>
      <Head title="Histórico" lifted />
      <div className="cr-scroll lift">
        {l.loading && <CrLoading />}
        <CrError error={l.error} onRetry={l.reload} />
        {l.data && <>
          <Economia data={l.data} />
          {/* DEC-055: os mesmos tickets do "Usar cupom", já com o canhoto destacado. */}
          {rs.length ? <div className="cr-stack" role="list" aria-label="Cupons usados">
            {rs.map(r => (
              <TicketMini key={r.id} cor={r.categoryColor} partner={r.partner} photo={r.photo} logo={r.logo} title={r.title} type={r.type} value={r.value} rasgado
                label={`${r.partner}: ${r.title}. ${r.reversed ? 'Estornado' : 'Utilizado'} em ${dateTime(r.at)}. Comprovante ${r.receiptCode}.`}
                meta={<>{dateTime(r.at)} · {r.location}<br />Comprovante {r.receiptCode}</>}
                carimbo={r.reversed ? <Carimbo tone="estorno">Estornado</Carimbo> : <Carimbo>Utilizado</Carimbo>} />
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
  const [sugerir, setSugerir] = useState(false);
  const l = useView<Resgates>('/api/redemptions');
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
          {plan && <Notificacoes />}
          <EmailNovidades />
          {plan && <button className="cr-row" onClick={() => setSugerir(true)}><Icon name="plus" /><div className="grow">Sugerir um lugar para o clube</div><Icon name="right" /></button>}
          {me.operatorLocations > 0 && <a className="cr-row" href="#/parceiro"><Icon name="scan" /><div className="grow">Validar cupom (parceiro)</div><Icon name="right" /></a>}
          {me.admin && <a className="cr-row" href="#/admin"><Icon name="chart" /><div className="grow">Painel administrativo</div><Icon name="right" /></a>}
          <a className="cr-row" href="#/cancelamento"><Icon name="card" /><div className="grow">Ajuda com cancelamento e reembolso</div><Icon name="right" /></a>
          <div className="cr-row"><Icon name="info" /><div className="grow"><SupportLink /></div></div>
          <a className="cr-row" href="#/termos"><Icon name="shield" /><div className="grow">Privacidade e termos</div><Icon name="right" /></a>
          <button className="cr-row danger" onClick={logout}><Icon name="logout" /><div className="grow">Sair</div></button>
        </nav>
        <Foot />
      </div>
      {sugerir && plan && <SugestaoSheet citySlug={plan.city_slug} onClose={() => setSugerir(false)} />}
    </>
  );
}

/** Novidades e lembretes por e-mail: a pessoa liga/desliga a qualquer momento (o mesmo vale pelo link do rodapé do e-mail). */
function EmailNovidades() {
  const l = useLoad(() => get<{ marketing: boolean }>('/api/me/email'));
  const a = useAction();
  const [on, setOn] = useState<boolean | null>(null);
  const v = on ?? l.data?.marketing;
  if (v === undefined) return null;
  const toggle = async () => { const r = await a.run(() => post<{ marketing: boolean }>('/api/me/email', { marketing: !v })); if (r) setOn(r.marketing); };
  return (
    <div className="cr-row">
      <Icon name="mail" />
      <div className="grow"><span>Novidades por e-mail</span><span className="sub">{a.error ?? (v ? 'Lembretes e novidades do clube' : 'Desligado. Recibos e avisos importantes continuam')}</span></div>
      <button type="button" className="cr-switch" role="switch" aria-checked={v} aria-label="Novidades por e-mail" disabled={a.busy} onClick={toggle}><span /></button>
    </div>
  );
}

/** Linha "Notificações" da conta (DEC-045): liga/desliga neste aparelho. */
function Notificacoes() {
  const p = usePush();
  if (p.state === 'unsupported') return null;
  const sub = p.state === 'on' ? 'Ligadas neste aparelho' : p.state === 'install' ? 'No iPhone, instale o app na tela inicial para receber' : p.state === 'denied' ? 'Bloqueadas nas configurações do navegador' : 'Novidades e aviso de fim da edição';
  return (
    <div className="cr-row">
      <Icon name="bell" />
      <div className="grow"><span>Notificações</span><span className="sub">{p.error ?? sub}</span></div>
      {(p.state === 'on' || p.state === 'off' || p.state === 'busy') && (
        <button type="button" className="cr-switch" role="switch" aria-checked={p.state === 'on'} aria-label="Notificações neste aparelho" disabled={p.state === 'busy'}
          onClick={() => (p.state === 'on' ? p.disable() : p.enable())}><span /></button>
      )}
    </div>
  );
}

/**
 * Convite ao entrar (pedido do Kaue, 11/12): primeiro adicionar à tela inicial; depois de instalado, ligar as notificações.
 * Discreto, só com toque (nunca pede permissão sozinho) e não volta para quem instalou, ligou ou tocou em "Agora não".
 */
function Convite() {
  const inst = useInstalar();
  const p = usePush();
  const [fechado, setFechado] = useState(() => ({ instalar: localStorage.getItem('cdr-convite-instalar') === '1', push: localStorage.getItem('cdr-push-convite') === '1' }));
  const fechar = (k: 'instalar' | 'push') => { localStorage.setItem(k === 'instalar' ? 'cdr-convite-instalar' : 'cdr-push-convite', '1'); setFechado(f => ({ ...f, [k]: true })); };
  if (inst.needed && !fechado.instalar) {
    return (
      <div className="cr-convite" role="region" aria-label="Adicionar à tela inicial">
        <img src={LOGO} alt="" width={40} height={38} />
        <div className="grow">
          <b>Coloque o clube na tela inicial</b>
          {inst.canPrompt
            ? <span>Abre como app, num toque, e recebe os avisos de novidades.</span>
            : inst.ios
              ? <span>No Safari, toque em <b>Compartilhar</b> <Icon name="share" size={15} /> e depois em <b>Adicionar à Tela de Início</b>. Assim ele abre como app e pode receber notificações.</span>
              : <span>No menu do navegador <b>⋮</b>, toque em <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>.</span>}
        </div>
        <div className="acoes">
          {inst.canPrompt && <button type="button" className="cr-btn cr-btn-primary" onClick={() => void inst.prompt()}>Instalar</button>}
          <button type="button" className="cr-link" onClick={() => fechar('instalar')}>{inst.canPrompt ? 'Agora não' : 'Entendi'}</button>
        </div>
      </div>
    );
  }
  if (fechado.push || p.state !== 'off') return null;
  return (
    <div className="cr-convite" role="region" aria-label="Notificações">
      <Icon name="bell" size={22} />
      <div className="grow"><b>Fique sabendo das novidades</b><span>Avisamos quando entra parceiro novo e antes da edição acabar.</span>{p.error && <span role="alert">{p.error}</span>}</div>
      <div className="acoes">
        <button type="button" className="cr-btn cr-btn-primary" onClick={() => void p.enable()}>Ativar</button>
        <button type="button" className="cr-link" onClick={() => fechar('push')}>Agora não</button>
      </div>
    </div>
  );
}

/** "Sugira um lugar" (DEC-047): fim do catálogo e na conta. */
function SugerirLugar({ citySlug }: { citySlug: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="cr-card sombra cr-pad cr-stack" style={{ alignItems: 'flex-start' }}>
        <b className="cr-title" style={{ fontSize: 18 }}>Sentiu falta de algum lugar?</b>
        <span className="cr-caption cr-muted">Conta pra gente onde você queria ver o clube. As sugestões ajudam a escolher os próximos parceiros.</span>
        <button type="button" className="cr-btn cr-btn-quiet" onClick={() => setOpen(true)}><Icon name="plus" size={18} />Sugerir um lugar</button>
      </div>
      {open && <SugestaoSheet citySlug={citySlug} onClose={() => setOpen(false)} />}
    </>
  );
}
function SugestaoSheet({ citySlug, onClose }: { citySlug: string; onClose: () => void }) {
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [done, setDone] = useState(false);
  const a = useAction();
  const dialog = useDialogFocus<HTMLFormElement>(true, onClose);
  const send = async (e: React.FormEvent) => { e.preventDefault(); if (await a.run(() => post('/api/suggestions', { city: citySlug, name, note: note || undefined }))) setDone(true); };
  // Fora da área rolável: senão a navegação flutuante fica por cima da folha.
  return createPortal(
    <div className="cr-sheet-back" onClick={onClose}>
      <form ref={dialog} tabIndex={-1} className="cr-sheet" role="dialog" aria-modal="true" aria-label="Sugerir um lugar" onClick={e => e.stopPropagation()} onSubmit={send}>
        <span className="alca" aria-hidden="true" />
        {done ? <>
          <h2 className="cr-h2">Valeu pela dica!</h2>
          <p className="cr-muted" style={{ margin: 0, fontSize: 15 }}>Sua sugestão chegou para a equipe do clube.</p>
          <button type="button" className="cr-btn cr-btn-primary cr-btn-block" onClick={onClose}>Fechar</button>
        </> : <>
          <h2 className="cr-h2">Sugerir um lugar</h2>
          <label className="cr-field"><span>Nome do lugar</span><input value={name} maxLength={80} required placeholder="Ex.: Pastelaria da Praça" onChange={e => setName(e.target.value)} /></label>
          <label className="cr-field"><span>Por que ele? (opcional)</span><input value={note} maxLength={300} placeholder="Ex.: melhor pastel da cidade" onChange={e => setNote(e.target.value)} /></label>
          <CrError error={a.error} />
          <button className="cr-btn cr-btn-primary cr-btn-block" disabled={name.trim().length < 2 || a.busy}>{a.busy ? 'Enviando…' : 'Enviar sugestão'}</button>
          <button type="button" className="cr-link" onClick={onClose}>Cancelar</button>
        </>}
      </form>
    </div>,
    document.body,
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

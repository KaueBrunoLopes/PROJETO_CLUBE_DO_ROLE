import { useEffect, useMemo, useRef, useState } from 'react';
import { preload } from 'react-dom';
import { api, get, post } from '../api';
import { brl, date, useAction, useLoad } from '../ui';
import { Foto, TicketMini } from '../ticket';
import { isTicketCor, suggestTicketCor } from '../../shared/categorias';
import { Brand, Categorias, CrApp, CrError, CrLoading, Head, LOGO, Passos, Tag, arte, initials } from '../cliente';
import { Icon } from '../icons';
import { RodapeVenda } from '../rodape';
import { Bairros, Mapa, PertoBar, distanceLabel, districtsOf, usePerto, useGeoConfig, type GeoLoc, type MapPoint } from '../perto';
import { byProximity, isValidLatLng } from '../../shared/geo';
import { useTurnstile } from '../turnstile';

export type Edition = { id: string; name: string; validFrom: number; validUntil: number; saleStartsAt: number; saleEndsAt: number; priceCents: number; maxInstallments: number; onSale: boolean };
export type City = { id: string; slug: string; name: string; uf: string; editions: Edition[] };
type Partner = { id: string; name: string; description: string | null; instagram: string | null; photo?: string | null; logo?: string | null; featured?: boolean; category: string; offers: Array<{ id?: string; title: string; kind: string; value?: number | null; isNew?: boolean }>; categoryColor?: string; locations: Array<GeoLoc & { id: string }> };
type Catalog = { city: { name: string }; partners: Partner[]; estimatedCents?: number | null; estimatedOffers?: number; priceHook?: string | null; instagram?: string | null };

const DAY = 86400000;

/** Meses de validade da edição (arredondado). Base do "equivale a R$ X por mês" (DEC-053). */
export function editionMonths(e: Pick<Edition, 'validFrom' | 'validUntil'>): number {
  return Math.round((e.validUntil - e.validFrom) / DAY / 30.44);
}
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const igUrl = (h: string) => `https://www.instagram.com/${h.replace(/^@/, '')}/`;

/**
 * Página de venda (V2, DEC-049..054): topo com prova ao vivo, preço com valor por mês e economia estimada,
 * por que assinar, como funciona, parceiros, presente, compartilhar, dúvidas e Instagram do clube.
 * Barra fixa de compra aparece quando o cartão de preço sai da tela (um só botão sol visível por vez).
 * Venda fechada: lista "Avise-me" (DEC-052). Em telas largas, duas colunas com o preço fixo ao lado.
 */
/** Vitrine curta para a página não ficar gigante; "Ver todos" abre o resto. */
const VITRINE_LIMITE = 5;

const PORTRAIT = '/marca/apresentador-clube.webp';
type SaleData = { city?: City; catalog: Catalog | null };

/** Dados comerciais obrigatórios antes de revelar a página; sessão e mapa não bloqueiam a venda. */
export function Venda({ loggedIn }: { loggedIn?: boolean }) {
  preload(PORTRAIT, { as: 'image', fetchPriority: 'high' });
  preload(LOGO, { as: 'image' });
  // DEC-040: contador anônimo, independente do carregamento.
  useEffect(() => { void fetch('/api/public/visit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"page":"venda"}', keepalive: true }).catch(() => undefined); }, []);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ data?: SaleData; error?: unknown }>({});
  useEffect(() => {
    const abort = new AbortController();
    let active = true;
    const timer = window.setTimeout(() => abort.abort(), 15000);
    void (async () => {
      const cities = await api<{ cities: City[] }>('GET', '/api/public/cities', undefined, abort.signal);
      const city = cities.cities[0];
      const catalog = city ? await api<Catalog>('GET', `/api/public/catalog?city=${city.slug}`, undefined, abort.signal) : null;
      if (active) setState({ data: { city, catalog } });
    })().catch(error => { if (active) setState({ error }); }).finally(() => window.clearTimeout(timer));
    return () => { active = false; window.clearTimeout(timer); abort.abort(); };
  }, [attempt]);
  if (state.error) return <CrApp className="venda vd-load-error"><div className="cr-scroll"><CrError error={state.error} onRetry={() => { setState({}); setAttempt(n => n + 1); }} /><a className="cr-btn cr-btn-quiet" href="#/conta">Acessar minha conta</a></div></CrApp>;
  if (!state.data) return <CrApp className="venda"><CrLoading label="Carregando página de vendas…" /></CrApp>;
  return <VendaOpening data={state.data} loggedIn={loggedIn} />;
}

/** Monta a página fora da vista, usando as próprias imagens do DOM (sem download duplicado).
 * Só revela após decodificar imagens iniciais e fontes. Um ativo lento nunca prende a venda.
 */
function VendaOpening({ data, loggedIn }: { data: SaleData; loggedIn?: boolean }) {
  const stage = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true;
    const finish = () => { if (active) { active = false; window.clearTimeout(timer); setReady(true); } };
    const timer = window.setTimeout(finish, 6000);
    const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const prepare = async () => {
      await frame();
      while (active && stage.current) {
        const images = Array.from(stage.current.querySelectorAll('img'));
        // A vitrine inicial já é limitada a cinco tickets; a lista expandida segue lazy.
        images.forEach(img => { img.loading = 'eager'; });
        await Promise.allSettled([
          ...images.map(img => img.decode()),
          document.fonts?.ready ?? Promise.resolve(),
        ]);
        // O fallback de uma imagem com erro pode montar uma segunda imagem.
        await frame();
        await frame();
        if (!active) return;
        if (Array.from(stage.current?.querySelectorAll('img') ?? []).every(img => images.includes(img))) break;
      }
      finish();
    };
    void prepare().catch(finish);
    return () => { active = false; window.clearTimeout(timer); };
  }, []);
  return <>
    {!ready && <CrApp className="venda"><CrLoading label="Carregando página de vendas…" /></CrApp>}
    <div ref={stage} className={ready ? undefined : 'vd-preparing'} inert={!ready} aria-hidden={ready ? undefined : true}>
      <VendaConteudo {...data} loggedIn={loggedIn} ready={ready} />
    </div>
  </>;
}

function VendaConteudo({ city, catalog, loggedIn, ready }: SaleData & { loggedIn?: boolean; ready: boolean }) {
  const edition = city?.editions.find(e => e.onSale) ?? city?.editions[0];
  const [cat, setCat] = useState<string | null>(null);
  const all = catalog?.partners ?? [];
  const cats = useMemo(() => [...new Set(all.map(p => p.category))], [all]);
  // DEC-036: o visitante também vê o que há perto (distância calculada só no aparelho, DEC-037).
  const perto = usePerto();
  const geo = useGeoConfig();
  const [bairro, setBairro] = useState<string | null>(null);
  const [radius, setRadius] = useState<number | null>(null);
  const [view, setView] = useState<'lista' | 'mapa'>('lista');
  const [verTodos, setVerTodos] = useState(false);
  const bairros = useMemo(() => districtsOf(all.flatMap(p => p.locations ?? [])), [all]);
  const filtered = all.filter(p => (!cat || p.category === cat) && (!bairro || (p.locations ?? []).some(l => l.district?.trim() === bairro)));
  const near = perto.status === 'on' && perto.origin ? byProximity(filtered, perto.origin, p => p.locations ?? [], radius) : null;
  const partners = near ? near.map(n => n.item) : filtered;
  const totalVitrine = partners.reduce((n, p) => n + p.offers.length, 0);
  const km = new Map(near?.map(n => [n.item.id, n.km]) ?? []);
  const points: MapPoint[] = view === 'mapa' ? partners.flatMap(p => (p.locations ?? []).filter(l => isValidLatLng(l)).map(l => ({
    id: l.id, lat: l.lat!, lng: l.lng!, title: p.name, subtitle: `${l.district ?? l.name} — ${p.offers.map(o => o.title).join(' · ')}`, dest: l,
  }))) : [];
  const offers = all.reduce((n, p) => n + p.offers.length, 0);
  const instagram = catalog?.instagram ?? null;
  const onSale = !!edition?.onSale;

  // Barra fixa: só quando o cartão de preço não está visível.
  const priceRef = useRef<HTMLDivElement | null>(null);
  const [priceVisible, setPriceVisible] = useState(true);
  useEffect(() => {
    const el = priceRef.current;
    if (!ready || !el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setPriceVisible(!!e?.isIntersecting), { threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, [edition?.id, ready]);

  // Parcela "ou Nx de R$ X": preço ÷ parcelas da edição (arredonda para cima, nunca promete menos do que cobra).
  const parcela = edition && edition.maxInstallments > 1 ? Math.ceil(edition.priceCents / edition.maxInstallments) : null;
  const parcelas = edition && edition.maxInstallments > 1 ? `Pix ou cartão em até ${edition.maxInstallments}x` : 'Pix ou cartão';

  return (
    <CrApp className="venda" motion={ready} cta={ready && onSale && !priceVisible}>
      <Head scene="cidade">
        <Brand right={<a className="cr-pill-link" href="#/conta">{loggedIn ? 'Minha conta' : 'Entrar'}</a>} />
        <div className="vd-hero">
          <div className="vd-hero-copy">
            <h1 className="cr-greet vd-titulo">Seu rolê com desconto nos melhores lugares{city ? ` de ${city.name}` : ' da cidade'}</h1>
            <p className="vd-sub">Assine, escolha o parceiro e mostre o código no balcão. Simples assim.</p>
          </div>
          <div className="vd-hero-portrait">
            <span className="cr-sun vd-portrait-sun" aria-hidden="true" />
            <img src={PORTRAIT} alt="Apresentador do Clube do Rolê" width={720} height={960} fetchPriority="high" decoding="async" onError={e => { e.currentTarget.style.visibility = 'hidden'; }} />
          </div>
        </div>
        {offers > 0 && <p className="vd-prova"><Icon name="star" size={16} />{plural(all.length, 'parceiro', 'parceiros')} · {plural(offers, 'benefício', 'benefícios')}</p>}
        <FaixaParceiros partners={all.filter(p => p.featured)} />
        {offers > 0 && <button className="cr-link vd-discover" onClick={() => document.getElementById('parceiros')?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })}>Conheça os parceiros e benefícios <Icon name="right" size={16} /></button>}
      </Head>

      <div className="cr-scroll lift">
        <div className="vd-grid">
          <aside className="vd-side">
            {edition && (
              <div className="cr-price" ref={priceRef} id="preco">
                <div><Tag tone="sol">{edition.name}</Tag></div>
                <span className="vd-assine">Assine por</span>
                <span className="v">{brl(edition.priceCents)}</span>
                {parcela && <span className="vd-mes">ou <b>{edition.maxInstallments}x de {brl(parcela)}</b>{catalog?.priceHook && <> <span className="vd-hook">({catalog.priceHook})</span></>}</span>}
                {!!catalog?.estimatedCents && (
                  <p className="vd-economia"><Icon name="flame" size={18} /><span>Até <b>{brl(catalog.estimatedCents)}</b> de economia usando todos os benefícios</span></p>
                )}
                {onSale
                  ? <a className="cr-btn cr-btn-primary cr-btn-block" href={`#/comprar/${edition.id}`}>Quero ser do Clube</a>
                  : <><Tag>{edition.saleStartsAt > Date.now() ? `Vendas abrem em ${date(edition.saleStartsAt)}` : 'Vendas encerradas'}</Tag>{city && <AviseMe city={city.slug} />}</>}
                <span className="cr-caption cr-muted">Compra única, sem renovação automática.</span>
                <span className="cr-caption cr-muted">{parcelas}. Vale de {date(edition.validFrom)} até {date(edition.validUntil - 1)}.</span>
                <span className="cr-caption cr-muted vd-seguro"><Icon name="shield" size={16} /> Pagamento seguro pelo Asaas.</span>
              </div>
            )}
            {!edition && (
              <div className="cr-card sombra cr-pad cr-stack">
                <p className="cr-alert" style={{ margin: 0 }}>As vendas da próxima edição ainda não começaram.</p>
                {city && <AviseMe city={city.slug} />}
              </div>
            )}
            {onSale && edition && (
              <section className="vd-presente" aria-labelledby="presente">
                <span className="bola" aria-hidden="true"><Icon name="gift" size={26} /></span>
                <div className="cr-stack" style={{ gap: 6 }}>
                  <h2 id="presente" className="cr-h2">Dê o rolê de presente</h2>
                  <p>Você paga e recebe um código de ativação por e-mail. É só entregar: a pessoa ativa na conta dela e já começa a usar.</p>
                </div>
                <a className="cr-btn cr-btn-quiet cr-btn-block" href={`#/comprar/${edition.id}/presente`}><Icon name="gift" size={18} /> Dar de presente</a>
              </section>
            )}
          </aside>

          <div className="vd-main">
            <section className="cr-stack" aria-labelledby="por-que">
              <h2 id="por-que" className="cr-h2">Por que assinar</h2>
              <ul className="vd-motivos">
                <li><span className="bola bg-sol" aria-hidden="true"><Icon name="smartphone" size={22} /></span><div><b>Tudo no celular</b><span>Funciona direto no navegador e fica na tela inicial. Nada de baixar app de loja.</span></div></li>
                <li><span className="bola bg-ceu" aria-hidden="true"><Icon name="calendar" size={22} /></span><div><b>Vale a edição inteira</b><span>{edition ? `De ${date(edition.validFrom)} até ${date(edition.validUntil - 1)}, com ofertas novas entrando ao longo do caminho.` : 'Do início ao fim da edição, com ofertas novas entrando ao longo do caminho.'}</span></div></li>
                <li><span className="bola bg-brasa" aria-hidden="true"><Icon name="users" size={22} /></span><div><b>Leve companhia</b><span>No 2 por 1, quem vai com você aproveita junto. Só o titular gera o código.</span></div></li>
                <li><span className="bola bg-laranja" aria-hidden="true"><Icon name="shield" size={22} /></span><div><b>Pagamento seguro</b><span>{parcelas}, no ambiente seguro do Asaas. A nota fiscal chega automaticamente.</span></div></li>
              </ul>
            </section>

            <section className="cr-stack" aria-labelledby="como-funciona">
              <h2 id="como-funciona" className="cr-h2">Como funciona</h2>
              <Passos items={['Assine com Pix ou cartão, no ambiente seguro do Asaas', 'Escolha o benefício e veja regras, dias e horários', 'Gere o código no balcão e o atendente confirma']} />
            </section>

            {catalog && <section className="cr-stack" aria-labelledby="parceiros">
              <div className="cr-sec"><h2 id="parceiros">Parceiros do Clube do Rolê</h2></div>
              <span className="cr-caption cr-muted" style={{ marginTop: -6 }}>{plural(all.length, 'parceiro', 'parceiros')} · {plural(offers, 'benefício', 'benefícios')}</span>
              {cats.length > 1 && <Categorias cats={cats} on={cat} set={setCat} cores={Object.fromEntries(all.map(p => [p.category, p.categoryColor ?? suggestTicketCor(p.category)]))} />}
              <PertoBar perto={perto} radii={geo.radiusKm} radius={radius} setRadius={setRadius} view={view} setView={setView} />
              {perto.status !== 'on' && <Bairros all={bairros} on={bairro} set={setBairro} />}
              {view === 'mapa' && <Mapa points={points} origin={perto.origin} styleUrl={geo.mapStyle} city={catalog.city.name} />}
              {view === 'lista' && <div className="cr-stack" role="list" aria-label="Benefícios dos parceiros">
                {/* Mesmo ticket do app (DEC-055/056): foto à esquerda e canhoto na cor da categoria. Só o resumo: regras completas são do assinante (DEC-020). */}
                {partners.flatMap(p => p.offers.map((o, i) => ({ p, o, i }))).slice(0, verTodos ? undefined : VITRINE_LIMITE).map(({ p, o, i }) => (
                  <TicketMini key={`${p.id}-${o.id ?? i}`} cor={isTicketCor(p.categoryColor) ? p.categoryColor : suggestTicketCor(p.category)} partner={p.name} photo={p.photo} logo={p.logo} title={o.title} type={o.kind} value={o.value ?? null}
                    label={`${p.name}: ${o.title}. ${p.category}.`}
                    meta={<>{km.get(p.id) != null && <span className="cr-dist">{distanceLabel(km.get(p.id))} · </span>}{p.category}{p.locations[0]?.district ? ` · ${p.locations[0].district}` : ''}</>}
                    tags={(o.isNew || p.instagram) ? <>
                      {o.isNew && <Tag tone="spray">Nova</Tag>}
                      {p.instagram && <a className="vd-ig" href={igUrl(p.instagram)} target="_blank" rel="noreferrer" aria-label={`Instagram de ${p.name}`}><Icon name="instagram" size={16} />@{p.instagram.replace(/^@/, '')}</a>}
                    </> : undefined} />
                ))}
                {!partners.length && <p className="cr-muted" style={{ textAlign: 'center' }}>Nenhum parceiro neste filtro.</p>}
              </div>}
              {view === 'lista' && totalVitrine > VITRINE_LIMITE && (
                <button type="button" className="cr-link vd-ver-todos" aria-expanded={verTodos} onClick={() => setVerTodos(v => !v)}>
                  {verTodos ? 'Ver menos' : `Ver todos os ${totalVitrine} benefícios`}
                </button>
              )}
              <p className="cr-note">Regras completas, dias e horários aparecem para assinantes.</p>
            </section>}

            <Compartilhar city={city?.name} parceiros={all.length} />

            <section className="cr-stack" aria-labelledby="duvidas">
              <h2 id="duvidas" className="cr-h2">Dúvidas frequentes</h2>
              <div className="cr-list cr-faq">
                <details><summary>Preciso baixar algum aplicativo?</summary><p>Não. O Clube do Rolê funciona no navegador do celular. Se quiser, adicione à tela inicial para abrir como um app.</p></details>
                <details><summary>Quando começa a valer?</summary><p>{edition ? `Esta edição vale de ${date(edition.validFrom)} até ${date(edition.validUntil - 1)}.` : 'Cada edição tem datas de início e fim informadas aqui na página.'} O acesso é liberado assim que o pagamento é confirmado.</p></details>
                <details><summary>Como posso pagar?</summary><p>{parcelas}, no checkout seguro do Asaas. A nota fiscal é enviada automaticamente.</p></details>
                <details><summary>Como uso no balcão?</summary><p>Escolha o benefício, toque em usar e mostre o código ao atendente. Ele confirma no celular dele e pronto: o desconto está garantido.</p></details>
                <details><summary>Quem pode usar?</summary><p>O titular da conta, maior de 18 anos. O acompanhante aproveita junto quando a regra do benefício permitir (por exemplo, 2 por 1), mas só o titular gera o código.</p></details>
                <details><summary>Quantas vezes posso usar cada benefício?</summary><p>Cada benefício mostra o limite de usos na edição. Em geral, uma vez por benefício.</p></details>
                {!!catalog?.estimatedCents && <details><summary>Como é calculada a economia estimada?</summary><p>Calculada com a economia média informada pelos parceiros em {plural(catalog.estimatedOffers ?? 0, 'benefício', 'benefícios')}, com todos os usos permitidos na edição. O valor real depende do que você consumir.</p></details>}
                <details><summary>Posso dar de presente?</summary><p>Pode. Em "Dar de presente" você paga e recebe um código de ativação por e-mail. Quem ganhar ativa o código na própria conta.</p></details>
                <details><summary>Já tenho uma conta. Como entro?</summary><p><a href="#/conta">Acesse sua conta</a> com um código enviado ao seu e-mail.</p></details>
                {instagram && <details><summary>Como falo com vocês?</summary><p>Mande uma mensagem no nosso Instagram: <a href={igUrl(instagram)} target="_blank" rel="noreferrer">@{instagram}</a>.</p></details>}
              </div>
            </section>

            {instagram && (
              <a className="vd-insta" href={igUrl(instagram)} target="_blank" rel="noreferrer">
                <Icon name="instagram" size={28} />
                <span><b>Siga @{instagram}</b><small>Novidades, parceiros novos e dúvidas pelo Instagram.</small></span>
                <Icon name="right" />
              </a>
            )}
          </div>
        </div>
      </div>
      <RodapeVenda city={city?.name} instagram={instagram} maxInstallments={edition?.maxInstallments} />

      {ready && onSale && edition && !priceVisible && (
        <div className="cr-cta vd-barra" role="region" aria-label="Comprar acesso">
          <div className="vd-barra-preco"><b>{brl(edition.priceCents)}</b><span>{parcela ? `ou ${edition.maxInstallments}x de ${brl(parcela)}` : edition.name}</span></div>
          <a className="cr-btn cr-btn-primary" href={`#/comprar/${edition.id}`}>Quero ser do Clube</a>
        </div>
      )}
    </CrApp>
  );
}

/**
 * DEC-058: faixa fina de logos dos parceiros marcados no painel, deslizando devagar no topo.
 * Adesivos redondos creme, bordas que somem nas pontas, pausa ao tocar/passar o mouse.
 * Com "reduzir movimento" no aparelho, vira uma fileira parada que rola com o dedo.
 */
function FaixaParceiros({ partners }: { partners: Partner[] }) {
  const track = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(true);
  const hasPartners = partners.length > 0;
  useEffect(() => {
    const el = track.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => setVisible(!!entry?.isIntersecting));
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasPartners]);
  if (!hasPartners) return null;
  // Repete até encher a largura de um computador; a segunda cópia fecha o laço sem emenda.
  const base: Partner[] = [];
  while (base.length < 12) base.push(...partners);
  const item = (p: Partner, i: number, copia: boolean) => (
    <li key={`${copia ? 'b' : 'a'}${i}`} className="vd-faixa-item" aria-hidden={copia || i >= partners.length ? true : undefined}>
      <Foto src={p.logo} className="vd-logo" alt={p.name}
        fallback={<Foto src={p.photo} className="vd-logo foto" alt={p.name} fallback={<span className={`vd-logo ini bg-${arte(p.name)}`} role="img" aria-label={p.name}>{initials(p.name)}</span>} />} />
    </li>
  );
  return (
    <div ref={track} className="vd-faixa" data-visible={visible ? 'true' : 'false'} style={{ '--vd-faixa-dur': `${base.length * 3.2}s` } as React.CSSProperties}>
            <div className="vd-faixa-trilho">
        <ul className="vd-faixa-lista" aria-label="Parceiros em destaque">
          {base.map((p, i) => item(p, i, false))}
          {base.map((p, i) => item(p, i, true))}
        </ul>
      </div>
    </div>
  );
}

/** A6 (DEC-051): compartilhar com um amigo. Compartilhamento nativo do celular; sem ele, WhatsApp e copiar link. */
function Compartilhar({ city, parceiros }: { city?: string; parceiros: number }) {
  const [copied, setCopied] = useState(false);
  const url = `${window.location.origin}/`;
  const text = `Conhece o Clube do Rolê${city ? ` ${city}` : ''}? ${parceiros > 0 ? `São ${plural(parceiros, 'parceiro', 'parceiros')} com 2 por 1 e descontos. ` : ''}Bora junto?`;
  const nativo = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const share = async () => { try { await navigator.share({ title: 'Clube do Rolê', text, url }); } catch { /* cancelado */ } };
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { /* sem permissão */ } };
  return (
    <section className="vd-share" aria-labelledby="compartilhar">
      <h2 id="compartilhar" className="cr-h2">Rolê bom é com a galera</h2>
      <p>Mande o Clube do Rolê para quem sempre topa sair com você.</p>
      <div className="vd-share-acoes">
        {nativo
          ? <button type="button" className="cr-btn cr-btn-quiet cr-btn-block" onClick={share}><Icon name="share" size={18} /> Mandar para um amigo</button>
          : <a className="cr-btn cr-btn-quiet cr-btn-block" href={`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`} target="_blank" rel="noreferrer"><Icon name="share" size={18} /> Mandar no WhatsApp</a>}
        <button type="button" className="cr-link" onClick={copy}><Icon name="copy" size={16} /> {copied ? 'Link copiado!' : 'Copiar link'}</button>
      </div>
      <span className="sr-only" role="status">{copied ? 'Link copiado' : ''}</span>
    </section>
  );
}

/** A7 (DEC-052): lista "Avise-me" quando a venda está fechada. Só e-mail, com consentimento; apagado após o aviso. */
function AviseMe({ city }: { city: string }) {
  const cfg = useLoad(() => get<{ turnstileSiteKey: string | null }>('/api/public/config'));
  const ts = useTurnstile(cfg.data?.turnstileSiteKey);
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [done, setDone] = useState(false);
  const a = useAction();
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await a.run(() => post('/api/public/waitlist', { city, email, consent: true, turnstileToken: ts.token }));
    ts.reset();
    if (ok) setDone(true);
  };
  if (done) return <p className="cr-alert ok" role="status" style={{ margin: 0 }}>Pronto! Avisamos você por e-mail assim que as vendas abrirem.</p>;
  return (
    <form className="cr-stack vd-avise" onSubmit={send} aria-labelledby="avise-titulo">
      <b id="avise-titulo"><Icon name="bell" size={18} /> Quer ser avisado quando abrir?</b>
      <label className="cr-field"><span>Seu e-mail</span><input type="email" required autoComplete="email" inputMode="email" placeholder="voce@exemplo.com" value={email} onChange={e => setEmail(e.target.value)} /></label>
      <label className="cr-check"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} required /><span>Quero receber um único e-mail quando as vendas abrirem. Depois do aviso, meu e-mail é apagado da lista.</span></label>
      {ts.el}
      <button className="cr-btn cr-btn-primary cr-btn-block" disabled={!consent || !email || !ts.ready || a.busy}>Avise-me</button>
      <CrError error={a.error} />
    </form>
  );
}

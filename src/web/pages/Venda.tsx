import { useEffect, useMemo, useState } from 'react';
import { get } from '../api';
import { brl, date, useLoad } from '../ui';
import { Brand, Categorias, CrApp, CrError, CrLoading, Foot, Head, Passos, Tag, Thumb } from '../cliente';
import { Icon } from '../icons';
import { Bairros, Mapa, PertoBar, distanceLabel, districtsOf, usePerto, useGeoConfig, type GeoLoc, type MapPoint } from '../perto';
import { byProximity, isValidLatLng } from '../../shared/geo';

export type Edition = { id: string; name: string; validFrom: number; validUntil: number; saleStartsAt: number; saleEndsAt: number; priceCents: number; maxInstallments: number; onSale: boolean };
export type City = { id: string; slug: string; name: string; uf: string; editions: Edition[] };
type Partner = { id: string; name: string; description: string | null; instagram: string | null; category: string; offers: Array<{ title: string; kind: string }>; locations: Array<GeoLoc & { id: string }> };
type Catalog = { city: { name: string }; partners: Partner[] };

const KIND: Record<string, string> = { '2POR1': '2 por 1', PERCENTUAL: 'Desconto', VALOR_FIXO: 'Desconto', COMBO: 'Combo' };

/** Página de venda (V2): cabeçalho escuro com a cena do logo, preço, como funciona, parceiros e dúvidas. */
export function Venda({ loggedIn }: { loggedIn?: boolean }) {
  // DEC-040: soma 1 no contador anônimo do dia (sem cookie, IP ou identificador). Falha é ignorada.
  useEffect(() => { void fetch('/api/public/visit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"page":"venda"}', keepalive: true }).catch(() => undefined); }, []);
  const cities = useLoad(() => get<{ cities: City[] }>('/api/public/cities'));
  const city = cities.data?.cities[0];
  const edition = city?.editions.find(e => e.onSale) ?? city?.editions[0];
  const catalog = useLoad(() => (city ? get<Catalog>(`/api/public/catalog?city=${city.slug}`) : Promise.resolve(null)), [city?.slug]);
  const [cat, setCat] = useState<string | null>(null);
  const all = catalog.data?.partners ?? [];
  const cats = useMemo(() => [...new Set(all.map(p => p.category))], [all]);
  // DEC-036: o visitante também vê o que há perto (distância calculada só no aparelho, DEC-037).
  const perto = usePerto();
  const geo = useGeoConfig();
  const [bairro, setBairro] = useState<string | null>(null);
  const [radius, setRadius] = useState<number | null>(null);
  const [view, setView] = useState<'lista' | 'mapa'>('lista');
  const bairros = useMemo(() => districtsOf(all.flatMap(p => p.locations ?? [])), [all]);
  const filtered = all.filter(p => (!cat || p.category === cat) && (!bairro || (p.locations ?? []).some(l => l.district?.trim() === bairro)));
  const near = perto.status === 'on' && perto.origin ? byProximity(filtered, perto.origin, p => p.locations ?? [], radius) : null;
  const partners = near ? near.map(n => n.item) : filtered;
  const km = new Map(near?.map(n => [n.item.id, n.km]) ?? []);
  const points: MapPoint[] = partners.flatMap(p => (p.locations ?? []).filter(l => isValidLatLng(l)).map(l => ({
    id: l.id, lat: l.lat!, lng: l.lng!, title: p.name, subtitle: `${l.district ?? l.name} — ${p.offers.map(o => o.title).join(' · ')}`, dest: l,
  })));
  const offers = all.reduce((n, p) => n + p.offers.length, 0);

  return (
    <CrApp>
      <Head scene="cidade">
        <Brand right={<a className="cr-pill-link" href="#/conta">{loggedIn ? 'Minha conta' : 'Entrar'}</a>} />
        <h1 className="cr-greet" style={{ fontSize: 28 }}>Seu rolê com desconto nos melhores lugares{city ? ` de ${city.name}` : ' da cidade'}</h1>
        <p style={{ margin: 0, maxWidth: 250, fontWeight: 600 }}>Assine, escolha o parceiro e mostre o código no balcão. Simples assim.</p>
      </Head>

      <div className="cr-scroll lift">
        {edition && (
          <div className="cr-price">
            <div><Tag tone="sol">{edition.name}</Tag></div>
            <span className="v">{brl(edition.priceCents)}</span>
            <span className="cr-caption cr-muted">
              {edition.maxInstallments > 1 ? `Pix ou cartão em até ${edition.maxInstallments}x. ` : 'Pix ou cartão. '}
              Vale de {date(edition.validFrom)} até {date(edition.validUntil - 1)}.
            </span>
            {edition.onSale ? <>
              <a className="cr-btn cr-btn-primary cr-btn-block" href={`#/comprar/${edition.id}`}>Quero meu acesso</a>
              <a className="cr-btn cr-btn-quiet cr-btn-block" href={`#/comprar/${edition.id}/presente`}><Icon name="gift" size={18} /> Dar de presente</a>
            </> : <Tag>Vendas abrem em {date(edition.saleStartsAt)}</Tag>}
          </div>
        )}
        {cities.loading && <CrLoading />}
        {!cities.loading && !edition && !cities.error && <p className="cr-alert">As vendas da próxima edição ainda não começaram. Volte em breve!</p>}
        <CrError error={cities.error} onRetry={cities.reload} />

        <section className="cr-stack" aria-labelledby="como-funciona">
          <h2 id="como-funciona" className="cr-h2">Como funciona</h2>
          <Passos items={['Assine com Pix ou cartão, no ambiente seguro do Asaas', 'Escolha o benefício e veja regras, dias e horários', 'Gere o código no balcão e o atendente confirma']} />
        </section>

        {catalog.data && <>
          <div className="cr-sec"><h2>Parceiros do Clube do Rolê</h2></div>
          <span className="cr-caption cr-muted" style={{ marginTop: -14 }}>{all.length} parceiros · {offers} benefícios</span>
          {cats.length > 1 && <Categorias cats={cats} on={cat} set={setCat} />}
          <PertoBar perto={perto} radii={geo.radiusKm} radius={radius} setRadius={setRadius} view={view} setView={setView} />
          {perto.status !== 'on' && <Bairros all={bairros} on={bairro} set={setBairro} />}
          {view === 'mapa' && <Mapa points={points} origin={perto.origin} styleUrl={geo.mapStyle} city={catalog.data.city.name} />}
          {view === 'lista' && <div className="cr-stack">
            {partners.map(p => (
              <article key={p.id} className="cr-orow" style={{ cursor: 'default' }}>
                <Thumb name={p.name} />
                <div className="body">
                  <b>{p.name}</b>
                  <span className="meta" style={{ whiteSpace: 'normal' }}>{km.get(p.id) != null && <span className="cr-dist">{distanceLabel(km.get(p.id))} · </span>}{p.offers.map(o => o.title).join(' · ')}</span>
                  <div className="tags">{[...new Set(p.offers.map(o => KIND[o.kind] ?? o.kind))].slice(0, 2).map(k => <Tag key={k} tone="sol">{k}</Tag>)}</div>
                </div>
              </article>
            ))}
            {!partners.length && <p className="cr-muted" style={{ textAlign: 'center' }}>Nenhum parceiro neste filtro.</p>}
          </div>}
          <p className="cr-note">Regras completas, dias e horários aparecem para assinantes.</p>
        </>}

        <section className="cr-stack" aria-labelledby="duvidas">
          <h2 id="duvidas" className="cr-h2">Dúvidas rápidas</h2>
          <div className="cr-list cr-faq">
            <details><summary>Quem pode usar?</summary><p>O titular da conta, maior de 18 anos. O acompanhante aproveita junto quando a regra do benefício permitir (por exemplo, 2 por 1), mas só o titular gera o código.</p></details>
            <details><summary>Quantas vezes posso usar cada benefício?</summary><p>Cada benefício mostra o limite de usos na edição. Em geral, uma vez por benefício.</p></details>
            <details><summary>E se eu me arrepender?</summary><p>Você pode cancelar em até 7 dias da compra e recebe o valor de volta, pela própria conta.</p></details>
            <details><summary>Já tenho uma conta. Como entro?</summary><p><a href="#/conta">Acesse sua conta</a> com um código enviado ao seu e-mail.</p></details>
          </div>
        </section>
        <Foot />
      </div>
    </CrApp>
  );
}

import { useMemo, useState } from 'react';
import { get } from '../api';
import { brl, date, useLoad } from '../ui';
import { CrApp, CrError, CrLoading, Foot, Tag, Thumb } from '../cliente';
import { Icon, Skyline, Sun, categoryIcon } from '../icons';

export type Edition = { id: string; name: string; validFrom: number; validUntil: number; saleStartsAt: number; saleEndsAt: number; priceCents: number; maxInstallments: number; onSale: boolean };
export type City = { id: string; slug: string; name: string; uf: string; editions: Edition[] };
type Catalog = { city: { name: string }; partners: Array<{ id: string; name: string; description: string | null; instagram: string | null; category: string; offers: Array<{ title: string; kind: string }> }> };

const KIND: Record<string, string> = { '2POR1': '2 por 1', PERCENTUAL: 'Desconto', VALOR_FIXO: 'Desconto', COMBO: 'Combo' };

/** Página de venda (jornada 1.1): faixa escura com sol, preço, parceiros e dúvidas. */
export function Venda({ loggedIn }: { loggedIn?: boolean }) {
  const cities = useLoad(() => get<{ cities: City[] }>('/api/public/cities'));
  const city = cities.data?.cities[0];
  const edition = city?.editions.find(e => e.onSale) ?? city?.editions[0];
  const catalog = useLoad(() => (city ? get<Catalog>(`/api/public/catalog?city=${city.slug}`) : Promise.resolve(null)), [city?.slug]);
  const [cat, setCat] = useState<string | null>(null);
  const all = catalog.data?.partners ?? [];
  const cats = useMemo(() => [...new Set(all.map(p => p.category))], [all]);
  const partners = all.filter(p => !cat || p.category === cat);
  const offers = all.reduce((n, p) => n + p.offers.length, 0);

  return (
    <CrApp>
      <section className="cr-hero">
        <Sun className="sun" />
        <Skyline />
        <div className="top">
          <a href="#/" aria-label="Clube do Rolê, início"><img className="cr-logo-img" src="/marca/clube-do-role-192.png" alt="" width={64} height={64} /></a>
          <a className="entrar" href="#/conta">{loggedIn ? 'Minha conta' : 'Entrar'}</a>
        </div>
        <h1>Seu rolê <em>com desconto</em> nos melhores lugares{city ? ` de ${city.name}` : ' da cidade'}</h1>
        <p>Assine, escolha o parceiro e mostre o código no balcão. Simples assim.</p>
        {edition && (
          <div className="cr-price">
            <div><Tag tone="member">{edition.name}</Tag></div>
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
        {!cities.loading && !edition && !cities.error && <p>As vendas da próxima edição ainda não começaram. Volte em breve!</p>}
        <CrError error={cities.error} onRetry={cities.reload} />
      </section>

      <div className="cr-scroll">
        <section className="cr-card cr-pad cr-steps" aria-label="Como funciona">
          <div className="cr-step"><span className="n">1</span><div><b>Assine</b><span>Pix ou cartão, em ambiente seguro do Asaas.</span></div></div>
          <div className="cr-step"><span className="n">2</span><div><b>Escolha</b><span>Veja os benefícios, regras, dias e horários no app.</span></div></div>
          <div className="cr-step"><span className="n">3</span><div><b>Mostre no balcão</b><span>Gere o código, o atendente confirma e pronto.</span></div></div>
        </section>

        {catalog.data && <>
          <div className="cr-sec"><h2>Parceiros do Clube do Rolê</h2><span className="cr-caption cr-muted">{all.length} parceiros · {offers} benefícios</span></div>
          {cats.length > 1 && (
            <div className="cr-cats" role="group" aria-label="Categorias">
              <button className={`cr-cat${!cat ? ' on' : ''}`} onClick={() => setCat(null)}><span className="tile"><Icon name="percent" size={24} /></span><span>Todos</span></button>
              {cats.map(c => <button key={c} className={`cr-cat${cat === c ? ' on' : ''}`} onClick={() => setCat(c)}><span className="tile"><Icon name={categoryIcon(c)} size={24} /></span><span>{c}</span></button>)}
            </div>
          )}
          <div className="cr-stack">
            {partners.map(p => (
              <article key={p.id} className="cr-card cr-offer" style={{ cursor: 'default' }}>
                <Thumb name={p.name} />
                <div className="body">
                  <div className="tags">{[...new Set(p.offers.map(o => KIND[o.kind] ?? o.kind))].slice(0, 2).map(k => <Tag key={k} tone="deal">{k}</Tag>)}</div>
                  <span className="name">{p.name}</span>
                  <span className="meta"><span>{p.offers.map(o => o.title).join(' · ')}</span></span>
                </div>
              </article>
            ))}
          </div>
          <p className="cr-note">Regras completas, dias e horários aparecem para assinantes.</p>
        </>}

        <section className="cr-card cr-pad cr-faq">
          <h2 className="cr-title" style={{ marginBottom: 4 }}>Dúvidas <span className="cr-marker" style={{ color: 'var(--laranja-ink)' }}>rápidas</span></h2>
          <details><summary>Quem pode usar?</summary><p>O titular da conta, maior de 18 anos. O acompanhante aproveita junto quando a regra do benefício permitir (por exemplo, 2 por 1), mas só o titular gera o código.</p></details>
          <details><summary>Quantas vezes posso usar cada benefício?</summary><p>Cada benefício mostra o limite de usos na edição. Em geral, uma vez por benefício.</p></details>
          <details><summary>E se eu me arrepender?</summary><p>Você pode cancelar em até 7 dias da compra e recebe o valor de volta, pela própria conta.</p></details>
          <details><summary>Já tenho uma conta. Como entro?</summary><p><a href="#/conta">Acesse sua conta</a> com um código enviado ao seu e-mail.</p></details>
        </section>
        <Foot />
      </div>
    </CrApp>
  );
}

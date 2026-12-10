import { useMemo, useState } from 'react';
import { get } from '../api';
import { Badge, brl, date, ErrorBox, Loading, useLoad } from '../ui';

export type Edition = { id: string; name: string; validFrom: number; validUntil: number; saleStartsAt: number; saleEndsAt: number; priceCents: number; maxInstallments: number; onSale: boolean };
export type City = { id: string; slug: string; name: string; uf: string; editions: Edition[] };
type Catalog = { city: { name: string }; partners: Array<{ id: string; name: string; description: string | null; instagram: string | null; category: string; offers: Array<{ title: string; kind: string }> }> };

const KIND: Record<string, string> = { '2POR1': '2 por 1', PERCENTUAL: 'Desconto', VALOR_FIXO: 'Desconto', COMBO: 'Combo' };

export function Venda() {
  const cities = useLoad(() => get<{ cities: City[] }>('/api/public/cities'));
  const city = cities.data?.cities[0];
  const edition = city?.editions.find(e => e.onSale) ?? city?.editions[0];
  const catalog = useLoad(() => (city ? get<Catalog>(`/api/public/catalog?city=${city.slug}`) : Promise.resolve(null)), [city?.slug]);
  const [cat, setCat] = useState<string | null>(null);
  const cats = useMemo(() => [...new Set((catalog.data?.partners ?? []).map(p => p.category))], [catalog.data]);
  const partners = (catalog.data?.partners ?? []).filter(p => !cat || p.category === cat);
  const offers = (catalog.data?.partners ?? []).reduce((n, p) => n + p.offers.length, 0);

  return (
    <>
      <section className="hero">
        <div>
          <p className="marker">o rolê ficou mais barato</p>
          <h1>Clube do Rolê{city ? <> <em>{city.name}</em></> : null}</h1>
          <p className="lead">Benefícios em bares, restaurantes, lazer e serviços da cidade. Você paga uma vez e usa a edição inteira, direto do celular.</p>
          {edition && (
            <div className="price-card">
              <div>
                <span className="muted">{edition.name}</span>
                <strong className="price">{brl(edition.priceCents)}</strong>
                {edition.maxInstallments > 1 && <span className="muted">em até {edition.maxInstallments}x no cartão ou Pix</span>}
                <span className="muted">Vale de {date(edition.validFrom)} até {date(edition.validUntil - 1)}</span>
              </div>
              {edition.onSale ? (
                <div className="stack">
                  <a className="btn primary block" href={`#/comprar/${edition.id}`}>Quero meu acesso</a>
                  <a className="btn quiet block" href={`#/comprar/${edition.id}/presente`}>Dar de presente</a>
                </div>
              ) : <Badge>Vendas abrem em {date(edition.saleStartsAt)}</Badge>}
            </div>
          )}
          {cities.loading && <Loading />}
          {!cities.loading && !edition && <p className="alert">As vendas da próxima edição ainda não começaram. Volte em breve!</p>}
          <ErrorBox error={cities.error} onRetry={cities.reload} />
        </div>
        <img className="hero-art" src="/marca/clube-do-role-512.png" alt="" width={280} height={280} />
      </section>

      <section className="steps">
        <div><b>1. Assine</b><span>Pague com Pix ou cartão, em ambiente seguro do Asaas.</span></div>
        <div><b>2. Escolha</b><span>Veja todos os benefícios, regras, dias e horários no app.</span></div>
        <div><b>3. Mostre no balcão</b><span>Gere o cupom, o atendente lê o QR e pronto.</span></div>
      </section>

      {catalog.data && (
        <section>
          <h2 className="h2">Quem participa</h2>
          <p className="muted">{catalog.data.partners.length} parceiros e {offers} benefícios em {catalog.data.city.name}. Regras completas aparecem para assinantes.</p>
          <div className="chips">
            <button className={`chip${!cat ? ' on' : ''}`} onClick={() => setCat(null)}>Todos</button>
            {cats.map(c => <button key={c} className={`chip${cat === c ? ' on' : ''}`} onClick={() => setCat(c)}>{c}</button>)}
          </div>
          <div className="grid">
            {partners.map(p => (
              <article key={p.id} className="card partner">
                <div className="row"><h3>{p.name}</h3><Badge tone="member">{p.category}</Badge></div>
                {p.description && <p className="muted">{p.description}</p>}
                <ul className="plain">{p.offers.map((o, i) => <li key={i}><Badge tone="deal">{KIND[o.kind] ?? o.kind}</Badge> {o.title}</li>)}</ul>
              </article>
            ))}
          </div>
        </section>
      )}

      <section className="faq">
        <h2 className="h2">Dúvidas rápidas</h2>
        <details><summary>Quem pode usar?</summary><p>O titular da conta, maior de 18 anos. O acompanhante aproveita junto quando a regra do benefício permitir (por exemplo, 2 por 1), mas só o titular gera o cupom.</p></details>
        <details><summary>Quantas vezes posso usar cada benefício?</summary><p>Cada benefício mostra o limite de usos na edição. Em geral, uma vez por benefício.</p></details>
        <details><summary>E se eu me arrepender?</summary><p>Você pode cancelar em até 7 dias da compra e recebe o valor de volta, pela própria conta.</p></details>
        <details><summary>Já tenho uma conta. Como entro?</summary><p><a href="#/conta">Acesse sua conta</a> com Google ou com um código enviado ao seu e-mail.</p></details>
      </section>
    </>
  );
}

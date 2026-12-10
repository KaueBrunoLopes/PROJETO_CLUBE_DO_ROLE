// Painel de indicadores do admin (Tooru). Filtros numa linha no topo valem para tudo abaixo.
// Fonte: GET /api/admin/metrics (agregado, sem dado pessoal). DEC-008b, DEC-040, DEC-042 (sem comparação com o impresso).
import { useMemo, useState } from 'react';
import { get } from '../api';
import { Badge, ErrorBox, Loading, Tabs, dateTime, useLoad } from '../ui';
import { BarList, Delta, Funnel, Heatmap, Kpi, Panel, TrendChart, downloadCsv, fmtBRL, fmtDay, fmtDuration, fmtInt, fmtMonth, fmtPct } from '../indicadores';

type Group = 'day' | 'week' | 'month';
type Sales = { n: number; revenue: number; gross: number; discount: number; gifts: number; promo: number };
type Uses = { n: number; users: number; savings: number; withRef: number };
type FunnelT = { started: number; paid: number; waiting: number; abandoned: number; failed: number; review: number };
type Subs = { total: number; purchase: number; gift: number; courtesy: number };
export type Metrics = {
  scope: { timezone: string; from: string; to: string; prevFrom: string; prevTo: string; group: Group; generatedAt: number };
  sales: Sales; salesPrev: Sales; refunds: { n: number; total: number }; refundsPrev: { n: number; total: number };
  funnel: FunnelT; funnelPrev: FunnelT; visits: { cur: number; prev: number }; signups: { cur: number; prev: number };
  payMix: Array<{ method: string; installments: boolean; n: number; total: number }>;
  subscribers: { active: number; activated: number; usesByActive: number; newSubs: Subs; newSubsPrev: Subs };
  uses: Uses; usesPrev: Uses; reversed: number; validationMedianMs: number | null; heat: number[][];
  series: Record<'sales' | 'revenue' | 'uses' | 'subs' | 'visits' | 'salesPrev' | 'revenuePrev' | 'usesPrev' | 'subsPrev' | 'visitsPrev', number[]> & { keys: string[]; prevKeys: string[] };
  partners: Array<{ id: string; name: string; category: string; uses: number; prev: number; users: number; lastAt: number | null; offers: number; operators: number }>;
  partnerSummary: { total: number; withUse: number; withOperator: number; top3Share: number };
  offers: Array<{ id: string; title: string; type: string; partner: string; status: string; uses: number; prev: number }>;
  categories: Array<{ category: string; n: number }>;
  editions: Array<{ id: string; name: string; city: string; status: string; priceCents: number; sold: number; refunded: number; revenue: number; subs: number; uses: number }>;
  promos: Array<{ code: string; n: number; discount: number }>;
  gifts: { issued: number; redeemed: number; waiting: number };
  health: Record<string, number | null>;
};
type City = { id: string; name: string };
type Edition = { id: string; city_id: string; city: string; name: string; validFrom: string; validUntil: string; saleStart: string };

const PRESETS: Array<[string, string]> = [['7', '7 dias'], ['30', '30 dias'], ['90', '90 dias'], ['mes', 'Este mês'], ['edicao', 'Edição inteira'], ['livre', 'Escolher datas']];
const METHOD: Record<string, string> = { PIX: 'Pix', CREDIT_CARD: 'Cartão', BOLETO: 'Boleto', UNDEFINED: 'Não informado', '?': 'Não informado' };
const OFFER_KIND: Record<string, string> = { '2POR1': '2 por 1', PERCENTUAL: 'Percentual', VALOR_FIXO: 'Valor fixo', COMBO: 'Combo' };
const todayLocal = () => new Date(Date.now() - 4 * 3600000).toISOString().slice(0, 10);
const shift = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const ratio = (a: number, b: number) => (b ? a / b : 0);

export function Indicadores() {
  const cities = useLoad(() => get<{ cities: City[] }>('/api/admin/cities'));
  const eds = useLoad(() => get<{ editions: Edition[] }>('/api/admin/editions'));
  const [city, setCity] = useState('');
  const [edition, setEdition] = useState('');
  const [preset, setPreset] = useState('30');
  const [custom, setCustom] = useState({ from: shift(todayLocal(), -29), to: todayLocal() });
  const [group, setGroup] = useState<Group>('day');
  const [tab, setTab] = useState<'geral' | 'vendas' | 'uso' | 'parceiros' | 'operacao'>('geral');

  const ed = eds.data?.editions.find(e => e.id === edition);
  const range = useMemo(() => {
    const t = todayLocal();
    if (preset === 'livre') return custom;
    if (preset === 'mes') return { from: `${t.slice(0, 8)}01`, to: t };
    if (preset === 'edicao' && ed) { const from = ed.saleStart < ed.validFrom ? ed.saleStart : ed.validFrom; return { from, to: ed.validUntil < t ? ed.validUntil : t < from ? from : t }; }
    const n = Number(preset) || 30;
    return { from: shift(t, -(n - 1)), to: t };
  }, [preset, custom, ed]);
  const qs = new URLSearchParams({ from: range.from, to: range.to, group, ...(city ? { city } : {}), ...(edition ? { edition } : {}) }).toString();
  const m = useLoad(() => get<Metrics>(`/api/admin/metrics?${qs}`), [qs]);
  const d = m.data;
  const edOptions = (eds.data?.editions ?? []).filter(e => !city || e.city_id === city);

  return (
    <section className="stack indicadores">
      <div className="row wrap">
        <div><h1 className="h2">Indicadores</h1>{d && <small className="muted">Atualizado em {dateTime(d.scope.generatedAt)} · comparação com {fmtDay(d.scope.prevFrom)} a {fmtDay(d.scope.prevTo)}</small>}</div>
        {d && <button className="btn quiet small" onClick={() => exportSummary(d)}>Exportar resumo (CSV)</button>}
      </div>
      <div className="filters" role="group" aria-label="Filtros dos indicadores">
        <label className="field">Período<select value={preset} onChange={e => setPreset(e.target.value)}>{PRESETS.map(([k, l]) => <option key={k} value={k} disabled={k === 'edicao' && !edition}>{l}{k === 'edicao' && !edition ? ' (escolha a edição)' : ''}</option>)}</select></label>
        {preset === 'livre' && <>
          <label className="field">De<input type="date" value={custom.from} max={custom.to} onChange={e => setCustom(c => ({ ...c, from: e.target.value }))} /></label>
          <label className="field">Até<input type="date" value={custom.to} min={custom.from} onChange={e => setCustom(c => ({ ...c, to: e.target.value }))} /></label>
        </>}
        <label className="field">Cidade<select value={city} onChange={e => { setCity(e.target.value); setEdition(''); if (preset === 'edicao') setPreset('30'); }}><option value="">Todas</option>{cities.data?.cities.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="field">Edição<select value={edition} onChange={e => { setEdition(e.target.value); if (!e.target.value && preset === 'edicao') setPreset('30'); }}><option value="">Todas</option>{edOptions.map(e => <option key={e.id} value={e.id}>{e.city} · {e.name}</option>)}</select></label>
        <label className="field">Agrupar por<select value={group} onChange={e => setGroup(e.target.value as Group)}><option value="day">Dia</option><option value="week">Semana</option><option value="month">Mês</option></select></label>
      </div>
      <Tabs value={tab} onChange={setTab} items={[['geral', 'Visão geral'], ['vendas', 'Vendas'], ['uso', 'Assinantes e uso'], ['parceiros', 'Parceiros e ofertas'], ['operacao', 'Operação']]} />
      {m.loading && !d && <Loading />}
      <ErrorBox error={m.error} onRetry={m.reload} />
      {d && <div className={`stack ${m.loading ? 'refetching' : ''}`} aria-busy={m.loading}>
        {tab === 'geral' && <Geral d={d} />}
        {tab === 'vendas' && <Vendas d={d} />}
        {tab === 'uso' && <Uso d={d} />}
        {tab === 'parceiros' && <Parceiros d={d} />}
        {tab === 'operacao' && <Operacao d={d} />}
      </div>}
    </section>
  );
}

const labelOf = (d: Metrics) => (k: string) => (d.scope.group === 'month' ? fmtMonth(k) : fmtDay(k));
const pts = (d: Metrics, cur: number[], prev: number[]) => d.series.keys.map((k, i) => ({ label: labelOf(d)(k), cur: cur[i] ?? 0, prev: prev[i] ?? 0 }));

function Geral({ d }: { d: Metrics }) {
  const net = d.sales.revenue - d.refunds.total, netPrev = d.salesPrev.revenue - d.refundsPrev.total;
  return <>
    <div className="kpis">
      <Kpi label="Visitas na página de venda" value={fmtInt(d.visits.cur)} hint={<Delta cur={d.visits.cur} prev={d.visits.prev} />} />
      <Kpi label="Vendas confirmadas" value={fmtInt(d.sales.n)} hint={<Delta cur={d.sales.n} prev={d.salesPrev.n} />} />
      <Kpi label="Receita líquida" value={fmtBRL(net)} hint={<Delta cur={net} prev={netPrev} />} />
      <Kpi label="Conversão visita → compra" value={d.visits.cur ? fmtPct(ratio(d.sales.n, d.visits.cur), 1) : '—'} hint={d.visits.cur ? <Delta cur={ratio(d.sales.n, d.visits.cur)} prev={ratio(d.salesPrev.n, d.visits.prev)} /> : 'sem visitas registradas'} />
      <Kpi label="Assinantes ativos hoje" value={fmtInt(d.subscribers.active)} hint={`${fmtInt(d.subscribers.newSubs.total)} novos no período`} />
      <Kpi label="Cupons usados" value={fmtInt(d.uses.n)} hint={<Delta cur={d.uses.n} prev={d.usesPrev.n} />} />
      <Kpi label="Assinantes que já usaram" value={fmtPct(ratio(d.subscribers.activated, d.subscribers.active))} hint={`${fmtInt(d.subscribers.activated)} de ${fmtInt(d.subscribers.active)} ativos`} />
      <Kpi label="Parceiros com uso" value={`${fmtInt(d.partnerSummary.withUse)} / ${fmtInt(d.partnerSummary.total)}`} hint={`${fmtInt(d.partnerSummary.withOperator)} com atendente cadastrado`} />
    </div>
    <div className="charts">
      <TrendChart title="Vendas confirmadas" points={pts(d, d.series.sales, d.series.salesPrev)} />
      <TrendChart title="Receita" points={pts(d, d.series.revenue, d.series.revenuePrev)} format={fmtBRL} />
      <TrendChart title="Cupons usados" points={pts(d, d.series.uses, d.series.usesPrev)} />
      <TrendChart title="Visitas na página de venda" points={pts(d, d.series.visits, d.series.visitsPrev)} />
    </div>
    <Panel title="Valores por período" action={<button className="btn quiet small" onClick={() => exportSeries(d)}>Exportar CSV</button>}>
      <div className="scroll"><table><thead><tr><th>Período</th><th className="num">Visitas</th><th className="num">Vendas</th><th className="num">Receita</th><th className="num">Novos assinantes</th><th className="num">Cupons usados</th></tr></thead>
        <tbody>{d.series.keys.map((k, i) => <tr key={k}><td>{labelOf(d)(k)}</td><td className="num">{fmtInt(d.series.visits[i] ?? 0)}</td><td className="num">{fmtInt(d.series.sales[i] ?? 0)}</td><td className="num">{fmtBRL(d.series.revenue[i] ?? 0)}</td><td className="num">{fmtInt(d.series.subs[i] ?? 0)}</td><td className="num">{fmtInt(d.series.uses[i] ?? 0)}</td></tr>).reverse()}</tbody></table></div>
    </Panel>
  </>;
}

function Vendas({ d }: { d: Metrics }) {
  const f = d.funnel;
  const mix = d.payMix.map(x => ({ label: `${METHOD[x.method] ?? x.method}${x.method === 'CREDIT_CARD' ? (x.installments ? ' parcelado' : ' à vista') : ''}`, value: x.n, note: fmtBRL(x.total) })).sort((a, b) => b.value - a.value);
  return <>
    <div className="kpis">
      <Kpi label="Vendas confirmadas" value={fmtInt(d.sales.n)} hint={<Delta cur={d.sales.n} prev={d.salesPrev.n} />} />
      <Kpi label="Receita bruta" value={fmtBRL(d.sales.revenue)} hint={<Delta cur={d.sales.revenue} prev={d.salesPrev.revenue} />} />
      <Kpi label="Ticket médio" value={d.sales.n ? fmtBRL(Math.round(d.sales.revenue / d.sales.n)) : '—'} />
      <Kpi label="Descontos de cupom" value={fmtBRL(d.sales.discount)} hint={`${fmtInt(d.sales.promo)} vendas com cupom`} />
      <Kpi label="Reembolsos" value={fmtInt(d.refunds.n)} hint={<>{fmtBRL(d.refunds.total)} · <Delta cur={d.refunds.n} prev={d.refundsPrev.n} inverse /></>} />
      <Kpi label="Vendas para presente" value={fmtInt(d.sales.gifts)} hint={`${fmtInt(d.gifts.redeemed)} códigos ativados · ${fmtInt(d.gifts.waiting)} aguardando`} />
    </div>
    <div className="charts">
      <Panel title="Funil de compra" note="Visitas são contadas de forma anônima (DEC-040). Abandonados = checkout expirado ou cancelado sem pagamento.">
        <Funnel steps={[{ label: 'Visitaram a página de venda', value: d.visits.cur }, { label: 'Iniciaram o pagamento', value: f.started }, { label: 'Pagaram', value: f.paid }]} />
        <div className="mini-stats"><span>Aguardando pagamento <b>{fmtInt(f.waiting)}</b></span><span>Abandonados <b>{fmtInt(f.abandoned)}</b></span><span>Falharam <b>{fmtInt(f.failed)}</b></span><span>Em revisão <b>{fmtInt(f.review)}</b></span></div>
      </Panel>
      <Panel title="Forma de pagamento"><BarList rows={mix} /></Panel>
    </div>
    <div className="charts">
      <TrendChart title="Receita" points={pts(d, d.series.revenue, d.series.revenuePrev)} format={fmtBRL} />
      <Panel title="Cupons de desconto usados" action={d.promos.length ? <button className="btn quiet small" onClick={() => downloadCsv('cupons-de-desconto', ['Cupom', 'Vendas', 'Desconto (R$)'], d.promos.map(p => [p.code, p.n, p.discount / 100]))}>Exportar CSV</button> : undefined}>
        <BarList rows={d.promos.map(p => ({ label: p.code, value: p.n, note: `${fmtBRL(p.discount)} de desconto` }))} empty="Nenhum cupom de desconto usado no período." />
      </Panel>
    </div>
    <Panel title="Cidades e edições (total de cada edição)" action={<button className="btn quiet small" onClick={() => downloadCsv('edicoes', ['Cidade', 'Edição', 'Situação', 'Preço (R$)', 'Vendas', 'Reembolsos', 'Receita (R$)', 'Assinantes ativos', 'Cupons usados'], d.editions.map(e => [e.city, e.name, e.status, e.priceCents / 100, e.sold, e.refunded, e.revenue / 100, e.subs, e.uses]))}>Exportar CSV</button>}>
      <div className="scroll"><table><thead><tr><th>Cidade · edição</th><th>Situação</th><th className="num">Vendas</th><th className="num">Receita</th><th className="num">Assinantes ativos</th><th className="num">Cupons usados</th><th className="num">Cupons por assinante</th></tr></thead>
        <tbody>{d.editions.map(e => <tr key={e.id}><td>{e.city} · {e.name}</td><td><Badge tone={e.status === 'PUBLISHED' ? 'ok' : 'neutral'}>{e.status === 'PUBLISHED' ? 'Publicada' : e.status === 'DRAFT' ? 'Rascunho' : 'Arquivada'}</Badge></td><td className="num">{fmtInt(e.sold)}{e.refunded ? <small className="muted"> ({e.refunded} reemb.)</small> : null}</td><td className="num">{fmtBRL(e.revenue)}</td><td className="num">{fmtInt(e.subs)}</td><td className="num">{fmtInt(e.uses)}</td><td className="num">{e.subs ? (e.uses / e.subs).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) : '—'}</td></tr>)}</tbody></table></div>
    </Panel>
  </>;
}

function Uso({ d }: { d: Metrics }) {
  const s = d.subscribers;
  return <>
    <div className="kpis">
      <Kpi label="Assinantes ativos hoje" value={fmtInt(s.active)} />
      <Kpi label="Novos assinantes" value={fmtInt(s.newSubs.total)} hint={<>{fmtInt(s.newSubs.purchase)} compra · {fmtInt(s.newSubs.gift)} presente · {fmtInt(s.newSubs.courtesy)} cortesia</>}><Delta cur={s.newSubs.total} prev={s.newSubsPrev.total} /></Kpi>
      <Kpi label="Ativação" value={fmtPct(ratio(s.activated, s.active))} hint="ativos que já usaram pelo menos 1 cupom" />
      <Kpi label="Cupons por assinante ativo" value={s.active ? (s.usesByActive / s.active).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) : '—'} hint="desde o início da edição" />
      <Kpi label="Cupons usados no período" value={fmtInt(d.uses.n)} hint={<>{fmtInt(d.uses.users)} assinantes diferentes · <Delta cur={d.uses.n} prev={d.usesPrev.n} /></>} />
      <Kpi label="Economia estimada" value={fmtBRL(d.uses.savings)} hint={`em ${fmtInt(d.uses.withRef)} de ${fmtInt(d.uses.n)} usos com valor de referência (DEC-T06)`} />
      <Kpi label="Tempo até a confirmação" value={fmtDuration(d.validationMedianMs)} hint="mediana entre gerar o código e o atendente confirmar" />
      <Kpi label="Usos estornados" value={fmtInt(d.reversed)} hint="estornos feitos pelo admin no período" />
    </div>
    <div className="charts">
      <TrendChart title="Novos assinantes" points={pts(d, d.series.subs, d.series.subsPrev)} />
      <TrendChart title="Cupons usados" points={pts(d, d.series.uses, d.series.usesPrev)} />
    </div>
    <Panel title="Quando os cupons são usados" note={`Horário de ${d.scope.timezone.replace('_', ' ')}.`}><Heatmap data={d.heat} /></Panel>
    <Panel title="Uso por categoria"><BarList rows={d.categories.map(c => ({ label: c.category, value: c.n }))} /></Panel>
  </>;
}

function Parceiros({ d }: { d: Metrics }) {
  const [only, setOnly] = useState<'todos' | 'sem-uso'>('todos');
  const list = only === 'sem-uso' ? d.partners.filter(p => !p.uses) : d.partners;
  const deadOffers = d.offers.filter(o => o.status === 'PUBLISHED' && !o.uses);
  const ps = d.partnerSummary;
  return <>
    <div className="kpis">
      <Kpi label="Parceiros com uso no período" value={`${fmtInt(ps.withUse)} / ${fmtInt(ps.total)}`} hint={fmtPct(ratio(ps.withUse, ps.total))} />
      <Kpi label="Parceiros com atendente" value={`${fmtInt(ps.withOperator)} / ${fmtInt(ps.total)}`} hint="adoção da validação digital" />
      <Kpi label="Concentração" value={fmtPct(ps.top3Share)} hint="dos usos nos 3 parceiros mais usados" />
      <Kpi label="Ofertas publicadas sem uso" value={fmtInt(deadOffers.length)} hint={`de ${fmtInt(d.offers.filter(o => o.status === 'PUBLISHED').length)} publicadas`} />
    </div>
    <Panel title="Parceiros" action={<div className="inline">
      <select aria-label="Mostrar" value={only} onChange={e => setOnly(e.target.value as 'todos' | 'sem-uso')}><option value="todos">Todos</option><option value="sem-uso">Só sem uso no período</option></select>
      <button className="btn quiet small" onClick={() => downloadCsv('parceiros', ['Parceiro', 'Categoria', 'Usos no período', 'Usos no período anterior', 'Assinantes diferentes', 'Ofertas publicadas', 'Atendentes', 'Último uso'], d.partners.map(p => [p.name, p.category, p.uses, p.prev, p.users, p.offers, p.operators, p.lastAt ? dateTime(p.lastAt) : '']))}>Exportar CSV</button></div>}>
      <div className="scroll"><table><thead><tr><th>Parceiro</th><th>Categoria</th><th className="num">Usos</th><th>Tendência</th><th className="num">Assinantes</th><th className="num">Ofertas</th><th className="num">Atendentes</th></tr></thead>
        <tbody>{list.map(p => <tr key={p.id}><td>{p.name}{!p.operators && <> <Badge tone="bad">sem atendente</Badge></>}</td><td>{p.category}</td><td className="num">{fmtInt(p.uses)}</td><td><Delta cur={p.uses} prev={p.prev} /></td><td className="num">{fmtInt(p.users)}</td><td className="num">{fmtInt(p.offers)}</td><td className="num">{fmtInt(p.operators)}</td></tr>)}
          {!list.length && <tr><td colSpan={7} className="muted">Nenhum parceiro neste filtro.</td></tr>}</tbody></table></div>
    </Panel>
    <Panel title="Ofertas" action={<button className="btn quiet small" onClick={() => downloadCsv('ofertas', ['Oferta', 'Tipo', 'Parceiro', 'Situação', 'Usos no período', 'Usos no período anterior'], d.offers.map(o => [o.title, OFFER_KIND[o.type] ?? o.type, o.partner, o.status, o.uses, o.prev]))}>Exportar CSV</button>}>
      <div className="scroll"><table><thead><tr><th>Oferta</th><th>Parceiro</th><th>Tipo</th><th className="num">Usos</th><th>Tendência</th></tr></thead>
        <tbody>{d.offers.map(o => <tr key={o.id}><td>{o.title}{o.status === 'PUBLISHED' && !o.uses && <> <Badge tone="bad">sem uso</Badge></>}{o.status !== 'PUBLISHED' && <> <Badge>{o.status === 'PAUSED' ? 'pausada' : 'encerrada'}</Badge></>}</td><td>{o.partner}</td><td>{OFFER_KIND[o.type] ?? o.type}</td><td className="num">{fmtInt(o.uses)}</td><td><Delta cur={o.uses} prev={o.prev} /></td></tr>)}</tbody></table></div>
    </Panel>
  </>;
}

function Operacao({ d }: { d: Metrics }) {
  const h = d.health;
  const item = (label: string, v: number | null | undefined, help: string, link?: string) => (
    <li className="health"><Badge tone={v ? 'bad' : 'ok'}>{v ? 'Atenção' : 'Ok'}</Badge><span className="grow"><b>{label}: {fmtInt(v ?? 0)}</b><small className="muted">{help}</small></span>{link && v ? <a href={link}>Ver</a> : null}</li>
  );
  return <>
    <Panel title="Saúde da operação" note={h.events_oldest ? `Aviso pendente mais antigo recebido em ${dateTime(h.events_oldest)}.` : undefined}>
      <ul className="list plain">
        {item('Avisos do Asaas pendentes', h.events_pending, 'pagamentos que ainda não foram processados; o sistema tenta de novo sozinho')}
        {item('Avisos do Asaas em revisão', h.events_review, 'precisam de conferência manual')}
        {item('Compras em revisão', h.purchases_review, 'valor ou referência não bateu com o Asaas', '#/admin/compras')}
        {item('Compras paradas há mais de 24 h', h.purchases_stuck, 'checkout aberto sem confirmação; use "Conferir no Asaas"', '#/admin/compras')}
        {item('E-mails com falha', h.emails_failed, 'códigos de login, recibos e avisos que não saíram')}
        {item('E-mails atrasados (mais de 1 h)', h.emails_late, 'na fila, aguardando nova tentativa')}
        {item('Unidades sem localização conferida', h.geo_pending, 'não aparecem no "Perto de mim"', '#/admin/catalogo')}
      </ul>
    </Panel>
    <div className="kpis">
      <Kpi label="Cadastros novos no período" value={fmtInt(d.signups.cur)} hint={<Delta cur={d.signups.cur} prev={d.signups.prev} />} />
      <Kpi label="Cadastros que compraram" value={d.signups.cur ? fmtPct(Math.min(1, ratio(d.sales.n - d.sales.gifts, d.signups.cur))) : '—'} hint="aproximado: vendas próprias ÷ cadastros novos" />
    </div>
  </>;
}

function exportSeries(d: Metrics) {
  downloadCsv(`indicadores-${d.scope.from}-a-${d.scope.to}`, ['Período (início)', 'Visitas', 'Vendas', 'Receita (R$)', 'Novos assinantes', 'Cupons usados'],
    d.series.keys.map((k, i) => [k, d.series.visits[i], d.series.sales[i], (d.series.revenue[i] ?? 0) / 100, d.series.subs[i], d.series.uses[i]]));
}
function exportSummary(d: Metrics) {
  const r = (l: string, cur: number, prev: number | null = null) => [l, cur, prev];
  downloadCsv(`resumo-${d.scope.from}-a-${d.scope.to}`, ['Indicador', `${d.scope.from} a ${d.scope.to}`, `${d.scope.prevFrom} a ${d.scope.prevTo}`], [
    r('Visitas na página de venda', d.visits.cur, d.visits.prev),
    r('Pagamentos iniciados', d.funnel.started, d.funnelPrev.started),
    r('Vendas confirmadas', d.sales.n, d.salesPrev.n),
    r('Receita bruta (R$)', d.sales.revenue / 100, d.salesPrev.revenue / 100),
    r('Descontos de cupom (R$)', d.sales.discount / 100, d.salesPrev.discount / 100),
    r('Reembolsos', d.refunds.n, d.refundsPrev.n),
    r('Reembolsos (R$)', d.refunds.total / 100, d.refundsPrev.total / 100),
    r('Vendas para presente', d.sales.gifts, d.salesPrev.gifts),
    r('Novos assinantes', d.subscribers.newSubs.total, d.subscribers.newSubsPrev.total),
    r('Assinantes ativos hoje', d.subscribers.active),
    r('Assinantes ativos que já usaram', d.subscribers.activated),
    r('Cupons usados', d.uses.n, d.usesPrev.n),
    r('Assinantes diferentes que usaram', d.uses.users, d.usesPrev.users),
    r('Economia estimada (R$)', d.uses.savings / 100, d.usesPrev.savings / 100),
    r('Usos estornados', d.reversed),
    r('Parceiros com uso', d.partnerSummary.withUse),
    r('Parceiros ativos', d.partnerSummary.total),
    r('Parceiros com atendente', d.partnerSummary.withOperator),
    r('Cadastros novos', d.signups.cur, d.signups.prev),
  ]);
}

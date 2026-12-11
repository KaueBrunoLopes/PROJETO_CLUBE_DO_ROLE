import { useEffect, useMemo, useState } from 'react';
import { del, get, post, put } from '../api';
import { Badge, dateTime, ErrorBox, Field, Loading, Tabs, useAction, useLoad } from '../ui';
import { Funnel, Kpi, Panel, downloadCsv, fmtBRL, fmtInt, fmtPct } from '../indicadores';
import { useEscopo } from '../escopo';

/** Clientes e engajamento (pedido do Kaue, 11/12/2026): quem não está usando, pagamentos não finalizados, mensagens e lembretes. */
type Person = {
  userId: string; email: string; name: string | null; city: string | null; optOut: boolean; devices: number;
  since: number | null; validUntil: number | null; uses: number; lastUse: number | null; saved: number; available: number; favs: number; favToday: number;
  purchaseStatus: string | null; amount: number | null; startedAt: number | null; attempts: number | null; kind: string | null; createdAt: number | null;
};
type Segment = 'ativos' | 'nunca_usaram' | 'inativos' | 'vencendo' | 'favoritos_hoje' | 'checkout' | 'sem_compra' | 'ids';
type Channel = 'PUSH' | 'EMAIL' | 'BOTH';
type Template = { id: string; name: string; title: string; body: string };
type Tab = 'resumo' | 'lista' | 'checkout' | 'enviar' | 'auto' | 'modelos' | 'historico';
type Draft = { segment: Segment; days: number; ids: string[]; idsLabel?: string; templateId?: string; channel?: Channel };

const SEG_LABEL: Record<Segment, string> = {
  ativos: 'Todos os assinantes ativos', nunca_usaram: 'Nunca usaram um cupom', inativos: 'Sem usar há X dias', vencendo: 'Acesso acabando, com cupons sobrando',
  favoritos_hoje: 'Têm favoritos valendo hoje', checkout: 'Pagamento não finalizado', sem_compra: 'Criaram conta e não compraram', ids: 'Pessoas selecionadas',
};
const DAYS_LABEL: Partial<Record<Segment, string>> = { nunca_usaram: 'Acesso começou há pelo menos (dias)', inativos: 'Sem usar há pelo menos (dias)', vencendo: 'Acaba em até (dias)', checkout: 'Iniciado nos últimos (dias)', sem_compra: 'Conta criada nos últimos (dias, 0 = todos)' };
const DEFAULT_DAYS: Record<Segment, number> = { ativos: 0, nunca_usaram: 0, inativos: 30, vencendo: 30, favoritos_hoje: 0, checkout: 30, sem_compra: 30, ids: 0 };
const CHANNEL: Record<Channel, string> = { PUSH: 'Notificação', EMAIL: 'E-mail', BOTH: 'Notificação e e-mail' };
const PAY_STATUS: Record<string, string> = { CREATED: 'Abriu o pagamento e saiu', PENDING: 'Aguardando pagamento', EXPIRED: 'Pagamento expirou', FAILED: 'Pagamento recusado' };
const VARS: Array<[string, string]> = [['{nome}', 'primeiro nome'], ['{cupons}', 'cupons que ainda pode usar'], ['{economia}', 'economia estimada'], ['{dias}', 'dias até o acesso acabar'], ['{favoritos_hoje}', 'favoritos valendo hoje'], ['{cidade}', 'cidade'], ['{link}', 'link (compra ou clube)']];
const AUTO: Array<{ key: string; name: string; desc: string; param: string; min: number; max: number }> = [
  { key: 'primeiro', name: 'Primeiro rolê', desc: 'Para quem tem acesso e ainda não usou nenhum cupom.', param: 'Dias depois do início do acesso', min: 1, max: 120 },
  { key: 'saudade', name: 'Saudade', desc: 'Para quem já usou, mas parou. Repete só se a pessoa usar de novo e parar outra vez.', param: 'Dias sem usar', min: 7, max: 365 },
  { key: 'favoritos', name: 'Favoritos de hoje', desc: 'Uma vez por semana, para quem marcou favoritos que aceitam o cupom no dia.', param: 'Dia da semana', min: 0, max: 6 },
  { key: 'fim', name: 'Fim do acesso chegando', desc: 'Uma vez por acesso, para quem ainda tem cupons sobrando. O aviso de vencimento de 15 dias continua à parte.', param: 'Dias antes do fim', min: 1, max: 120 },
  { key: 'economia', name: 'Economia acumulada', desc: 'Uma vez por mês, para quem já economizou algo (precisa de valor de referência nas ofertas).', param: 'Dia do mês', min: 1, max: 28 },
  { key: 'checkout', name: 'Pagamento não concluído', desc: 'Uma vez por tentativa, até 7 dias depois, para quem começou a compra e não pagou.', param: 'Horas depois da tentativa', min: 1, max: 168 },
];
const WEEK = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];

const ago = (ms: number | null) => {
  if (!ms) return '—';
  const d = Math.floor((Date.now() - ms) / 86400000);
  if (d < 0) return `em ${-d} ${-d === 1 ? 'dia' : 'dias'}`;
  if (d === 0) { const h = Math.floor((Date.now() - ms) / 3600000); return h < 1 ? 'agora há pouco' : `há ${h} h`; }
  return d === 1 ? 'ontem' : `há ${d} dias`;
};
const left = (ms: number | null) => (ms ? `${Math.max(0, Math.ceil((ms - Date.now()) / 86400000))} dias` : '—');
const who = (p: Person) => <><b>{p.name || p.email.split('@')[0]}</b><br /><small className="muted">{p.email}</small></>;
const Canais = ({ p }: { p: Person }) => (
  <span className="cl-canais">
    <Badge tone={p.devices ? 'ok' : 'neutral'}>{p.devices ? 'Notificação' : 'Sem notif.'}</Badge>
    <Badge tone={p.optOut ? 'bad' : 'ok'}>{p.optOut ? 'Sem e-mail' : 'E-mail'}</Badge>
  </span>
);

export function AdminClientes() {
  // Filtro global do painel (cidade e campanha, barra do topo): vale para visão geral, listas e envio.
  const scope = useEscopo();
  const [tab, setTab] = useState<Tab>('resumo');
  const [draft, setDraft] = useState<Draft>({ segment: 'nunca_usaram', days: 0, ids: [] });
  const compose = (d: Draft) => { setDraft(d); setTab('enviar'); };
  return (
    <section className="stack clientes">
      <div className="row wrap">
        <div><h1 className="h2">Clientes e engajamento</h1><small className="muted">Quem não está usando, quem não finalizou o pagamento e ferramentas para trazer de volta. Sem custo por envio: notificação e e-mail.</small></div>
      </div>
      <Tabs value={tab} onChange={setTab} items={[['resumo', 'Visão geral'], ['lista', 'Clientes'], ['checkout', 'Pagamentos não finalizados'], ['enviar', 'Enviar mensagem'], ['auto', 'Lembretes automáticos'], ['modelos', 'Modelos'], ['historico', 'Histórico']]} />
      {['auto', 'modelos', 'historico'].includes(tab) && (scope.city || scope.edition) && <p className="muted small">Esta aba vale para todas as cidades; o filtro do topo não muda nada aqui.</p>}
      {tab === 'resumo' && <Resumo open={setTab} compose={compose} />}
      {tab === 'lista' && <Lista compose={compose} />}
      {tab === 'checkout' && <Checkouts compose={compose} />}
      {tab === 'enviar' && <Enviar draft={draft} setDraft={setDraft} done={() => setTab('historico')} />}
      {tab === 'auto' && <Automaticos />}
      {tab === 'modelos' && <Modelos />}
      {tab === 'historico' && <Historico />}
    </section>
  );
}

// ---------- Visão geral ----------
type Resumo = {
  subscribers: { total: number; started: number; neverUsed: number; inactive: number; ending: number; favToday: number; withPush: number; emailOk: number; saved: number; uses: number; available: number };
  checkouts: { n: number; value: number }; noPurchase: number; funnel30: { visits: number; signups: number; startedPay: number; paid: number }; params: { inactiveDays: number; endDays: number };
};
function Resumo({ open, compose }: { open: (t: Tab) => void; compose: (d: Draft) => void }) {
  const scope = useEscopo();
  const l = useLoad(() => get<Resumo>(scope.url('/api/admin/clientes/resumo')), [scope.qs]);
  const d = l.data;
  if (!d) return <>{l.loading && <Loading />}<ErrorBox error={l.error} onRetry={l.reload} /></>;
  const s = d.subscribers;
  const ideas: Array<{ t: string; n: number; why: string; draft: Draft }> = [
    { t: 'Lembrar quem nunca usou', n: s.neverUsed, why: 'Quem usa o primeiro cupom tende a voltar. É o grupo mais importante.', draft: { segment: 'nunca_usaram', days: 0, ids: [], templateId: 'tpl_primeiro', channel: 'BOTH' } },
    { t: 'Chamar quem sumiu', n: s.inactive, why: `Sem usar há ${d.params.inactiveDays} dias ou mais.`, draft: { segment: 'inativos', days: d.params.inactiveDays, ids: [], templateId: 'tpl_saudade', channel: 'BOTH' } },
    { t: 'Avisar que os favoritos valem hoje', n: s.favToday, why: 'Notificação curta no dia certo, com o lugar que a pessoa já escolheu.', draft: { segment: 'favoritos_hoje', days: 0, ids: [], templateId: 'tpl_favoritos', channel: 'PUSH' } },
    { t: 'Lembrar dos cupons antes do fim', n: s.ending, why: `Acesso acaba em até ${d.params.endDays} dias e ainda tem cupom sobrando.`, draft: { segment: 'vencendo', days: d.params.endDays, ids: [], templateId: 'tpl_fim', channel: 'BOTH' } },
    { t: 'Retomar pagamentos não concluídos', n: d.checkouts.n, why: 'Pessoas que já decidiram comprar e pararam no pagamento.', draft: { segment: 'checkout', days: 30, ids: [], templateId: 'tpl_checkout', channel: 'EMAIL' } },
  ];
  const f = d.funnel30;
  return <>
    <div className="kpis">
      <Kpi label="Assinantes ativos" value={fmtInt(s.total)} hint={s.started < s.total ? `${fmtInt(s.started)} com acesso já começado` : `${fmtInt(s.uses)} cupons usados`} />
      <Kpi label="Nunca usaram" value={fmtInt(s.neverUsed)} hint={s.started ? `${fmtPct(s.neverUsed / s.started)} dos que já têm acesso` : 'acesso ainda não começou'} />
      <Kpi label={`Sem usar há ${d.params.inactiveDays}+ dias`} value={fmtInt(s.inactive)} hint="já usaram e pararam" />
      <Kpi label="Acesso acabando" value={fmtInt(s.ending)} hint={`em até ${d.params.endDays} dias, com cupons sobrando`} />
      <Kpi label="Pagamentos não finalizados" value={fmtInt(d.checkouts.n)} hint={`${fmtBRL(d.checkouts.value)} em 30 dias`} />
      <Kpi label="Criaram conta e não compraram" value={fmtInt(d.noPurchase)} hint="últimos 30 dias" />
      <Kpi label="Com notificação ligada" value={fmtInt(s.withPush)} hint={s.total ? `${fmtPct(s.withPush / s.total)} dos assinantes` : '—'} />
      <Kpi label="Economia estimada dos clientes" value={fmtBRL(s.saved)} hint={`${fmtInt(s.available)} cupons ainda disponíveis`} />
    </div>
    <div className="cl-resumo">
      <Panel title="Ideias para motivar agora" note="Cada botão abre o envio já com o público e um modelo de mensagem. Você revisa o texto antes de enviar.">
        <ul className="cl-ideias">{ideas.map(i => (
          <li key={i.t}><div><b>{i.t}</b><small className="muted">{i.why}</small></div><span className="num cl-n">{fmtInt(i.n)}</span>
            <button className="btn quiet small" disabled={!i.n} onClick={() => compose(i.draft)}>Preparar mensagem</button></li>
        ))}</ul>
      </Panel>
      <Panel title="Da visita ao pagamento (30 dias)" action={<button className="btn quiet small" onClick={() => open('checkout')}>Ver quem não finalizou</button>}
        note="Visitas são só contadas (sem cookie e sem identificar ninguém). Dá para ver nome e e-mail só de quem criou conta, porque a compra exige entrar.">
        <Funnel steps={[{ label: 'Visitas na página de venda', value: f.visits }, { label: 'Criaram conta', value: f.signups }, { label: 'Iniciaram pagamento', value: f.startedPay }, { label: 'Pagaram', value: f.paid }]} />
      </Panel>
    </div>
  </>;
}

// ---------- Lista ----------
function useSelection() {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setSel(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return { sel, setSel, toggle };
}
function Lista({ compose }: { compose: (d: Draft) => void }) {
  const scope = useEscopo();
  const [segment, setSegment] = useState<Segment>('nunca_usaram');
  const [days, setDays] = useState(DEFAULT_DAYS.nunca_usaram);
  const [q, setQ] = useState('');
  const l = useLoad(() => get<{ total: number; people: Person[] }>(scope.url(`/api/admin/clientes?segment=${segment}&days=${days}`)), [segment, days, scope.qs]);
  const { sel, setSel, toggle } = useSelection();
  useEffect(() => setSel(new Set()), [segment, days, scope.qs]);
  const rows = useMemo(() => {
    const k = q.trim().toLowerCase();
    return (l.data?.people ?? []).filter(p => !k || p.email.toLowerCase().includes(k) || (p.name ?? '').toLowerCase().includes(k));
  }, [l.data, q]);
  const sub = segment !== 'sem_compra';
  const all = rows.length > 0 && rows.every(p => sel.has(p.userId));
  const exportCsv = () => downloadCsv(`clientes-${segment}`, ['Nome', 'E-mail', 'Cidade', 'Assinante desde', 'Acesso até', 'Cupons usados', 'Último uso', 'Economia (R$)', 'Cupons disponíveis', 'Favoritos', 'Notificação', 'Aceita e-mail'],
    rows.map(p => [p.name, p.email, p.city, p.since ? dateTime(p.since) : p.createdAt ? dateTime(p.createdAt) : '', p.validUntil ? dateTime(p.validUntil) : '', p.uses, p.lastUse ? dateTime(p.lastUse) : '', p.saved / 100, p.available, p.favs, p.devices ? 'sim' : 'não', p.optOut ? 'não' : 'sim']));
  const copy = async () => { await navigator.clipboard.writeText(rows.filter(p => !p.optOut && (!sel.size || sel.has(p.userId))).map(p => p.email).join(', ')); };
  const selected = rows.filter(p => sel.has(p.userId));
  return <>
    <div className="filters cl-filters">
      <label className="field">Mostrar<select value={segment} onChange={e => { const s = e.target.value as Segment; setSegment(s); setDays(DEFAULT_DAYS[s]); }}>
        {(['nunca_usaram', 'inativos', 'vencendo', 'favoritos_hoje', 'ativos', 'sem_compra'] as Segment[]).map(s => <option key={s} value={s}>{SEG_LABEL[s]}</option>)}</select></label>
      {DAYS_LABEL[segment] && <label className="field">{DAYS_LABEL[segment]}<input type="number" min={0} max={3650} value={days} onChange={e => setDays(Math.max(0, Number(e.target.value) || 0))} /></label>}
      <label className="field grow">Buscar<input placeholder="Nome ou e-mail" value={q} onChange={e => setQ(e.target.value)} /></label>
    </div>
    <div className="row wrap cl-acoes">
      <span className="muted">{l.data ? `${fmtInt(rows.length)} ${rows.length === 1 ? 'pessoa' : 'pessoas'}${sel.size ? ` · ${sel.size} selecionadas` : ''}` : ''}</span>
      <div className="row wrap">
        <button className="btn primary small" disabled={!rows.length} onClick={() => compose(sel.size ? { segment: 'ids', days: 0, ids: [...sel], idsLabel: `${sel.size} pessoas selecionadas na lista` } : { segment, days, ids: [] })}>
          {sel.size ? `Enviar mensagem para ${sel.size}` : 'Enviar mensagem para a lista'}</button>
        <button className="btn quiet small" disabled={!rows.length} onClick={copy}>Copiar e-mails</button>
        <button className="btn quiet small" disabled={!rows.length} onClick={exportCsv}>Exportar CSV</button>
      </div>
    </div>
    <ErrorBox error={l.error} onRetry={l.reload} />
    {l.loading && !l.data && <Loading />}
    {l.data && !rows.length && <p className="muted card">Ninguém neste filtro. {segment === 'nunca_usaram' ? 'Ótimo sinal!' : ''}</p>}
    {!!rows.length && <div className="scroll"><table className="cl-table">
      <thead><tr><th><input type="checkbox" aria-label="Selecionar todos" checked={all} onChange={() => setSel(all ? new Set() : new Set(rows.map(p => p.userId)))} /></th><th>Cliente</th>
        {sub ? <><th>Assinante</th><th className="num">Usos</th><th>Último uso</th><th className="num">Economia</th><th className="num">Restam</th><th className="num">Favoritos</th></> : <th>Conta criada</th>}<th>Canais</th></tr></thead>
      <tbody>{rows.slice(0, 500).map(p => (
        <tr key={p.userId + (p.since ?? '')} className={sel.has(p.userId) ? 'on' : ''}>
          <td><input type="checkbox" aria-label={`Selecionar ${p.email}`} checked={sel.has(p.userId)} onChange={() => toggle(p.userId)} /></td>
          <td>{who(p)}{p.city && <><br /><small className="muted">{p.city}</small></>}</td>
          {sub ? <>
            <td style={{ whiteSpace: 'nowrap' }}>{ago(p.since)}<br /><small className="muted">acaba em {left(p.validUntil)}</small></td>
            <td className="num">{p.uses}</td><td>{p.lastUse ? ago(p.lastUse) : <Badge tone="bad">nunca</Badge>}</td>
            <td className="num">{p.saved ? fmtBRL(p.saved) : '—'}</td><td className="num">{p.available}</td>
            <td className="num">{p.favs}{p.favToday ? <><br /><small className="muted">{p.favToday} hoje</small></> : null}</td>
          </> : <td>{ago(p.createdAt)}</td>}
          <td><Canais p={p} /></td>
        </tr>
      ))}</tbody></table>
      {rows.length > 500 && <p className="muted small">Mostrando 500 de {fmtInt(rows.length)}. O CSV e o envio incluem todos.</p>}
    </div>}
    {!!selected.length && <p className="muted small">Dica: a mensagem é personalizada para cada pessoa ({'{nome}'}, {'{cupons}'}, {'{economia}'}...).</p>}
  </>;
}

// ---------- Pagamentos não finalizados ----------
function Checkouts({ compose }: { compose: (d: Draft) => void }) {
  const scope = useEscopo();
  const [days, setDays] = useState(30);
  const l = useLoad(() => get<{ total: number; people: Person[] }>(scope.url(`/api/admin/clientes?segment=checkout&days=${days}`)), [days, scope.qs]);
  const noBuy = useLoad(() => get<{ total: number; people: Person[] }>(`/api/admin/clientes?segment=sem_compra&days=${days}`), [days]);
  const { sel, setSel, toggle } = useSelection();
  const rows = l.data?.people ?? [];
  const all = rows.length > 0 && rows.every(p => sel.has(p.userId));
  const exportCsv = () => downloadCsv('pagamentos-nao-finalizados', ['Nome', 'E-mail', 'Cidade', 'Iniciado em', 'Situação', 'Valor (R$)', 'Tentativas', 'Tipo', 'Aceita e-mail'],
    rows.map(p => [p.name, p.email, p.city, p.startedAt ? dateTime(p.startedAt) : '', PAY_STATUS[p.purchaseStatus ?? ''] ?? p.purchaseStatus, (p.amount ?? 0) / 100, p.attempts, p.kind === 'GIFT' ? 'Presente' : 'Para si', p.optOut ? 'não' : 'sim']));
  return <>
    <div className="alert cl-nota">Aqui aparecem só pessoas que <b>entraram com e-mail ou Google</b> e começaram a compra, porque a compra exige conta. Quem só visitou a página de venda continua anônimo (é apenas contado, sem cookie).</div>
    <div className="row wrap cl-acoes">
      <label className="field">Período<select value={days} onChange={e => setDays(Number(e.target.value))}><option value={7}>Últimos 7 dias</option><option value={30}>Últimos 30 dias</option><option value={90}>Últimos 90 dias</option></select></label>
      <div className="row wrap">
        <button className="btn primary small" disabled={!rows.length} onClick={() => compose(sel.size ? { segment: 'ids', days: 0, ids: [...sel], idsLabel: `${sel.size} pessoas com pagamento não finalizado`, templateId: 'tpl_checkout', channel: 'EMAIL' } : { segment: 'checkout', days, ids: [], templateId: 'tpl_checkout', channel: 'EMAIL' })}>
          {sel.size ? `Enviar lembrete para ${sel.size}` : 'Enviar lembrete para todos'}</button>
        <button className="btn quiet small" disabled={!rows.length} onClick={exportCsv}>Exportar CSV</button>
      </div>
    </div>
    <ErrorBox error={l.error} onRetry={l.reload} />
    {l.loading && !l.data && <Loading />}
    {l.data && !rows.length && <p className="muted card">Nenhum pagamento não finalizado no período.</p>}
    {!!rows.length && <div className="scroll"><table className="cl-table">
      <thead><tr><th><input type="checkbox" aria-label="Selecionar todos" checked={all} onChange={() => setSel(all ? new Set() : new Set(rows.map(p => p.userId)))} /></th><th>Cliente</th><th>Iniciado</th><th>Situação</th><th className="num">Valor</th><th className="num">Tentativas</th><th>Canais</th></tr></thead>
      <tbody>{rows.map(p => (
        <tr key={p.userId + p.startedAt} className={sel.has(p.userId) ? 'on' : ''}>
          <td><input type="checkbox" aria-label={`Selecionar ${p.email}`} checked={sel.has(p.userId)} onChange={() => toggle(p.userId)} /></td>
          <td>{who(p)}<br /><small className="muted">{p.city}{p.kind === 'GIFT' ? ' · presente' : ''}</small></td>
          <td>{ago(p.startedAt)}<br /><small className="muted">{p.startedAt ? dateTime(p.startedAt) : ''}</small></td>
          <td><Badge tone={p.purchaseStatus === 'FAILED' ? 'bad' : 'neutral'}>{PAY_STATUS[p.purchaseStatus ?? ''] ?? p.purchaseStatus}</Badge></td>
          <td className="num">{fmtBRL(p.amount ?? 0)}</td><td className="num">{p.attempts}</td><td><Canais p={p} /></td>
        </tr>
      ))}</tbody></table></div>}
    <Panel title={`Criaram conta e não começaram a compra (${fmtInt(noBuy.data?.total ?? 0)})`} action={<button className="btn quiet small" disabled={!noBuy.data?.total} onClick={() => compose({ segment: 'sem_compra', days, ids: [], channel: 'EMAIL' })}>Enviar mensagem</button>}
      note="Entraram no site com e-mail ou Google, mas não abriram o pagamento. Atendentes e administradores não entram nesta lista. Como ainda não escolheram cidade nem campanha, a lista não muda com o filtro do topo.">
      {noBuy.data && !noBuy.data.people.length && <p className="muted">Ninguém no período.</p>}
      {!!noBuy.data?.people.length && <div className="scroll"><table className="cl-table"><thead><tr><th>Cliente</th><th>Conta criada</th><th>Canais</th></tr></thead>
        <tbody>{noBuy.data.people.slice(0, 100).map(p => <tr key={p.userId}><td>{who(p)}</td><td>{ago(p.createdAt)}</td><td><Canais p={p} /></td></tr>)}</tbody></table></div>}
    </Panel>
  </>;
}

// ---------- Enviar mensagem ----------
type Previa = { people: number; reach: number; push: number; email: number; optOut: number; emailToday: number; emailLimit: number; sample: { name: string; title: string; body: string } | null };
function Enviar({ draft, setDraft, done }: { draft: Draft; setDraft: (d: Draft) => void; done: () => void }) {
  const scope = useEscopo();
  const tpls = useLoad(() => get<{ templates: Template[] }>('/api/admin/modelos'));
  const [channel, setChannel] = useState<Channel>(draft.channel ?? 'BOTH');
  const [msg, setMsg] = useState({ title: '', body: '' });
  const [prev, setPrev] = useState<Previa | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const a = useAction();
  const pa = useAction();
  useEffect(() => {
    const t = tpls.data?.templates.find(x => x.id === draft.templateId);
    if (t) setMsg({ title: t.title, body: t.body });
    if (draft.channel) setChannel(draft.channel);
  }, [tpls.data, draft.templateId]);
  const payload = { segment: draft.segment, days: draft.days, cityId: scope.city || null, editionId: scope.edition || null, ids: draft.segment === 'ids' ? draft.ids : undefined, channel, title: msg.title, body: msg.body };
  const ready = msg.title.trim().length >= 3 && msg.body.trim().length >= 3;
  useEffect(() => {
    if (!ready) { setPrev(null); return; }
    const h = setTimeout(() => { void pa.run(() => post<Previa>('/api/admin/clientes/previa', payload)).then(r => r && setPrev(r)); }, 400);
    return () => clearTimeout(h);
  }, [JSON.stringify(payload)]);
  const insert = (v: string) => setMsg(m => ({ ...m, body: `${m.body}${m.body && !m.body.endsWith(' ') ? ' ' : ''}${v}` }));
  const send = async () => {
    if (!prev || !window.confirm(`Enviar para ${prev.reach} ${prev.reach === 1 ? 'pessoa' : 'pessoas'}?`)) return;
    const r = await a.run(() => post<{ recipients: number; push: number; email: number; emailToday: number; emailLimit: number }>('/api/admin/clientes/enviar', { ...payload, confirm: true }));
    if (r) {
      const room = Math.max(0, r.emailLimit - r.emailToday);
      setResult(`Mensagem enviada para ${r.recipients} ${r.recipients === 1 ? 'pessoa' : 'pessoas'} (${r.push} notificações, ${r.email} e-mails). As notificações saem nos próximos minutos.${r.email > room ? ` Os e-mails respeitam o limite de ${r.emailLimit} por dia: parte sai nos próximos dias.` : ''}`);
    }
  };
  const segOptions: Segment[] = draft.segment === 'ids' ? ['ids', 'nunca_usaram', 'inativos', 'vencendo', 'favoritos_hoje', 'ativos', 'checkout', 'sem_compra'] : ['nunca_usaram', 'inativos', 'vencendo', 'favoritos_hoje', 'ativos', 'checkout', 'sem_compra'];
  if (result) return <div className="card stack narrow"><div className="alert ok" role="status">{result}</div><div className="row"><button className="btn primary" onClick={done}>Ver histórico</button><button className="btn quiet" onClick={() => { setResult(null); setMsg({ title: '', body: '' }); }}>Nova mensagem</button></div></div>;
  return (
    <div className="cl-enviar">
      <div className="card stack">
        <h2 className="h3">1. Para quem</h2>
        <Field label="Público"><select value={draft.segment} onChange={e => { const s = e.target.value as Segment; setDraft({ ...draft, segment: s, days: DEFAULT_DAYS[s] }); }}>
          {segOptions.map(s => <option key={s} value={s}>{s === 'ids' ? draft.idsLabel ?? SEG_LABEL.ids : SEG_LABEL[s]}</option>)}</select></Field>
        {(scope.city || scope.edition) && draft.segment !== 'sem_compra' && <small className="muted">Só {scope.label}, conforme o filtro do topo.</small>}
        {DAYS_LABEL[draft.segment] && <Field label={DAYS_LABEL[draft.segment]!}><input type="number" min={0} max={3650} value={draft.days} onChange={e => setDraft({ ...draft, days: Math.max(0, Number(e.target.value) || 0) })} /></Field>}
        <h2 className="h3">2. Por onde</h2>
        <div className="cl-radios" role="radiogroup" aria-label="Canal">{(['PUSH', 'EMAIL', 'BOTH'] as Channel[]).map(c => (
          <label key={c} className={`check ${channel === c ? 'on' : ''}`}><input type="radio" name="canal" checked={channel === c} onChange={() => setChannel(c)} /> {CHANNEL[c]}</label>))}</div>
        <small className="muted">Notificação chega só em quem ligou no celular. E-mail não vai para quem pediu para sair. Os dois: a pessoa recebe pelos canais que tiver.</small>
        <h2 className="h3">3. Mensagem</h2>
        <Field label="Começar de um modelo"><select value={draft.templateId ?? ''} onChange={e => setDraft({ ...draft, templateId: e.target.value })}><option value="">Escrever do zero</option>{tpls.data?.templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
        <Field label="Título" help={`${msg.title.length}/80 · na notificação aparecem até 60`}><input maxLength={80} value={msg.title} onChange={e => setMsg({ ...msg, title: e.target.value })} placeholder="Ex.: Bora pro próximo rolê?" /></Field>
        <Field label="Texto" help={`${msg.body.length}/600 · na notificação aparecem até 180`}><textarea rows={4} maxLength={600} value={msg.body} onChange={e => setMsg({ ...msg, body: e.target.value })} /></Field>
        <div className="cl-vars"><small className="muted">Personalizar com:</small>{VARS.map(([v, d]) => <button key={v} type="button" className="chip" title={d} onClick={() => insert(v)}>{v}</button>)}</div>
        <ErrorBox error={a.error} />
      </div>
      <div className="stack">
        <div className="card stack">
          <h2 className="h3">Prévia</h2>
          {!ready && <p className="muted">Escreva título e texto para ver quantas pessoas recebem.</p>}
          {pa.error && <ErrorBox error={pa.error} />}
          {prev && <>
            <div className="kpis cl-kpis">
              <Kpi label="Recebem" value={fmtInt(prev.reach)} hint={`de ${fmtInt(prev.people)} no público`} />
              {channel !== 'EMAIL' && <Kpi label="Por notificação" value={fmtInt(prev.push)} />}
              {channel !== 'PUSH' && <Kpi label="Por e-mail" value={fmtInt(prev.email)} hint={prev.optOut ? `${prev.optOut} ${prev.optOut === 1 ? 'pediu' : 'pediram'} para não receber` : undefined} />}
            </div>
            {channel !== 'PUSH' && prev.email > Math.max(0, prev.emailLimit - prev.emailToday) && <p className="alert">Limite de e-mail: {prev.emailToday} de {prev.emailLimit} já usados hoje. O que passar sai nos próximos dias, automaticamente.</p>}
            {prev.sample && <>
              <small className="muted">Como chega para {prev.sample.name}:</small>
              {channel !== 'EMAIL' && <div className="cl-push"><span className="cl-push-ico" aria-hidden>CR</span><div><b>{prev.sample.title.slice(0, 60)}</b><p>{prev.sample.body.slice(0, 180)}</p></div></div>}
              {channel !== 'PUSH' && <div className="cl-mail"><b className="cl-mail-t">{prev.sample.title}</b><p>{prev.sample.body}</p><span className="cl-mail-btn">{draft.segment === 'checkout' ? 'Concluir minha compra' : 'Abrir o clube'}</span><small className="muted">Rodapé com link para parar de receber e-mails.</small></div>}
            </>}
          </>}
          <button className="btn primary block" disabled={!prev?.reach || a.busy || !ready} onClick={send}>{prev?.reach ? `Enviar para ${fmtInt(prev.reach)} ${prev.reach === 1 ? 'pessoa' : 'pessoas'}` : 'Enviar'}</button>
        </div>
      </div>
    </div>
  );
}

// ---------- Lembretes automáticos ----------
type AutoItem = { on: boolean; param: number; channel: Channel; templateId: string };
type AutoCfg = { hour: number; minDays: number; items: Record<string, AutoItem> };
function Automaticos() {
  const l = useLoad(() => get<{ config: AutoCfg; emailDailyLimit: number; preview: Record<string, number>; sent30: Record<string, number> }>('/api/admin/automacoes'));
  const tpls = useLoad(() => get<{ templates: Template[] }>('/api/admin/modelos'));
  const [cfg, setCfg] = useState<AutoCfg | null>(null);
  const [limit, setLimit] = useState(80);
  const [ok, setOk] = useState(false);
  const a = useAction();
  useEffect(() => { if (l.data) { setCfg(l.data.config); setLimit(l.data.emailDailyLimit); } }, [l.data]);
  if (!cfg) return <>{l.loading && <Loading />}<ErrorBox error={l.error} onRetry={l.reload} /></>;
  const item = (k: string, patch: Partial<AutoItem>) => { setOk(false); setCfg({ ...cfg, items: { ...cfg.items, [k]: { ...cfg.items[k]!, ...patch } } }); };
  const save = async (e: React.FormEvent) => { e.preventDefault(); if (await a.run(() => post('/api/admin/automacoes', { ...cfg, emailDailyLimit: limit }))) { setOk(true); l.reload(); } };
  const on = Object.values(cfg.items).filter(i => i.on).length;
  return (
    <form className="stack" onSubmit={save}>
      <p className="muted">Lembretes que saem sozinhos, uma vez por dia, no horário escolhido. Todos começam desligados. Cada pessoa recebe no máximo um lembrete a cada {cfg.minDays} {cfg.minDays === 1 ? 'dia' : 'dias'}, e nenhum lembrete se repete para a mesma situação.</p>
      <div className="card form-grid">
        <Field label="Horário de envio" help="Hora da cidade"><select value={cfg.hour} onChange={e => setCfg({ ...cfg, hour: Number(e.target.value) })}>{Array.from({ length: 15 }, (_, i) => i + 8).map(h => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}</select></Field>
        <Field label="Intervalo mínimo por pessoa (dias)" help="Conta também as mensagens manuais"><input type="number" min={0} max={60} value={cfg.minDays} onChange={e => setCfg({ ...cfg, minDays: Math.max(0, Math.min(60, Number(e.target.value) || 0)) })} /></Field>
        <Field label="Limite de e-mails por dia" help="Plano grátis do provedor: 100 por dia e 3.000 por mês. Recibos e avisos obrigatórios saem primeiro."><input type="number" min={0} max={100000} value={limit} onChange={e => setLimit(Math.max(0, Number(e.target.value) || 0))} /></Field>
      </div>
      <div className="cl-autos">{AUTO.map(x => {
        const it = cfg.items[x.key]!;
        return (
          <div key={x.key} className={`card stack cl-auto ${it.on ? 'on' : ''}`}>
            <div className="row"><div><b>{x.name}</b><br /><small className="muted">{x.desc}</small></div>
              <label className="cl-switch"><input type="checkbox" role="switch" checked={it.on} onChange={e => item(x.key, { on: e.target.checked })} aria-label={`Ligar ${x.name}`} /><span>{it.on ? 'Ligado' : 'Desligado'}</span></label></div>
            <div className="form-grid">
              <Field label={x.param}>{x.key === 'favoritos'
                ? <select value={it.param} onChange={e => item(x.key, { param: Number(e.target.value) })}>{WEEK.map((d, i) => <option key={d} value={i}>{d}</option>)}</select>
                : <input type="number" min={x.min} max={x.max} value={it.param} onChange={e => item(x.key, { param: Number(e.target.value) || x.min })} />}</Field>
              <Field label="Canal"><select value={it.channel} onChange={e => item(x.key, { channel: e.target.value as Channel })}>{(['PUSH', 'EMAIL', 'BOTH'] as Channel[]).map(c => <option key={c} value={c}>{CHANNEL[c]}</option>)}</select></Field>
              <Field label="Modelo"><select value={it.templateId} onChange={e => item(x.key, { templateId: e.target.value })}>{tpls.data?.templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
            </div>
            <small className="muted">{x.key === 'favoritos' || x.key === 'economia' ? `No dia escolhido alcançaria ${fmtInt(l.data?.preview[x.key] ?? 0)} hoje` : `Alcançaria ${fmtInt(l.data?.preview[x.key] ?? 0)} ${l.data?.preview[x.key] === 1 ? 'pessoa' : 'pessoas'} hoje`} · {fmtInt(l.data?.sent30[x.key] ?? 0)} enviados em 30 dias</small>
          </div>
        );
      })}</div>
      <ErrorBox error={a.error} />
      <div className="row"><button className="btn primary" disabled={a.busy}>Salvar lembretes</button>{ok && <span role="status" className="muted">Salvo. {on ? `${on} ${on === 1 ? 'lembrete ligado' : 'lembretes ligados'}.` : 'Nenhum lembrete ligado.'}</span>}</div>
    </form>
  );
}

// ---------- Modelos ----------
function Modelos() {
  const l = useLoad(() => get<{ templates: Template[] }>('/api/admin/modelos'));
  const [edit, setEdit] = useState<Partial<Template> | null>(null);
  const a = useAction();
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const b = { name: edit!.name, title: edit!.title, body: edit!.body };
    if (await a.run(() => (edit!.id ? put(`/api/admin/modelos/${edit!.id}`, b) : post('/api/admin/modelos', b)))) { setEdit(null); l.reload(); }
  };
  const remove = async (t: Template) => { if (window.confirm(`Excluir o modelo "${t.name}"?`) && await a.run(() => del(`/api/admin/modelos/${t.id}`))) l.reload(); };
  return (
    <div className="stack">
      <div className="row wrap"><p className="muted">Textos prontos para os envios e lembretes. Variáveis trocadas para cada pessoa: {VARS.map(v => v[0]).join(' ')}.</p><button className="btn quiet" onClick={() => setEdit({})}>Novo modelo</button></div>
      {edit && (
        <form className="card stack narrow" onSubmit={save}>
          <Field label="Nome do modelo"><input required minLength={2} maxLength={60} value={edit.name ?? ''} onChange={e => setEdit({ ...edit, name: e.target.value })} /></Field>
          <Field label="Título"><input required minLength={3} maxLength={80} value={edit.title ?? ''} onChange={e => setEdit({ ...edit, title: e.target.value })} /></Field>
          <Field label="Texto"><textarea required minLength={3} maxLength={600} rows={4} value={edit.body ?? ''} onChange={e => setEdit({ ...edit, body: e.target.value })} /></Field>
          <div className="row"><button className="btn primary" disabled={a.busy}>Salvar</button><button type="button" className="link" onClick={() => setEdit(null)}>Cancelar</button></div>
        </form>
      )}
      <ErrorBox error={a.error ?? l.error} />
      <div className="cl-modelos">{l.data?.templates.map(t => (
        <div key={t.id} className="card stack"><b>{t.name}</b><div className="cl-push"><span className="cl-push-ico" aria-hidden>CR</span><div><b>{t.title}</b><p>{t.body}</p></div></div>
          <div className="row"><button className="link" onClick={() => setEdit(t)}>Editar</button><button className="link" onClick={() => remove(t)}>Excluir</button></div></div>
      ))}</div>
    </div>
  );
}

// ---------- Histórico ----------
type Campaign = { id: string; source: string; automation: string | null; segment: string; channel: Channel; title: string; recipients: number; push_queued: number; email_queued: number; created_at: number; created_by: string | null; used7: number; bought7: number };
function Historico() {
  const l = useLoad(() => get<{ campaigns: Campaign[]; emailPending: number; emailToday: number; emailLimit: number }>('/api/admin/clientes/historico'));
  const autoName = (k: string | null) => AUTO.find(x => x.key === k)?.name ?? k;
  const seg = (s: string) => SEG_LABEL[s as Segment] ?? s;
  return (
    <div className="stack">
      {l.data && <p className="muted">E-mails hoje: {l.data.emailToday} de {l.data.emailLimit}{l.data.emailPending ? ` · ${l.data.emailPending} aguardando o limite` : ''}. "Usaram depois" conta quem usou um cupom em até 7 dias depois da mensagem; "Compraram" conta quem ganhou acesso nesse prazo.</p>}
      <ErrorBox error={l.error} onRetry={l.reload} />
      {l.loading && !l.data && <Loading />}
      {l.data && !l.data.campaigns.length && <p className="muted card">Nenhuma mensagem enviada ainda.</p>}
      {!!l.data?.campaigns.length && <div className="scroll"><table className="cl-table">
        <thead><tr><th>Quando</th><th>Origem</th><th>Mensagem</th><th>Canal</th><th className="num">Pessoas</th><th className="num">Usaram depois</th><th className="num">Compraram</th></tr></thead>
        <tbody>{l.data.campaigns.map(c => (
          <tr key={c.id}><td>{dateTime(c.created_at)}</td>
            <td>{c.source === 'AUTO' ? <Badge tone="member">Automático · {autoName(c.automation)}</Badge> : <>Manual<br /><small className="muted">{seg(c.segment)}</small></>}</td>
            <td><b>{c.title}</b></td><td>{CHANNEL[c.channel]}<br /><small className="muted">{c.push_queued} notif. · {c.email_queued} e-mails</small></td>
            <td className="num">{c.recipients}</td>
            <td className="num">{c.used7}{c.recipients ? <><br /><small className="muted">{fmtPct(c.used7 / c.recipients)}</small></> : null}</td>
            <td className="num">{c.bought7}</td></tr>
        ))}</tbody></table></div>}
    </div>
  );
}

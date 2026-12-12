// "Uso e limites" do painel Tooru (DEC-062): consumo da Cloudflare contra o plano, avisos e configuração.
// Fonte: GET /api/admin/infra (última leitura, feita de hora em hora pela rotina automática ou pelo botão).
import { useEffect, useState } from 'react';
import { get, post } from '../api';
import { Badge, ErrorBox, Field, Loading, dateTime, useAction, useLoad } from '../ui';
import { Panel, TrendChart, fmtDay, fmtInt } from '../indicadores';
import { usePush } from '../push';

type Usage = { key: string; label: string; group: 'site' | 'banco' | 'arquivos' | 'email' | 'ia'; used: number; limit: number; unit: 'count' | 'bytes' | 'ms'; period: 'day' | 'month' | 'now'; projected: number | null; source: string; help: string };
type Snapshot = {
  takenAt: number; plan: 'free' | 'paid'; dayStart: number; cycleStart: number; cycleEnd: number; cloudflare: 'ok' | 'off' | 'error'; errors: string[]; usage: Usage[];
  workers: { byScript: Array<{ name: string; requests: number; errors: number }>; cpuP50Ms: number | null; cpuP99Ms: number | null; exceededCpu: number; lastHour: { requests: number; errors: number } };
  databases: Array<{ id: string; sizeBytes: number; rowsRead: number; rowsWritten: number }>;
  r2: { used: boolean; storageBytes: number; classA: number; classB: number };
  history: Array<{ date: string; requests: number; errors: number; rowsRead: number; rowsWritten: number; emails: number }>;
};
type Settings = { plan: 'free' | 'paid'; warnPct: number; critPct: number; notifyEmail: boolean; notifyPush: boolean; cycleDay: number; emailDayLimit: number; emailMonthLimit: number };
type Alert = { id: string; metric: string; level: 'WARN' | 'CRIT'; message: string; created_at: number; seen_at: number | null };
type Infra = { settings: Settings; configured: { token: boolean; account: boolean }; env: string; snapshot: Snapshot | null; alerts: Alert[] };

const GROUPS: Array<[Usage['group'], string]> = [['site', 'Site e app'], ['banco', 'Banco de dados'], ['arquivos', 'Arquivos'], ['email', 'E-mails'], ['ia', 'IA dos roteiros']];
const MB = 1024 * 1024;
export function fmtUnit(v: number, unit: Usage['unit']) {
  if (unit === 'bytes') return v >= 1024 * MB ? `${(v / 1024 / MB).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB` : `${(v / MB).toLocaleString('pt-BR', { maximumFractionDigits: v < 10 * MB ? 1 : 0 })} MB`;
  if (unit === 'ms') return v >= 1e6 ? `${(v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi ms` : `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ms`;
  return v >= 1e6 ? `${(v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi` : fmtInt(Math.round(v));
}
const level = (u: Usage, s: Settings) => { const p = (u.used / u.limit) * 100; return p >= s.critPct ? 'crit' : p >= s.warnPct ? 'warn' : u.projected !== null && u.projected >= u.limit ? 'warn' : 'ok'; };
const PERIOD: Record<Usage['period'], string> = { day: 'hoje', month: 'no mês', now: 'agora' };

function Meter({ u, s }: { u: Usage; s: Settings }) {
  const ratio = u.limit ? u.used / u.limit : 0;
  const lv = u.key === 'cpu' ? (ratio >= 1 ? 'crit' : 'ok') : level(u, s);
  return (
    <div className={`meter ${lv}`}>
      <div className="meter-head"><b>{u.label}</b>{lv !== 'ok' && <Badge tone={lv === 'crit' ? 'bad' : 'deal'}>{lv === 'crit' ? 'Crítico' : 'Atenção'}</Badge>}</div>
      <div className="meter-track" role="meter" aria-valuemin={0} aria-valuemax={u.limit} aria-valuenow={u.used} aria-label={u.label}>
        <span style={{ width: `${Math.min(100, ratio * 100)}%` }} />
        <i style={{ left: `${s.warnPct}%` }} title={`Atenção a partir de ${s.warnPct}%`} /><i style={{ left: `${s.critPct}%` }} title={`Crítico a partir de ${s.critPct}%`} />
      </div>
      <div className="meter-nums"><span><b>{fmtUnit(u.used, u.unit)}</b> de {fmtUnit(u.limit, u.unit)} {PERIOD[u.period]}</span><b>{Math.round(ratio * 100)}%</b></div>
      {u.projected !== null && <small className={u.projected >= u.limit ? 'proj over' : 'proj'}>No ritmo atual: {fmtUnit(u.projected, u.unit)} até o fim do {u.period === 'day' ? 'dia' : 'mês'} ({Math.round((u.projected / u.limit) * 100)}%)</small>}
      <small className="muted">{u.help}{u.source === 'sistema' ? ' · contado pelo sistema' : ''}</small>
    </div>
  );
}

export function AdminInfra() {
  const d = useLoad(() => get<Infra>('/api/admin/infra'));
  const a = useAction();
  if (!d.data) return d.error ? <ErrorBox error={d.error} onRetry={d.reload} /> : <Loading />;
  const { snapshot: snap, settings: s, configured, alerts } = d.data;
  const open = alerts.filter(x => !x.seen_at);
  const levels = snap ? snap.usage.map(u => (u.key === 'cpu' ? 'ok' : level(u, s))) : [];
  const worst = open.some(x => x.level === 'CRIT') || levels.includes('crit') ? 'crit' : open.length || levels.includes('warn') ? 'warn' : 'ok';
  const refresh = async () => { if (await a.run(() => post('/api/admin/infra/refresh'))) d.reload(); };

  return (
    <section className="stack infra">
      <div className="row wrap">
        <div><h1 className="h2">Uso e limites</h1>
          <small className="muted">{snap ? `Última leitura: ${dateTime(snap.takenAt)} · atualiza sozinho a cada hora` : 'Ainda sem leitura'} · Plano {s.plan === 'paid' ? 'pago (Workers Paid)' : 'grátis'}</small></div>
        <button className="btn quiet small" onClick={refresh} disabled={a.busy}>{a.busy ? 'Lendo…' : 'Atualizar agora'}</button>
      </div>
      <ErrorBox error={a.error} />

      <div className={`infra-status ${worst}`} role="status">
        <b>{worst === 'ok' ? 'Tudo tranquilo' : worst === 'warn' ? 'Atenção: algum uso está perto do limite' : 'Crítico: risco de o sistema parar ou gerar cobrança extra'}</b>
        <span>{s.plan === 'free'
          ? 'No plano grátis os contadores diários zeram às 20h (horário de MS). Homologação e produção somam no mesmo limite da conta.'
          : `No plano pago o ciclo vai de ${snap ? `${dateTime(snap.cycleStart).slice(0, 5)} a ${dateTime(snap.cycleEnd - 1).slice(0, 5)}` : `dia ${s.cycleDay} a dia ${s.cycleDay}`}. Passar do incluído não derruba o site, gera cobrança.`}</span>
      </div>

      {(!configured.token || !configured.account) && snap?.cloudflare !== 'ok' && <div className="alert">
        <b>Métricas da Cloudflare ainda não ligadas.</b> Por enquanto aparecem só os e-mails enviados e o tamanho deste banco.
        Para ver acessos, processamento e banco, falta cadastrar um token só de leitura (Account Analytics: Read) no segredo <code>CF_ANALYTICS_TOKEN</code> do Worker{!configured.account && <> e o ID da conta em <code>CF_ACCOUNT_ID</code></>}.
      </div>}
      {snap?.cloudflare === 'error' && <div className="alert bad">Não consegui ler a Cloudflare na última tentativa: {snap.errors.join(' · ')}</div>}
      {snap && snap.cloudflare === 'ok' && snap.errors.length > 0 && <div className="alert">Parte das métricas não veio: {snap.errors.join(' · ')}</div>}

      {open.length > 0 && <Panel title={`Avisos em aberto (${open.length})`} action={<button className="btn quiet small" onClick={async () => { if (await a.run(() => post('/api/admin/infra/seen'))) d.reload(); }}>Marcar como vistos</button>}>
        <ul className="infra-alerts">{open.map(x => <li key={x.id} className={x.level === 'CRIT' ? 'crit' : 'warn'}><Badge tone={x.level === 'CRIT' ? 'bad' : 'deal'}>{x.level === 'CRIT' ? 'Crítico' : 'Atenção'}</Badge> <span>{x.message}</span> <small className="muted">{dateTime(x.created_at)}</small></li>)}</ul>
      </Panel>}

      {!snap && <p className="muted">Clique em “Atualizar agora” para a primeira leitura.</p>}
      {snap && GROUPS.map(([g, title]) => {
        const list = snap.usage.filter(u => u.group === g);
        if (!list.length) return null;
        return <Panel key={g} title={title}><div className="meters">{list.map(u => <Meter key={u.key} u={u} s={s} />)}</div></Panel>;
      })}

      {snap?.cloudflare === 'ok' && <div className="charts">
        <TrendChart title="Acessos por dia" points={snap.history.map(h => ({ label: fmtDay(h.date), cur: h.requests }))} height={180} />
        <TrendChart title="Leituras no banco por dia" points={snap.history.map(h => ({ label: fmtDay(h.date), cur: h.rowsRead }))} height={180} />
      </div>}

      {snap?.cloudflare === 'ok' && <Panel title="Detalhes de hoje" note="Os dias seguem o relógio da Cloudflare (UTC): o dia vira às 20h no horário de MS.">
        <div className="mini-stats">
          <span>Processamento típico: <b>{snap.workers.cpuP50Ms ?? '—'} ms</b></span>
          <span>Pior caso (p99): <b>{snap.workers.cpuP99Ms ?? '—'} ms</b></span>
          <span>Erros na última hora: <b>{fmtInt(snap.workers.lastHour.errors)}</b> de {fmtInt(snap.workers.lastHour.requests)}</span>
          {s.plan === 'free' && <span>Acessos que estouraram o processamento: <b>{fmtInt(snap.workers.exceededCpu)}</b></span>}
        </div>
        <table><thead><tr><th>Ambiente</th><th className="num">Acessos hoje</th><th className="num">Erros</th></tr></thead>
          <tbody>{snap.workers.byScript.map(w => <tr key={w.name}><td>{w.name === 'clube-role' ? 'Produção' : w.name === 'clube-role-homolog' ? 'Homologação' : w.name}</td><td className="num">{fmtInt(w.requests)}</td><td className="num">{fmtInt(w.errors)}</td></tr>)}
            {!snap.workers.byScript.length && <tr><td colSpan={3} className="muted">Sem acessos hoje.</td></tr>}</tbody></table>
      </Panel>}

      <Config s={s} onSaved={d.reload} />

      {alerts.some(x => x.seen_at) && <Panel title="Avisos anteriores">
        <ul className="infra-alerts past">{alerts.filter(x => x.seen_at).slice(0, 15).map(x => <li key={x.id}><small className="muted">{dateTime(x.created_at)}</small> <span>{x.message}</span></li>)}</ul>
      </Panel>}
    </section>
  );
}

function Config({ s, onSaved }: { s: Settings; onSaved: () => void }) {
  const [f, setF] = useState(s);
  useEffect(() => setF(s), [s]);
  const a = useAction();
  const push = usePush();
  const num = (k: keyof Settings) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: Number(e.target.value) });
  const save = async (e: React.FormEvent) => { e.preventDefault(); if (await a.run(() => post('/api/admin/settings/infra', f))) onSaved(); };
  return (
    <Panel title="Avisos e plano">
      <form className="stack" onSubmit={save}>
        <div className="form-grid">
          <Field label="Plano da Cloudflare" help="Mude para “pago” quando o Workers Paid for ativado."><select value={f.plan} onChange={e => setF({ ...f, plan: e.target.value as Settings['plan'] })}><option value="free">Grátis</option><option value="paid">Pago (Workers Paid)</option></select></Field>
          {f.plan === 'paid' && <Field label="Dia em que o ciclo vira" help="Dia da assinatura do plano pago (1 a 28)."><input type="number" min={1} max={28} value={f.cycleDay} onChange={num('cycleDay')} /></Field>}
          <Field label="Aviso de atenção a partir de (%)"><input type="number" min={10} max={99} value={f.warnPct} onChange={num('warnPct')} /></Field>
          <Field label="Aviso crítico a partir de (%)"><input type="number" min={20} max={100} value={f.critPct} onChange={num('critPct')} /></Field>
          <Field label="Limite de e-mails por dia" help="Do provedor de e-mail (Resend grátis: 100)."><input type="number" min={1} value={f.emailDayLimit} onChange={num('emailDayLimit')} /></Field>
          <Field label="Limite de e-mails por mês" help="Resend grátis: 3.000."><input type="number" min={1} value={f.emailMonthLimit} onChange={num('emailMonthLimit')} /></Field>
        </div>
        <label className="check"><input type="checkbox" checked={f.notifyEmail} onChange={e => setF({ ...f, notifyEmail: e.target.checked })} /> Mandar e-mail aos administradores quando surgir um aviso</label>
        <label className="check"><input type="checkbox" checked={f.notifyPush} onChange={e => setF({ ...f, notifyPush: e.target.checked })} /> Mandar notificação no celular dos administradores</label>
        <div className="row wrap">
          <small className="muted">Neste aparelho: {push.state === 'on' ? 'notificações ligadas' : push.state === 'denied' ? 'notificações bloqueadas no navegador' : push.state === 'install' ? 'no iPhone, instale o app na tela inicial para receber' : push.state === 'unsupported' ? 'este navegador não recebe notificações' : 'notificações desligadas'}</small>
          {push.state === 'off' && <button type="button" className="btn quiet small" onClick={() => void push.enable()}>Receber avisos neste aparelho</button>}
        </div>
        <ErrorBox error={a.error ?? push.error} />
        <div><button className="btn primary" disabled={a.busy}>Salvar</button></div>
      </form>
    </Panel>
  );
}

/** Faixa no topo do painel quando há aviso em aberto (some ao marcar como visto). */
export function InfraAviso({ section }: { section: string }) {
  const r = useLoad(() => get<{ open: number; crit: number; top: { message: string; level: string } | null }>('/api/admin/infra/open'), [section]);
  if (!r.data?.open || section === 'sistema') return null;
  return (
    <a className={`infra-banner ${r.data.crit ? 'crit' : 'warn'}`} href="#/admin/sistema">
      <b>{r.data.crit ? 'Crítico' : 'Atenção'}: uso da Cloudflare</b> <span>{r.data.top?.message}</span> <u>Ver detalhes</u>
    </a>
  );
}

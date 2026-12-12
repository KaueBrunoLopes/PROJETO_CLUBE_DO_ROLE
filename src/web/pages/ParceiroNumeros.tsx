// DEC-041: números da própria empresa no painel do parceiro. Só contagens agregadas; nenhum dado de cliente.
import { useState } from 'react';
import { get } from '../api';
import { CrError, CrLoading } from '../cliente';
import { useLoad } from '../ui';

type Stats = {
  partners: string[]; days: number; from: string; to: string; uses: number; prev: number; customers: number;
  byDay: Array<{ day: string; n: number }>; byOffer: Array<{ title: string; n: number }>; byLocation: Array<{ name: string; n: number }>; byWeekday: number[];
};
const DOW = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const int = (v: number) => v.toLocaleString('pt-BR');
const ddmm = (d: string) => d.split('-').reverse().slice(0, 2).join('/');

export function ParceiroNumeros() {
  const [days, setDays] = useState(30);
  const s = useLoad(() => get<Stats>(`/api/operator/stats?days=${days}`), [days]);
  const d = s.data;
  const diff = d && d.prev ? Math.round(((d.uses - d.prev) / d.prev) * 100) : null;
  const maxDay = Math.max(1, ...(d?.byDay.map(x => x.n) ?? [1]));
  const maxW = Math.max(1, ...(d?.byWeekday ?? [1]));
  return (
    <section className="cr-stack">
      <div className="cr-chips" role="group" aria-label="Período">
        {[7, 30, 90].map(n => <button key={n} type="button" className="cr-chip" aria-pressed={days === n} onClick={() => setDays(n)}>{n} dias</button>)}
      </div>
      {s.loading && !d ? <CrLoading /> : <CrError error={s.error} />}
      {d && <div className="cr-stack pn" aria-busy={s.loading}>
        <div className="pn-kpis">
          <div className="cr-card pn-kpi"><span className="cr-caption cr-muted">Cupons usados</span><b>{int(d.uses)}</b><span className="cr-caption">{diff == null ? (d.uses ? 'primeiro período com uso' : 'sem uso ainda') : `${diff > 0 ? '▲' : diff < 0 ? '▼' : '='} ${Math.abs(diff)}% vs. ${d.days} dias antes`}</span></div>
          <div className="cr-card pn-kpi"><span className="cr-caption cr-muted">Clientes diferentes</span><b>{int(d.customers)}</b><span className="cr-caption">assinantes do clube</span></div>
        </div>
        <div className="cr-card pn-box">
          <h2 className="pn-title">Por dia</h2>
          <div className="pn-cols" role="img" aria-label={`Cupons usados por dia, de ${ddmm(d.from)} a ${ddmm(d.to)}`}>
            {d.byDay.map(x => <span key={x.day} className="pn-col" title={`${ddmm(x.day)}: ${x.n}`} style={{ height: `${Math.max(x.n ? 6 : 2, (x.n / maxDay) * 100)}%` }} />)}
          </div>
          <div className="cr-caption cr-muted pn-axis"><span>{ddmm(d.from)}</span><span>{ddmm(d.to)}</span></div>
        </div>
        <div className="cr-card pn-box">
          <h2 className="pn-title">Dias da semana</h2>
          <ul className="pn-bars">{d.byWeekday.map((n, i) => <li key={i}><span>{DOW[i]}</span><span className="pn-track"><span style={{ width: `${(n / maxW) * 100}%` }} /></span><b>{int(n)}</b></li>)}</ul>
        </div>
        <div className="cr-card pn-box">
          <h2 className="pn-title">Por oferta</h2>
          {d.byOffer.length ? <ul className="pn-bars">{d.byOffer.map(o => <li key={o.title}><span>{o.title}</span><span className="pn-track"><span style={{ width: `${(o.n / Math.max(1, d.byOffer[0]!.n)) * 100}%` }} /></span><b>{int(o.n)}</b></li>)}</ul> : <p className="cr-caption cr-muted">Nenhum uso no período.</p>}
        </div>
        {d.byLocation.length > 1 && <div className="cr-card pn-box">
          <h2 className="pn-title">Por unidade</h2>
          <ul className="pn-bars">{d.byLocation.map(l => <li key={l.name}><span>{l.name}</span><span className="pn-track"><span style={{ width: `${(l.n / Math.max(1, d.byLocation[0]!.n)) * 100}%` }} /></span><b>{int(l.n)}</b></li>)}</ul>
        </div>}
        <p className="cr-caption cr-muted">Números de {d.partners.join(', ')}. Sem dados pessoais dos clientes.</p>
      </div>}
    </section>
  );
}

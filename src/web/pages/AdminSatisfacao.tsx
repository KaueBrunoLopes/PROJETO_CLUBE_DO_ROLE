import { useEffect, useState } from 'react';
import { get, post } from '../api';
import { Badge, dateTime, ErrorBox, Field, Loading, useAction, useLoad } from '../ui';
import { useEscopo } from '../escopo';
import { BarList, Kpi, Panel, fmtInt, fmtPct } from '../indicadores';
import { SURVEY_FACES } from '../../shared/economia';

type TagCount = { tag: string; n: number };
type Dados = {
  settings: { surveyEnabled: boolean; levels: string; showCommunity: boolean };
  totals: { responses: number; redemptions: number; avg: number | null; good: number; bad: number };
  distribution: Array<{ rating: number; n: number }>;
  tags: { good: TagCount[]; bad: TagCount[] };
  partners: Array<{ id: string; name: string; n: number; avg: number; bad: number; redemptions: number; tags: { good: TagCount[]; bad: TagCount[] } }>;
  comments: Array<{ rating: number; comment: string; tags: string[]; created_at: number; partner: string }>;
};
const nota = (v: number | null) => (v === null ? '—' : v.toFixed(1).replace('.', ','));
const tom = (v: number) => (v >= 4 ? 'ok' : v < 3 ? 'bad' : 'neutral');
const PERIODOS: Array<[number, string]> = [[30, 'Últimos 30 dias'], [90, 'Últimos 90 dias'], [0, 'Tudo']];

/** Painel Tooru: resultado da pesquisa rápida pós-resgate e parâmetros da tela de economia do assinante. */
export function AdminSatisfacao() {
  const esc = useEscopo();
  const [days, setDays] = useState(30);
  const l = useLoad(() => get<Dados>(esc.url(`/api/admin/satisfacao?days=${days}`)), [esc.url, days]);
  const d = l.data;
  return (
    <section className="stack">
      <div className="row wrap" style={{ alignItems: 'center' }}>
        <h1 className="h2">Satisfação e economia</h1>
        <select aria-label="Período" style={{ width: 'auto' }} value={days} onChange={e => setDays(Number(e.target.value))}>{PERIODOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
      </div>
      <p className="muted">Depois que o atendente confirma o cupom, o assinante vê uma pergunta de um toque ("Como foi?") e pode marcar o que achou. As respostas aparecem aqui sem nome nem e-mail.</p>
      <ErrorBox error={l.error} />
      {l.loading && !d && <Loading />}
      {d && <>
        <div className="kpis">
          <Kpi label="Nota média" value={`${nota(d.totals.avg)} / 5`} hint={`${fmtInt(d.totals.responses)} respostas`} />
          <Kpi label="Satisfeitos (4 e 5)" value={d.totals.responses ? fmtPct(d.totals.good / d.totals.responses) : '—'} hint={`${fmtInt(d.totals.good)} respostas`} />
          <Kpi label="Insatisfeitos (1 e 2)" value={d.totals.responses ? fmtPct(d.totals.bad / d.totals.responses) : '—'} hint={`${fmtInt(d.totals.bad)} respostas`} />
          <Kpi label="Taxa de resposta" value={d.totals.redemptions ? fmtPct(Math.min(1, d.totals.responses / d.totals.redemptions)) : '—'} hint={`${fmtInt(d.totals.redemptions)} cupons usados no período`} />
        </div>
        <div className="charts">
          <Panel title="Notas"><BarList rows={[...d.distribution].reverse().map(x => ({ label: `${x.rating} · ${SURVEY_FACES[x.rating - 1]}`, value: x.n }))} empty="Sem respostas no período." /></Panel>
          <Panel title="O que mandou bem"><BarList rows={d.tags.good.map(t => ({ label: t.tag, value: t.n }))} empty="Nenhuma marca ainda." /></Panel>
          <Panel title="O que pode melhorar"><BarList rows={d.tags.bad.map(t => ({ label: t.tag, value: t.n }))} empty="Nenhuma reclamação marcada." /></Panel>
        </div>
        <Panel title="Por parceiro" note="Ordenado pela pior nota primeiro, para agir onde dói.">
          {d.partners.length ? <div className="scroll"><table><thead><tr><th>Parceiro</th><th className="num">Nota</th><th className="num">Respostas</th><th className="num">Cupons usados</th><th>Destaques</th></tr></thead>
            <tbody>{d.partners.map(p => (
              <tr key={p.id}>
                <td><b>{p.name}</b></td>
                <td className="num"><Badge tone={tom(p.avg)}>{nota(p.avg)}</Badge></td>
                <td className="num">{fmtInt(p.n)}{p.bad > 0 && <><br /><span className="muted">{fmtInt(p.bad)} insatisfeito{p.bad > 1 ? 's' : ''}</span></>}</td>
                <td className="num">{fmtInt(p.redemptions)}</td>
                <td>{[...p.tags.bad.slice(0, 2).map(t => `− ${t.tag} (${t.n})`), ...p.tags.good.slice(0, 2).map(t => `+ ${t.tag} (${t.n})`)].join(' · ') || <span className="muted">—</span>}</td>
              </tr>
            ))}</tbody></table></div> : <p className="muted">Sem respostas no período.</p>}
        </Panel>
        <Panel title="Comentários recentes">
          {d.comments.length ? <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {d.comments.map((c, i) => <li key={i}><Badge tone={tom(c.rating)}>{c.rating}/5</Badge> <b>{c.partner}</b> <span className="muted">· {dateTime(c.created_at)}</span><br />{c.comment}{c.tags.length > 0 && <span className="muted"> ({c.tags.join(', ')})</span>}</li>)}
          </ul> : <p className="muted">Nenhum comentário no período.</p>}
        </Panel>
        <Parametros s={d.settings} onSaved={l.reload} />
      </>}
    </section>
  );
}

function Parametros({ s, onSaved }: { s: Dados['settings']; onSaved: () => void }) {
  const [f, setF] = useState(s);
  useEffect(() => setF(s), [s]);
  const a = useAction();
  const save = async () => { if (await a.run(() => post('/api/admin/settings/satisfacao', f))) onSaved(); };
  return (
    <Panel title="Parâmetros">
      <label className="check"><input type="checkbox" checked={f.surveyEnabled} onChange={e => setF({ ...f, surveyEnabled: e.target.checked })} /> Mostrar a pesquisa depois do resgate</label>
      <label className="check"><input type="checkbox" checked={f.showCommunity} onChange={e => setF({ ...f, showCommunity: e.target.checked })} /> Mostrar na tela de economia quanto a cidade inteira já economizou</label>
      <Field label="Níveis da tela de economia" help='Formato "Nome:valor em reais", separados por ponto e vírgula. De 2 a 10 níveis; o primeiro começa em 0. Ex.: Estreante:0;Rolezeiro:50;De Rolê:150'>
        <input value={f.levels} maxLength={400} onChange={e => setF({ ...f, levels: e.target.value })} />
      </Field>
      <ErrorBox error={a.error} />
      <div><button className="btn" disabled={a.busy} onClick={save}>{a.busy ? 'Salvando…' : 'Salvar'}</button></div>
    </Panel>
  );
}

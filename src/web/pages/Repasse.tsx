// Relatório de repasse entre as partes (DEC-063): painel Tooru (admin) e área só leitura do sócio (#/repasse).
import { useEffect, useMemo, useState } from 'react';
import { readSheet } from 'read-excel-file/browser';
import { del, get, post } from '../api';
import { Badge, brl, date, dateTime, ErrorBox, Field, Loading, Tabs, useAction, useLoad } from '../ui';
import { useEscopo } from '../escopo';
import { canonicalJson, chainHash, sha256Hex, WARNING_TEXT, type FeeTable, type Report, type Terms } from '../../shared/repasse';
import '../repasse.css';

type Rep = Report & { scope: { cityId: string | null; editionId: string | null; label: string }; statementSource: string | null };
type Closing = {
  id: string; seq: number; period_start: string; period_end: string; scope_label: string; report_sha256: string; chain_sha256: string; prev_chain_sha256?: string;
  closed_at: number; closed_email: string | null; owner_ack_at: number | null; ack_email: string | null; owner_ack_note: string | null;
  superseded_at: number | null; supersede_reason: string | null; divergence_note: string | null; totals?: Report['totals'];
};
type TermsRow = Terms & { createdAt: number; createdBy: string | null };
type Base = '/api/admin/repasse' | '/api/repasse';

const pctTxt = (bp: number) => `${(bp / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
const PAYER: Record<string, string> = { BEFORE_SPLIT: 'Saem antes da divisão (cada parte paga na proporção da sua %)', TOORU: 'Pagos só pela Tooru', OWNER: 'Pagos só pelo titular do De Rolê' };
const KIND: Record<string, string> = { VENDA: 'Venda', ESTORNO: 'Estorno', CONTESTACAO: 'Contestação', CONTESTACAO_REVERTIDA: 'Contestação revertida' };
const ACTIONS: Record<string, string> = {
  SETTLEMENT_TERMS_CREATED: 'Nova versão do acordo', SETTLEMENT_COST_ADDED: 'Custo fixo lançado', SETTLEMENT_COST_VOIDED: 'Custo fixo anulado', SETTLEMENT_COSTS_COPIED: 'Custos copiados do mês anterior',
  STATEMENT_API_IMPORTED: 'Extrato lido do Asaas', STATEMENT_FILE_IMPORTED: 'Extrato enviado por arquivo', SETTLEMENT_CLOSED: 'Período fechado', SETTLEMENT_SUPERSEDED: 'Fechamento substituído',
  SETTLEMENT_ACKNOWLEDGED: 'Ciência do sócio', SETTLEMENT_CLOSING_VIEWED: 'Sócio abriu o fechamento', FINANCE_VIEWER_GRANTED: 'Acesso do sócio liberado', FINANCE_VIEWER_REVOKED: 'Acesso do sócio removido',
  SETTLEMENT_ASAAS_SYNC: 'Cobranças atualizadas do Asaas',
};
const ERRORS: Record<string, string> = {
  PERIOD_CLOSED: 'Esse período já está fechado. Para mudar, substitua o fechamento primeiro.',
  PERIOD_ALREADY_CLOSED: 'Já existe fechamento para parte desse período.',
  PERIOD_NOT_ENDED: 'Só dá para fechar um período que já terminou.',
  TERMS_MISSING: 'Cadastre o acordo (percentuais) com data de início antes de fechar.',
  DIVERGENCE_NOTE_REQUIRED: 'Há avisos no relatório: escreva a justificativa para fechar assim mesmo.',
  PERCENT_OVER_100: 'A soma dos percentuais passa de 100%.',
  ASAAS_NOT_CONFIGURED: 'Chave do Asaas não configurada neste ambiente.',
};
const errText = (e: string | null) => (e ? Object.entries(ERRORS).find(([k]) => e.includes(k))?.[1] ?? e : null);

function lastMonth(): { start: string; end: string } {
  const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1);
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1;
  return { start: `${y}-${String(m).padStart(2, '0')}-01`, end: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) };
}
const ymd = (s: string) => s.split('-').reverse().join('/');
/** Imprime com um título que vira o nome do PDF salvo (o navegador usa o título da página). */
function imprimir(rep: { period: { start: string; end: string } }, seq?: number) {
  const old = document.title;
  document.title = `Repasse ${rep.period.start} a ${rep.period.end}${seq ? ` - fechamento ${seq}` : ' - previa'}`;
  window.addEventListener('afterprint', () => { document.title = old; }, { once: true });
  window.print();
}

// ---------------- Painel Tooru ----------------
type Tab = 'relatorio' | 'acordo' | 'custos' | 'extrato' | 'fechamentos' | 'socio';
export function AdminRepasse() {
  const [tab, setTab] = useState<Tab>('relatorio');
  const [per, setPer] = useState(lastMonth);
  return (
    <section className="stack repasse">
      <div className="row wrap"><h1 className="h2">Repasse entre as partes</h1></div>
      <p className="muted">Quanto entrou, quanto o Asaas cobrou, os custos fixos e quanto fica com cada parte, conforme o acordo cadastrado. O dinheiro continua caindo na conta Asaas do titular: aqui é o relatório e o registro, sem transferência automática.</p>
      <Tabs<Tab> value={tab} onChange={setTab} items={[['relatorio', 'Relatório'], ['acordo', 'Acordo e %'], ['custos', 'Custos fixos'], ['extrato', 'Extrato Asaas'], ['fechamentos', 'Fechamentos'], ['socio', 'Sócio e histórico']]} />
      {(tab === 'relatorio' || tab === 'extrato') && <Periodo value={per} onChange={setPer} />}
      {tab === 'relatorio' && <RelatorioAdmin per={per} />}
      {tab === 'acordo' && <Acordo />}
      {tab === 'custos' && <Custos />}
      {tab === 'extrato' && <Extrato per={per} />}
      {tab === 'fechamentos' && <Fechamentos base="/api/admin/repasse" admin />}
      {tab === 'socio' && <><Socios /><Historico base="/api/admin/repasse" /></>}
    </section>
  );
}

function Periodo({ value, onChange }: { value: { start: string; end: string }; onChange: (v: { start: string; end: string }) => void }) {
  const month = value.start.slice(0, 7);
  const isMonth = value.start.endsWith('-01') && value.end === new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).toISOString().slice(0, 10);
  const setMonth = (m: string) => { if (!m) return; const [y, mm] = m.split('-').map(Number); onChange({ start: `${m}-01`, end: new Date(Date.UTC(y!, mm!, 0)).toISOString().slice(0, 10) }); };
  return (
    <div className="card periodo no-print">
      <Field label="Mês"><input type="month" value={isMonth ? month : ''} onChange={e => setMonth(e.target.value)} /></Field>
      <span className="muted">ou</span>
      <Field label="De"><input type="date" value={value.start} onChange={e => onChange({ ...value, start: e.target.value })} /></Field>
      <Field label="Até"><input type="date" value={value.end} onChange={e => onChange({ ...value, end: e.target.value })} /></Field>
    </div>
  );
}

function RelatorioAdmin({ per }: { per: { start: string; end: string } }) {
  const scope = useEscopo();
  const r = useLoad(() => get<{ report: Rep; closedOverlaps: Closing[]; notSynced: number }>(scope.url(`/api/admin/repasse/relatorio?start=${per.start}&end=${per.end}`)), [per.start, per.end, scope.qs]);
  const a = useAction();
  const [progress, setProgress] = useState('');
  const [note, setNote] = useState('');
  const [closing, setClosing] = useState(false);
  const sync = async () => {
    await a.run(async () => {
      let cursor = '', total = 0;
      for (let i = 0; i < 200; i++) {
        const x = await post<{ done: boolean; cursor: string; updated: number }>(scope.url('/api/admin/repasse/sincronizar'), { cursor });
        total += x.updated; cursor = x.cursor; setProgress(`${total} cobranças atualizadas…`);
        if (x.done) break;
      }
      setProgress(`${total} cobranças atualizadas do Asaas.`);
    });
    r.reload();
  };
  const close = async () => {
    if (await a.run(() => post(scope.url('/api/admin/repasse/fechamentos'), { start: per.start, end: per.end, divergenceNote: note.trim() || null }))) { setClosing(false); setNote(''); r.reload(); }
  };
  if (r.loading && !r.data) return <Loading />;
  if (r.error) return <ErrorBox error={r.error} onRetry={r.reload} />;
  const rep = r.data!.report;
  const closed = r.data!.closedOverlaps;
  return (
    <div className="stack">
      <div className="row wrap no-print">
        <button className="btn quiet" onClick={sync} disabled={a.busy}>Atualizar com o Asaas</button>
        <button className="btn quiet" onClick={() => imprimir(rep)}>Imprimir ou salvar PDF</button>
        {!closed.length && <button className="btn primary" onClick={() => setClosing(true)} disabled={a.busy}>Fechar este período</button>}
        <small className="muted grow">{progress || (r.data!.notSynced ? `${r.data!.notSynced} cobrança(s) ainda sem o líquido real do Asaas.` : 'Líquido real do Asaas em todas as cobranças.')}</small>
      </div>
      {closed.length > 0 && <div className="alert no-print">Período com fechamento: {closed.map(c => `nº ${c.seq} (${ymd(c.period_start)} a ${ymd(c.period_end)}, ${c.scope_label})`).join('; ')}. A prévia abaixo é recalculada agora; o documento oficial é o do fechamento.</div>}
      {closing && (
        <div className="card stack no-print">
          <h2 className="h3">Fechar {ymd(per.start)} a {ymd(per.end)} · {rep.scope.label}</h2>
          <p className="muted">O relatório vira um documento travado: guarda uma foto dos números com um código de conferência (hash) ligado ao fechamento anterior. Depois disso, custos e percentuais desse período não mudam; se algo estiver errado, o fechamento é substituído por um novo, e os dois ficam no histórico.</p>
          {rep.quality.warnings.length > 0 && <>
            <ul className="avisos">{rep.quality.warnings.map(w => <li key={w}>{WARNING_TEXT[w] ?? w}</li>)}</ul>
            <Field label="Justificativa (vai no documento)"><textarea rows={3} value={note} onChange={e => setNote(e.target.value)} placeholder="Ex.: extrato conferido manualmente; diferença de R$ 0,49 é a nota fiscal." /></Field>
          </>}
          <div className="row"><button className="btn primary" onClick={close} disabled={a.busy}>Confirmar fechamento</button><button className="link" onClick={() => setClosing(false)}>Cancelar</button></div>
        </div>
      )}
      <ErrorBox error={errText(a.error)} />
      <RelatorioDoc rep={rep} />
    </div>
  );
}

// ---------------- Documento (tela e impressão) ----------------
export function RelatorioDoc({ rep, closing }: { rep: Rep; closing?: Closing }) {
  const t = rep.totals;
  const last = rep.terms.at(-1);
  const pctTooru = rep.splits.length === 1 && rep.splits[0]!.termsVersion ? pctTxt(rep.splits[0]!.tooruBp) : rep.splits.filter(s => s.termsVersion).map(s => `${pctTxt(s.tooruBp)} (v${s.termsVersion})`).join(' / ');
  const pctOwner = rep.splits.length === 1 && rep.splits[0]!.termsVersion ? pctTxt(10000 - rep.splits[0]!.tooruBp) : rep.splits.filter(s => s.termsVersion).map(s => `${pctTxt(10000 - s.tooruBp)} (v${s.termsVersion})`).join(' / ');
  const tooruLabel = last?.tooruLabel ?? 'Tooru', ownerLabel = last?.ownerLabel ?? 'Titular do De Rolê';
  return (
    <article className="doc print-doc">
      <header className="doc-head">
        <div><img src="/marca/tooru-icone-bordo.svg" alt="" width={40} height={40} /><strong>TOORU</strong><span className="muted"> · Clube do Rolê</span></div>
        <div className="doc-title">
          <h1>Relatório de repasse</h1>
          <p>{ymd(rep.period.start)} a {ymd(rep.period.end)} · {rep.scope.label}</p>
          {closing ? <p><Badge tone={closing.superseded_at ? 'bad' : 'ok'}>{closing.superseded_at ? `Fechamento nº ${closing.seq} substituído` : `Fechamento nº ${closing.seq}`}</Badge> fechado em {dateTime(closing.closed_at)}{closing.closed_email ? ` por ${closing.closed_email}` : ''}</p>
            : <p><Badge tone="deal">Prévia, período não fechado</Badge> gerada em {dateTime(rep.generatedAt)}</p>}
        </div>
      </header>

      <section className="doc-kpis">
        <div><span>Vendas brutas</span><strong>{brl(t.grossCents)}</strong><small>{t.sales} cobrança(s)</small></div>
        <div><span>Líquido depois do Asaas</span><strong>{brl(t.netCents)}</strong><small>taxas, NF, estornos e contestações</small></div>
        <div><span>Valor a dividir</span><strong>{brl(t.distributableCents)}</strong><small>depois de retenções e custos</small></div>
        <div className="parte tooru-p"><span>{tooruLabel}{pctTooru ? ` · ${pctTooru}` : ''}</span><strong>{brl(t.tooruCents)}</strong></div>
        <div className="parte owner-p"><span>{ownerLabel}{pctOwner ? ` · ${pctOwner}` : ''}</span><strong>{brl(t.ownerCents)}</strong></div>
      </section>

      {rep.quality.warnings.length > 0 && <ul className="avisos">{rep.quality.warnings.map(w => <li key={w}>{WARNING_TEXT[w] ?? w}</li>)}</ul>}
      {closing?.divergence_note && <p className="nota"><strong>Justificativa do fechamento:</strong> {closing.divergence_note}</p>}

      <h2>1. Demonstrativo</h2>
      <table className="dem">
        <tbody>
          <tr><td>Vendas brutas (cobranças confirmadas no período)</td><td className="num">{brl(t.grossCents)}</td></tr>
          <tr><td>(−) Taxas do Asaas {rep.quality.estimatedFees ? `(${rep.quality.realFees} reais, ${rep.quality.estimatedFees} estimadas)` : '(valores reais informados pelo Asaas)'}</td><td className="num">−{brl(t.asaasFeeCents)}</td></tr>
          {t.invoiceFeeCents > 0 && <tr><td>(−) Notas fiscais</td><td className="num">−{brl(t.invoiceFeeCents)}</td></tr>}
          {t.refundsCents !== 0 && <tr><td>(−) Estornos no período</td><td className="num">{brl(t.refundsCents)}</td></tr>}
          {t.chargebacksCents !== 0 && <tr><td>(±) Contestações no período</td><td className="num">{brl(t.chargebacksCents)}</td></tr>}
          <tr className="sub"><td>Líquido</td><td className="num">{brl(t.netCents)}</td></tr>
          {t.deductionsCents !== 0 && <tr><td>(−) Retenções do acordo</td><td className="num">−{brl(t.deductionsCents)}</td></tr>}
          {t.costsCents !== 0 && <tr><td>(−) Custos fixos {last && last.fixedCostsPayer !== 'BEFORE_SPLIT' ? `(descontados de ${last.fixedCostsPayer === 'TOORU' ? tooruLabel : ownerLabel})` : ''}</td><td className="num">−{brl(t.costsCents)}</td></tr>}
          <tr className="sub"><td>Valor a dividir</td><td className="num">{brl(t.distributableCents)}</td></tr>
          <tr className="tot"><td>{tooruLabel}</td><td className="num">{brl(t.tooruCents)}</td></tr>
          <tr className="tot"><td>{ownerLabel}</td><td className="num">{brl(t.ownerCents)}</td></tr>
        </tbody>
      </table>

      <h2>2. Acordo aplicado</h2>
      {rep.terms.length ? (
        <table>
          <thead><tr><th>Versão</th><th>Vale desde</th><th>{tooruLabel}</th><th>{ownerLabel}</th><th>Retenções</th><th>Custos fixos</th><th>Motivo</th></tr></thead>
          <tbody>{rep.terms.map(x => <tr key={x.version}><td>v{x.version}{x.cityId ? ' (cidade)' : ''}</td><td>{ymd(x.effectiveFrom)}</td><td>{pctTxt(x.tooruBp)} do valor a dividir</td><td>o restante</td><td>{x.deductions.length ? x.deductions.map(d => `${d.label} ${pctTxt(d.bp)}`).join(', ') : '—'}</td><td>{PAYER[x.fixedCostsPayer]}</td><td>{x.reason}</td></tr>)}</tbody>
        </table>
      ) : <p className="muted">Nenhum acordo cadastrado para estas datas.</p>}
      {rep.splits.length > 1 && (
        <table>
          <thead><tr><th>Divisão por versão</th><th className="num">Líquido</th><th className="num">Retenções</th><th className="num">Custos</th><th className="num">A dividir</th><th className="num">{tooruLabel}</th><th className="num">{ownerLabel}</th></tr></thead>
          <tbody>{rep.splits.map(s => <tr key={String(s.termsVersion)}><td>{s.termsVersion ? `v${s.termsVersion} (${pctTxt(s.tooruBp)})` : 'Sem acordo'}</td><td className="num">{brl(s.netCents)}</td><td className="num">{brl(s.deductions.reduce((x, d) => x + d.cents, 0))}</td><td className="num">{brl(s.costsCents)}</td><td className="num">{brl(s.baseCents)}</td><td className="num">{brl(s.tooruCents)}</td><td className="num">{brl(s.ownerCents)}</td></tr>)}</tbody>
        </table>
      )}

      <h2>3. Por forma de pagamento</h2>
      {rep.byMethod.length ? (
        <table>
          <thead><tr><th>Forma</th><th className="num">Cobranças</th><th className="num">Bruto</th><th className="num">Taxas + NF</th><th className="num">Líquido</th><th className="num">Custo efetivo</th></tr></thead>
          <tbody>{rep.byMethod.map(m => <tr key={m.method}><td>{m.method}</td><td className="num">{m.count}</td><td className="num">{brl(m.grossCents)}</td><td className="num">{brl(m.feeCents)}</td><td className="num">{brl(m.netCents)}</td><td className="num">{m.grossCents ? pctTxt(Math.round((m.feeCents / m.grossCents) * 10000)) : '—'}</td></tr>)}</tbody>
        </table>
      ) : <p className="muted">Nenhuma venda no período.</p>}

      <h2>4. Custos fixos</h2>
      {rep.costs.length ? (
        <table>
          <thead><tr><th>Custo</th><th>Mês</th><th className="num">Valor do mês</th><th className="num">Dias no período</th><th className="num">Considerado</th></tr></thead>
          <tbody>{rep.costs.map(c => <tr key={c.id}><td>{c.label}</td><td>{c.month.split('-').reverse().join('/')}</td><td className="num">{brl(c.amountCents)}</td><td className="num">{c.days} de {c.daysInMonth}</td><td className="num">{brl(c.appliedCents)}</td></tr>)}</tbody>
        </table>
      ) : <p className="muted">Nenhum custo fixo lançado para o período.</p>}

      <h2>5. Conferência com o extrato do Asaas</h2>
      <Conferencia rep={rep} />

      <h2>6. Lançamentos</h2>
      {rep.lines.length ? (
        <table className="small">
          <thead><tr><th>Data</th><th>Tipo</th><th>Cobrança Asaas</th><th>Forma</th><th className="num">Bruto</th><th className="num">Taxa</th><th className="num">Líquido</th><th>Taxa de</th><th>Acordo</th></tr></thead>
          <tbody>{rep.lines.map(l => <tr key={`${l.paymentId}-${l.kind}`}><td>{ymd(l.date)}</td><td>{KIND[l.kind]}</td><td className="mono">{l.paymentId}</td><td>{l.method}{l.installment ? ` ${l.installment}` : ''}</td><td className="num">{brl(l.grossCents)}</td><td className="num">{brl(l.feeCents + l.invoiceFeeCents)}</td><td className="num">{brl(l.netCents)}</td><td>{l.feeSource === 'ASAAS' ? 'Asaas' : 'estimada'}</td><td>{l.termsVersion ? `v${l.termsVersion}` : '—'}</td></tr>)}</tbody>
        </table>
      ) : <p className="muted">Sem lançamentos.</p>}
      <p className="muted small">Sem dados pessoais de clientes: cada linha é identificada pelo código da cobrança no Asaas, que os dois podem conferir na conta. Estornos e contestações saem pelo valor cheio (a taxa da venda não volta); a conferência com o extrato mostra o valor real.</p>

      <h2>7. Integridade e assinaturas</h2>
      {closing ? (
        <div className="hashes">
          <p><span>Código do relatório (SHA-256)</span><code>{closing.report_sha256}</code></p>
          <p><span>Código da cadeia de fechamentos</span><code>{closing.chain_sha256}</code></p>
          {closing.owner_ack_at ? <p><span>Ciência do sócio</span>{dateTime(closing.owner_ack_at)}{closing.ack_email ? ` · ${closing.ack_email}` : ''}{closing.owner_ack_note ? ` · "${closing.owner_ack_note}"` : ''}</p> : <p><span>Ciência do sócio</span>pendente</p>}
          {closing.superseded_at && <p><span>Substituído</span>{dateTime(closing.superseded_at)} · {closing.supersede_reason}</p>}
        </div>
      ) : <p className="muted">Prévia sem código de conferência: o código é gerado no fechamento do período.</p>}
      <div className="assinaturas">
        <div><div className="linha" /><strong>{last?.tooruSigner || tooruLabel}</strong><small>{tooruLabel}</small></div>
        <div><div className="linha" /><strong>{last?.ownerSigner || ownerLabel}</strong><small>{ownerLabel}</small></div>
      </div>
      <p className="local">Local e data: ______________________________________________</p>
    </article>
  );
}

function Conferencia({ rep }: { rep: Rep }) {
  const c = rep.reconciliation;
  if (!c.statementLines && !rep.statementSource) return <p className="muted">Extrato do período ainda não importado. Use a aba "Extrato Asaas" (leitura pela API ou envio do arquivo exportado do Asaas).</p>;
  return (
    <div className="stack-sm">
      <p>Fonte: <strong>{rep.statementSource === 'API' ? 'extrato lido do Asaas pela API' : 'arquivo de extrato exportado do Asaas'}</strong> · {c.statementLines} linha(s) no período · {c.checked} venda(s) conferida(s), {c.matched} batem{c.divergent.length ? `, ${c.divergent.length} com diferença` : ''}{c.missing.length ? `, ${c.missing.length} sem linha no extrato` : ''}.</p>
      {c.divergent.length > 0 && (
        <table className="small"><thead><tr><th>Cobrança</th><th className="num">Esperado</th><th className="num">No extrato</th><th className="num">Diferença</th></tr></thead>
          <tbody>{c.divergent.map(d => <tr key={d.paymentId}><td className="mono">{d.paymentId}</td><td className="num">{brl(d.expectedCents)}</td><td className="num">{brl(d.statementCents)}</td><td className="num bad">{brl(d.diffCents)}</td></tr>)}</tbody></table>
      )}
      {c.missing.length > 0 && <p className="small">Sem linha no extrato: <span className="mono">{c.missing.join(', ')}</span></p>}
      {c.byType.length > 0 && (
        <table className="small"><thead><tr><th>Movimento do extrato no período (por tipo)</th><th className="num">Linhas</th><th className="num">Total</th></tr></thead>
          <tbody>{c.byType.map(b => <tr key={b.type}><td>{b.type}</td><td className="num">{b.count}</td><td className="num">{brl(b.cents)}</td></tr>)}</tbody></table>
      )}
      {c.unlinked > 0 && <p className="small muted">{c.unlinked} linha(s) do extrato sem ligação com vendas do clube ({brl(c.unlinkedCents)}): transferências, notas fiscais, tarifas ou outras cobranças da conta.</p>}
    </div>
  );
}

// ---------------- Acordo ----------------
// Sugestão inicial do formulário = tabela pública do Asaas consultada em 11/12/2026 (asaas.com/precos-e-taxas). Confira na sua conta.
const ASAAS_PUBLIC_FEES: FeeTable = { pixFixedCents: 159, cardFixedCents: 49, cardFixedPerInstallment: false, card1Bp: 299, card2to6Bp: 349, card7to12Bp: 399, card13to21Bp: 429, invoiceFeeCents: 49 };
const toBp = (v: string) => { const n = Number(v.replace(',', '.')); return v.trim() !== '' && Number.isFinite(n) ? Math.round(n * 100) : null; };
const toCents = (v: string) => { const n = Number(v.replace(/\./g, '').replace(',', '.')); return v.trim() !== '' && Number.isFinite(n) ? Math.round(n * 100) : null; };
const bpStr = (bp: number) => String(bp / 100).replace('.', ',');
const centsStr = (c: number) => (c / 100).toFixed(2).replace('.', ',');

function Acordo() {
  const terms = useLoad(() => get<{ terms: TermsRow[] }>('/api/admin/repasse/acordo'));
  const scope = useEscopo();
  const [f, setF] = useState<Record<string, string> | null>(null);
  const [ded, setDed] = useState<Array<{ label: string; pct: string }>>([]);
  const [payer, setPayer] = useState<Terms['fixedCostsPayer']>('BEFORE_SPLIT');
  const [perInst, setPerInst] = useState(false);
  const [city, setCity] = useState('');
  const a = useAction();
  const start = () => {
    const cur = terms.data?.terms[0];
    const fees = cur?.fees ?? ASAAS_PUBLIC_FEES;
    setF({
      effectiveFrom: '', tooru: cur ? bpStr(cur.tooruBp) : '', tooruLabel: cur?.tooruLabel ?? 'Tooru', ownerLabel: cur?.ownerLabel ?? 'Titular do De Rolê',
      tooruSigner: cur?.tooruSigner ?? '', ownerSigner: cur?.ownerSigner ?? '', reason: '',
      pix: centsStr(fees.pixFixedCents), cardFixed: centsStr(fees.cardFixedCents), c1: bpStr(fees.card1Bp), c26: bpStr(fees.card2to6Bp), c712: bpStr(fees.card7to12Bp), c1321: bpStr(fees.card13to21Bp), nf: centsStr(fees.invoiceFeeCents),
    });
    setDed((cur?.deductions ?? []).map(d => ({ label: d.label, pct: bpStr(d.bp) })));
    setPayer(cur?.fixedCostsPayer ?? 'BEFORE_SPLIT'); setPerInst(fees.cardFixedPerInstallment); setCity(cur?.cityId ?? '');
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const tooruBp = toBp(f!.tooru);
    if (tooruBp === null || tooruBp < 0 || tooruBp > 10000) { a.setError('Informe a % da Tooru entre 0 e 100.'); return; }
    const fees: FeeTable = { pixFixedCents: toCents(f!.pix) ?? 0, cardFixedCents: toCents(f!.cardFixed) ?? 0, cardFixedPerInstallment: perInst, card1Bp: toBp(f!.c1) ?? 0, card2to6Bp: toBp(f!.c26) ?? 0, card7to12Bp: toBp(f!.c712) ?? 0, card13to21Bp: toBp(f!.c1321) ?? 0, invoiceFeeCents: toCents(f!.nf) ?? 0 };
    const deductions = ded.filter(d => d.label.trim()).map(d => ({ label: d.label.trim(), bp: toBp(d.pct) ?? 0 }));
    const b = { cityId: city || null, effectiveFrom: f!.effectiveFrom, tooruBp, deductions, fixedCostsPayer: payer, fees, tooruLabel: f!.tooruLabel, ownerLabel: f!.ownerLabel, tooruSigner: f!.tooruSigner || null, ownerSigner: f!.ownerSigner || null, reason: f!.reason };
    if (await a.run(() => post('/api/admin/repasse/acordo', b))) { setF(null); terms.reload(); }
  };
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f!, [k]: e.target.value });
  return (
    <div className="stack">
      <div className="row wrap"><h2 className="h3">Versões do acordo</h2>{!f && <button className="btn quiet" onClick={start}>{terms.data?.terms.length ? 'Nova versão (mudar %)' : 'Cadastrar acordo'}</button>}</div>
      <p className="muted">Cada mudança vira uma nova versão com data de início e motivo. Versões antigas nunca são apagadas nem editadas, e o relatório usa em cada venda a versão que valia no dia. Não dá para criar versão que comece dentro de um período já fechado.</p>
      {f && (
        <form className="card stack" onSubmit={save}>
          <div className="form-grid">
            <Field label="Vale a partir de"><input type="date" required value={f.effectiveFrom} onChange={set('effectiveFrom')} /></Field>
            <Field label="Cidade" help="Em branco: vale para todas"><select value={city} onChange={e => setCity(e.target.value)}><option value="">Todas as cidades</option>{scope.cities.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <Field label="Nome da parte 1"><input required value={f.tooruLabel} onChange={set('tooruLabel')} /></Field>
            <Field label="% da parte 1 sobre o valor a dividir" help="O restante fica com a parte 2"><input required inputMode="decimal" value={f.tooru} onChange={set('tooru')} placeholder="ex.: 20" /></Field>
            <Field label="Nome da parte 2"><input required value={f.ownerLabel} onChange={set('ownerLabel')} /></Field>
            <Field label="% da parte 2"><input disabled value={toBp(f.tooru) !== null ? bpStr(10000 - (toBp(f.tooru) ?? 0)) : ''} /></Field>
            <Field label="Quem assina pela parte 1" help="Nome que aparece na linha de assinatura"><input value={f.tooruSigner} onChange={set('tooruSigner')} /></Field>
            <Field label="Quem assina pela parte 2"><input value={f.ownerSigner} onChange={set('ownerSigner')} /></Field>
          </div>
          <Field label="Custos fixos (hospedagem, domínio, outros)">
            <select value={payer} onChange={e => setPayer(e.target.value as Terms['fixedCostsPayer'])}>{Object.entries(PAYER).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </Field>
          <fieldset className="stack-sm"><legend className="h3">Retenções antes da divisão (opcional)</legend>
            <p className="muted small">Ex.: reserva para imposto ou fundo de divulgação. Sai do líquido antes de dividir. Deixe vazio se não houver.</p>
            {ded.map((d, i) => <div className="row" key={i}><input placeholder="Nome" value={d.label} onChange={e => setDed(ded.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} /><input placeholder="%" inputMode="decimal" value={d.pct} onChange={e => setDed(ded.map((x, j) => (j === i ? { ...x, pct: e.target.value } : x)))} /><button type="button" className="link" onClick={() => setDed(ded.filter((_, j) => j !== i))}>Remover</button></div>)}
            {ded.length < 5 && <button type="button" className="link" onClick={() => setDed([...ded, { label: '', pct: '' }])}>+ Adicionar retenção</button>}
          </fieldset>
          <fieldset className="stack-sm"><legend className="h3">Tabela de taxas do Asaas (para estimar quando o líquido real ainda não veio)</legend>
            <p className="muted small">O relatório usa o líquido real informado pelo Asaas em cada cobrança. Esta tabela só cobre as que ainda não foram atualizadas. Preenchida com os preços públicos do Asaas de 11/12/2026: confira na sua conta.</p>
            <div className="form-grid">
              <Field label="Pix por cobrança (R$)"><input inputMode="decimal" value={f.pix} onChange={set('pix')} /></Field>
              <Field label="Cartão: fixa por venda (R$)"><input inputMode="decimal" value={f.cardFixed} onChange={set('cardFixed')} /></Field>
              <Field label="Cartão à vista (%)"><input inputMode="decimal" value={f.c1} onChange={set('c1')} /></Field>
              <Field label="Cartão 2 a 6x (%)"><input inputMode="decimal" value={f.c26} onChange={set('c26')} /></Field>
              <Field label="Cartão 7 a 12x (%)"><input inputMode="decimal" value={f.c712} onChange={set('c712')} /></Field>
              <Field label="Cartão 13 a 21x (%)"><input inputMode="decimal" value={f.c1321} onChange={set('c1321')} /></Field>
              <Field label="Nota fiscal por venda (R$)" help="0 se não emitir"><input inputMode="decimal" value={f.nf} onChange={set('nf')} /></Field>
              <label className="check"><input type="checkbox" checked={perInst} onChange={e => setPerInst(e.target.checked)} /> Taxa fixa do cartão em cada parcela</label>
            </div>
          </fieldset>
          <Field label="Motivo desta versão (fica no histórico e no relatório)"><input required minLength={3} value={f.reason} onChange={set('reason')} placeholder="ex.: acordo inicial assinado em ..." /></Field>
          <div className="row"><button className="btn primary" disabled={a.busy}>Salvar nova versão</button><button type="button" className="link" onClick={() => setF(null)}>Cancelar</button></div>
          <ErrorBox error={errText(a.error)} />
        </form>
      )}
      <TermsTable terms={terms.data?.terms} />
    </div>
  );
}
function TermsTable({ terms }: { terms?: TermsRow[] }) {
  if (!terms) return <Loading />;
  if (!terms.length) return <p className="muted">Nenhum acordo cadastrado ainda. Os percentuais são definidos por vocês: o relatório só divide depois que a primeira versão for cadastrada.</p>;
  return (
    <table>
      <thead><tr><th>Versão</th><th>Vale desde</th><th>Partes</th><th>Retenções</th><th>Custos fixos</th><th>Motivo</th><th>Registrado</th></tr></thead>
      <tbody>{terms.map(t => <tr key={t.id}><td>v{t.version}{t.cityId ? ' (cidade)' : ''}</td><td>{ymd(t.effectiveFrom)}</td><td>{t.tooruLabel} {pctTxt(t.tooruBp)} · {t.ownerLabel} {pctTxt(10000 - t.tooruBp)}</td><td>{t.deductions.length ? t.deductions.map(d => `${d.label} ${pctTxt(d.bp)}`).join(', ') : '—'}</td><td>{PAYER[t.fixedCostsPayer]}</td><td>{t.reason}</td><td>{dateTime(t.createdAt)}{t.createdBy ? ` · ${t.createdBy}` : ''}</td></tr>)}</tbody>
    </table>
  );
}

// ---------------- Custos fixos ----------------
type Cost = { id: string; month: string; city: string | null; label: string; amount_cents: number; note: string | null; created_at: number; created_email: string | null; voided_at: number | null; void_reason: string | null };
function Custos() {
  const now = new Date();
  const cur = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const [from, setFrom] = useState(() => `${now.getUTCFullYear() - 1}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`);
  const list = useLoad(() => get<{ costs: Cost[] }>(`/api/admin/repasse/custos?from=${from}&to=${cur}`), [from]);
  const scope = useEscopo();
  const [f, setF] = useState({ month: cur, label: '', value: '', note: '', city: '' });
  const a = useAction();
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountCents = toCents(f.value);
    if (!amountCents || amountCents <= 0) { a.setError('Informe o valor.'); return; }
    if (await a.run(() => post('/api/admin/repasse/custos', { month: f.month, label: f.label, amountCents, note: f.note || null, cityId: f.city || null }))) { setF({ ...f, label: '', value: '', note: '' }); list.reload(); }
  };
  const voidIt = async (c: Cost) => {
    const reason = window.prompt(`Anular "${c.label}" de ${c.month}? Escreva o motivo (fica no histórico):`);
    if (reason && reason.trim().length >= 5 && await a.run(() => post(`/api/admin/repasse/custos/${c.id}/anular`, { reason }))) list.reload();
  };
  const copy = async () => {
    const [y, m] = f.month.split('-').map(Number);
    const prev = m === 1 ? `${y! - 1}-12` : `${y}-${String(m! - 1).padStart(2, '0')}`;
    const r = await a.run(() => post<{ copied: number }>('/api/admin/repasse/custos/copiar', { from: prev, to: f.month }));
    if (r) { a.setError(r.copied ? null : 'Nada novo para copiar.'); list.reload(); }
  };
  return (
    <div className="stack">
      <p className="muted">Custos do mês que entram no relatório (proporcionais aos dias quando o período não é o mês inteiro). Lançamento errado não se apaga: é anulado com motivo, e os dois ficam visíveis.</p>
      <form className="card form-grid" onSubmit={add}>
        <Field label="Mês"><input type="month" required value={f.month} onChange={e => setF({ ...f, month: e.target.value })} /></Field>
        <Field label="Custo"><input required list="custos-sug" value={f.label} onChange={e => setF({ ...f, label: e.target.value })} placeholder="ex.: Cloudflare" /><datalist id="custos-sug"><option value="Cloudflare (Workers)" /><option value="Domínio (rateio mensal)" /><option value="Contador" /></datalist></Field>
        <Field label="Valor no mês (R$)"><input required inputMode="decimal" value={f.value} onChange={e => setF({ ...f, value: e.target.value })} /></Field>
        <Field label="Cidade" help="Em branco: custo geral"><select value={f.city} onChange={e => setF({ ...f, city: e.target.value })}><option value="">Geral</option>{scope.cities.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Observação"><input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} placeholder="ex.: US$ 5 × câmbio da fatura" /></Field>
        <div className="row"><button className="btn primary" disabled={a.busy}>Lançar</button><button type="button" className="link" onClick={copy} disabled={a.busy}>Copiar custos do mês anterior</button></div>
      </form>
      <ErrorBox error={errText(a.error)} />
      <div className="row"><Field label="Mostrar desde"><input type="month" value={from} onChange={e => setFrom(e.target.value)} /></Field></div>
      {list.loading && !list.data ? <Loading /> : (
        <table>
          <thead><tr><th>Mês</th><th>Custo</th><th>Cidade</th><th className="num">Valor</th><th>Lançado</th><th /></tr></thead>
          <tbody>{list.data?.costs.map(c => <tr key={c.id} className={c.voided_at ? 'anulado' : ''}><td>{c.month.split('-').reverse().join('/')}</td><td>{c.label}{c.note ? <small className="muted"> · {c.note}</small> : null}{c.voided_at ? <small className="bad"> · anulado: {c.void_reason}</small> : null}</td><td>{c.city ?? 'Geral'}</td><td className="num">{brl(c.amount_cents)}</td><td>{dateTime(c.created_at)}{c.created_email ? ` · ${c.created_email}` : ''}</td><td>{!c.voided_at && <button className="link" onClick={() => voidIt(c)}>Anular</button>}</td></tr>)}</tbody>
        </table>
      )}
    </div>
  );
}

// ---------------- Extrato ----------------
type StLine = { id: string; date: string; type: string | null; value_cents: number; balance_cents: number | null; description: string | null; payment_id: string | null; source: string };
type Batch = { id: string; source: string; period_start: string; period_end: string; file_name: string | null; file_sha256: string | null; rows_total: number; rows_new: number; created_at: number; created_email: string | null };
function Extrato({ per }: { per: { start: string; end: string } }) {
  const st = useLoad(() => get<{ lines: StLine[]; batches: Batch[] }>(`/api/admin/repasse/extrato?start=${per.start}&end=${per.end}`), [per.start, per.end]);
  const a = useAction();
  const [msg, setMsg] = useState('');
  const sync = async () => {
    await a.run(async () => {
      let offset = 0, total = 0, fresh = 0;
      for (let i = 0; i < 100; i++) {
        const r = await post<{ done: boolean; offset: number; rows: number; new: number }>('/api/admin/repasse/extrato/sincronizar', { start: per.start, end: per.end, offset });
        total += r.rows; fresh += r.new; offset = r.offset; setMsg(`${total} linhas lidas…`);
        if (r.done) break;
      }
      setMsg(`${total} linha(s) lidas do Asaas, ${fresh} nova(s).`);
    });
    st.reload();
  };
  return (
    <div className="stack">
      <div className="card stack-sm">
        <h2 className="h3">Ler o extrato pela API do Asaas</h2>
        <p className="muted small">Consulta só de leitura (GET /financialTransactions). Cada linha guarda o código da cobrança, então a conferência é automática. Linhas importadas nunca mudam.</p>
        <div className="row"><button className="btn primary" onClick={sync} disabled={a.busy}>Ler extrato de {ymd(per.start)} a {ymd(per.end)}</button><small className="muted">{msg}</small></div>
      </div>
      <UploadExtrato onDone={st.reload} />
      <ErrorBox error={errText(a.error)} />
      {st.data && <>
        {st.data.batches.length > 0 && <>
          <h2 className="h3">Importações deste período</h2>
          <table className="small"><thead><tr><th>Quando</th><th>Fonte</th><th>Período</th><th className="num">Linhas</th><th className="num">Novas</th><th>Arquivo (SHA-256)</th></tr></thead>
            <tbody>{st.data.batches.map(b => <tr key={b.id}><td>{dateTime(b.created_at)}{b.created_email ? ` · ${b.created_email}` : ''}</td><td>{b.source === 'API' ? 'API' : 'Arquivo'}</td><td>{ymd(b.period_start)} a {ymd(b.period_end)}</td><td className="num">{b.rows_total}</td><td className="num">{b.rows_new}</td><td>{b.file_name ? <>{b.file_name}<br /><code className="mono">{b.file_sha256?.slice(0, 16)}…</code></> : '—'}</td></tr>)}</tbody></table>
        </>}
        <h2 className="h3">Linhas do extrato ({st.data.lines.length})</h2>
        {st.data.lines.length ? <table className="small"><thead><tr><th>Data</th><th>Tipo</th><th>Descrição</th><th>Cobrança</th><th className="num">Valor</th><th className="num">Saldo</th><th>Fonte</th></tr></thead>
          <tbody>{st.data.lines.map(l => <tr key={l.id}><td>{ymd(l.date)}</td><td>{l.type ?? '—'}</td><td>{l.description}</td><td className="mono">{l.payment_id ?? ''}</td><td className={`num${l.value_cents < 0 ? ' bad' : ''}`}>{brl(l.value_cents)}</td><td className="num">{l.balance_cents === null ? '' : brl(l.balance_cents)}</td><td>{l.source === 'API' ? 'API' : 'Arquivo'}</td></tr>)}</tbody></table>
          : <p className="muted">Nenhuma linha importada neste período.</p>}
      </>}
    </div>
  );
}

// Leitura do arquivo exportado do Asaas (CSV ou planilha). As colunas são escolhidas na tela, porque o layout de exportação pode mudar.
function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const sep = (first.match(/;/g)?.length ?? 0) >= (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = []; let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') q = true; else if (ch === sep) { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim()));
}
export function parseDateBR(v: unknown): string | null {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v ?? '').trim();
  let m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s); if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}
export function parseMoneyBR(v: unknown): number | null {
  if (typeof v === 'number') return Math.round(v * 100);
  let s = String(v ?? '').replace(/R\$|\s/g, '');
  if (!s) return null;
  const neg = /^-|^\(.*\)$|-$/.test(s); s = s.replace(/[()-]/g, '');
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) * (neg ? -1 : 1) : null;
}
const COLS = [['date', 'Data'], ['value', 'Valor'], ['description', 'Descrição'], ['balance', 'Saldo'], ['type', 'Tipo'], ['paymentId', 'Código da cobrança']] as const;
type ColKey = (typeof COLS)[number][0];
const GUESS: Record<ColKey, RegExp> = { date: /^data/i, value: /^valor/i, description: /descri|lan[cç]amento|hist[oó]rico/i, balance: /saldo/i, type: /^tipo/i, paymentId: /cobran[cç]a|identificador|^id/i };
function UploadExtrato({ onDone }: { onDone: () => void }) {
  const [file, setFile] = useState<{ name: string; sha: string; rows: unknown[][] } | null>(null);
  const [headerRow, setHeaderRow] = useState(0);
  const [map, setMap] = useState<Record<ColKey, number>>({ date: -1, value: -1, description: -1, balance: -1, type: -1, paymentId: -1 });
  const a = useAction();
  const [done, setDone] = useState('');
  const load = async (f: File) => {
    await a.run(async () => {
      const buf = await f.arrayBuffer();
      const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map(b => b.toString(16).padStart(2, '0')).join('');
      const rows: unknown[][] = /\.csv$|\.txt$/i.test(f.name) ? parseCsv(new TextDecoder('utf-8').decode(buf)) : (await readSheet(f)) as unknown[][];
      const h = Math.max(0, rows.findIndex(r => r.some(c => /^data/i.test(String(c ?? '').trim())) && r.some(c => /^valor/i.test(String(c ?? '').trim()))));
      setFile({ name: f.name, sha, rows }); setHeaderRow(h); setDone('');
      const head = (rows[h] ?? []).map(c => String(c ?? '').trim());
      const m = { ...map };
      for (const [k] of COLS) m[k] = head.findIndex(c => GUESS[k].test(c));
      setMap(m);
    });
  };
  const parsed = useMemo(() => {
    if (!file || map.date < 0 || map.value < 0) return [];
    return file.rows.slice(headerRow + 1).map(r => {
      const date = parseDateBR(r[map.date]); const valueCents = parseMoneyBR(r[map.value]);
      if (!date || valueCents === null) return null;
      const pid = map.paymentId >= 0 ? String(r[map.paymentId] ?? '').trim() : '';
      return { date, valueCents, description: map.description >= 0 ? String(r[map.description] ?? '').slice(0, 300) : null, balanceCents: map.balance >= 0 ? parseMoneyBR(r[map.balance]) : null, type: map.type >= 0 ? String(r[map.type] ?? '').slice(0, 80) || null : null, paymentId: /^pay_[A-Za-z0-9_-]+$/.test(pid) ? pid : null };
    }).filter(Boolean) as Array<Record<string, unknown>>;
  }, [file, headerRow, map]);
  const send = async () => {
    const r = await a.run(() => post<{ rows: number; new: number }>('/api/admin/repasse/extrato/enviar', { fileName: file!.name, fileSha256: file!.sha, rows: parsed }));
    if (r) { setDone(`${r.rows} linha(s) recebidas, ${r.new} nova(s). O código SHA-256 do arquivo ficou registrado.`); setFile(null); onDone(); }
  };
  const head = file ? (file.rows[headerRow] ?? []).map(c => String(c ?? '')) : [];
  return (
    <div className="card stack-sm">
      <h2 className="h3">Ou enviar o extrato exportado do Asaas</h2>
      <p className="muted small">No Asaas: Extrato → exportar em planilha (XLSX) ou CSV. O arquivo é lido aqui no navegador; o sistema guarda as linhas e o código SHA-256 do arquivo, para provar depois qual arquivo foi usado. PDF não é lido: use a planilha.</p>
      <input type="file" accept=".csv,.txt,.xlsx" onChange={e => { const f = e.target.files?.[0]; if (f) void load(f); }} />
      {file && <>
        <p className="small">Arquivo <strong>{file.name}</strong> · {file.rows.length} linhas · SHA-256 <code className="mono">{file.sha.slice(0, 16)}…</code></p>
        <div className="form-grid">
          <Field label="Linha do cabeçalho"><input type="number" min={1} value={headerRow + 1} onChange={e => setHeaderRow(Math.max(0, Number(e.target.value) - 1))} /></Field>
          {COLS.map(([k, l]) => <Field key={k} label={`Coluna: ${l}`}><select value={map[k]} onChange={e => setMap({ ...map, [k]: Number(e.target.value) })}><option value={-1}>{k === 'date' || k === 'value' ? 'Escolha' : 'Não tem'}</option>{head.map((h, i) => <option key={i} value={i}>{h || `Coluna ${i + 1}`}</option>)}</select></Field>)}
        </div>
        <p className="small">{parsed.length} linha(s) válidas{parsed.length ? `, de ${ymd(String(parsed[0]!.date))} a ${ymd(String(parsed.at(-1)!.date))}` : ''}.</p>
        <button className="btn primary" onClick={send} disabled={!parsed.length || a.busy}>Importar {parsed.length} linha(s)</button>
      </>}
      {done && <div className="alert ok">{done}</div>}
      <ErrorBox error={errText(a.error)} />
    </div>
  );
}

// ---------------- Fechamentos (painel e sócio) ----------------
export function Fechamentos({ base, admin }: { base: Base; admin?: boolean }) {
  const list = useLoad(() => get<{ closings: Closing[] }>(`${base}/fechamentos`));
  const integ = useLoad(() => get<{ ok: boolean; checked: number; problems: Array<{ seq: number; problem: string }> }>(`${base}/integridade`));
  const [open, setOpen] = useState<string | null>(null);
  if (open) return <FechamentoView base={base} id={open} admin={admin} onBack={() => { setOpen(null); list.reload(); }} />;
  return (
    <div className="stack">
      {integ.data && <div className={`alert ${integ.data.ok ? 'ok' : 'bad'}`}>{integ.data.ok ? `Cadeia de fechamentos íntegra: ${integ.data.checked} fechamento(s) conferido(s) agora, nenhum alterado.` : `Atenção: a conferência encontrou alteração nos fechamentos ${integ.data.problems.map(p => `nº ${p.seq}`).join(', ')}.`}</div>}
      {list.loading && !list.data ? <Loading /> : list.data?.closings.length ? (
        <table>
          <thead><tr><th>Nº</th><th>Período</th><th>Escopo</th><th className="num">Tooru</th><th className="num">De Rolê</th><th>Ciência</th><th>Código</th><th /></tr></thead>
          <tbody>{list.data.closings.map(c => <tr key={c.id} className={c.superseded_at ? 'anulado' : ''}><td>{c.seq}</td><td>{ymd(c.period_start)} a {ymd(c.period_end)}</td><td>{c.scope_label}</td><td className="num">{c.totals ? brl(c.totals.tooruCents) : ''}</td><td className="num">{c.totals ? brl(c.totals.ownerCents) : ''}</td>
            <td>{c.superseded_at ? <Badge tone="bad">substituído</Badge> : c.owner_ack_at ? <Badge tone="ok">ciente {date(c.owner_ack_at)}</Badge> : <Badge>pendente</Badge>}</td><td><code className="mono">{c.report_sha256.slice(0, 10)}</code></td><td><button className="link" onClick={() => setOpen(c.id)}>Abrir</button></td></tr>)}</tbody>
        </table>
      ) : <p className="muted">Nenhum período fechado ainda.</p>}
    </div>
  );
}
function FechamentoView({ base, id, admin, onBack }: { base: Base; id: string; admin?: boolean; onBack: () => void }) {
  const r = useLoad(() => get<{ closing: Closing & { report: Rep; reportJson: string } }>(`${base}/fechamentos/${id}`), [id]);
  const a = useAction();
  const [check, setCheck] = useState<string>('');
  const [note, setNote] = useState('');
  useEffect(() => { setCheck(''); }, [id]);
  if (r.loading && !r.data) return <Loading />;
  if (r.error) return <ErrorBox error={r.error} onRetry={r.reload} />;
  const c = r.data!.closing;
  // Conferência feita no próprio navegador, sem confiar no servidor: recalcula o SHA-256 da foto e o encadeamento.
  const verify = async () => {
    const sha = await sha256Hex(canonicalJson(JSON.parse(c.reportJson)));
    const raw = await sha256Hex(c.reportJson);
    const chain = await chainHash(c.prev_chain_sha256 ?? '', c.report_sha256);
    setCheck(sha === c.report_sha256 && raw === c.report_sha256 && chain === c.chain_sha256 ? 'ok' : 'bad');
  };
  const ack = async () => { if (await a.run(() => post(`${base}/fechamentos/${id}/ciencia`, { note: note.trim() || null }))) r.reload(); };
  const supersede = async () => {
    const reason = window.prompt('Substituir este fechamento? Ele continua no histórico, marcado como substituído, e o período pode ser fechado de novo. Escreva o motivo:');
    if (reason && reason.trim().length >= 10 && await a.run(() => post(`${base}/fechamentos/${id}/substituir`, { reason }))) r.reload();
  };
  return (
    <div className="stack">
      <div className="row wrap no-print">
        <button className="link" onClick={onBack}>← Voltar</button>
        <button className="btn quiet" onClick={() => imprimir(c.report, c.seq)}>Imprimir ou salvar PDF</button>
        <button className="btn quiet" onClick={verify}>Conferir código neste aparelho</button>
        {admin && !c.superseded_at && <button className="link" onClick={supersede}>Substituir fechamento</button>}
      </div>
      {check && <div className={`alert no-print ${check === 'ok' ? 'ok' : 'bad'}`}>{check === 'ok' ? 'Conferido no seu aparelho: o conteúdo bate com o código SHA-256 e com a cadeia. Nada foi alterado desde o fechamento.' : 'O conteúdo NÃO bate com o código. Avise a outra parte.'}</div>}
      {!admin && !c.owner_ack_at && !c.superseded_at && (
        <div className="card stack-sm no-print">
          <h2 className="h3">Dar ciência</h2>
          <p className="muted small">Registra que você leu este fechamento, com data, hora e o seu e-mail. Não substitui a assinatura do documento.</p>
          <Field label="Observação (opcional)"><input value={note} onChange={e => setNote(e.target.value)} /></Field>
          <button className="btn primary" onClick={ack} disabled={a.busy}>Li e estou ciente</button>
        </div>
      )}
      <ErrorBox error={errText(a.error)} />
      <RelatorioDoc rep={c.report} closing={c} />
    </div>
  );
}

// ---------------- Sócio e histórico ----------------
type Viewer = { id: string; email: string; name: string | null; granted_at: number; revoked_at: number | null; last_seen: number | null };
function Socios() {
  const list = useLoad(() => get<{ viewers: Viewer[] }>('/api/admin/repasse/socios'));
  const [email, setEmail] = useState('');
  const a = useAction();
  const add = async (e: React.FormEvent) => { e.preventDefault(); if (await a.run(() => post('/api/admin/repasse/socios', { email }))) { setEmail(''); list.reload(); } };
  return (
    <div className="stack">
      <h2 className="h3">Acesso só leitura do sócio</h2>
      <p className="muted">O titular do De Rolê entra com o próprio e-mail (Google ou código) e vê, sem poder alterar: a prévia do período, os fechamentos, o acordo com todas as versões e o histórico. Pode dar ciência em cada fechamento e conferir o código no próprio celular. Cada abertura de fechamento fica registrada.</p>
      <form className="row" onSubmit={add}><input type="email" required placeholder="e-mail do sócio" value={email} onChange={e => setEmail(e.target.value)} /><button className="btn primary" disabled={a.busy}>Liberar acesso</button></form>
      <ErrorBox error={a.error} />
      <table><thead><tr><th>E-mail</th><th>Desde</th><th>Último acesso</th><th /></tr></thead>
        <tbody>{list.data?.viewers.map(v => <tr key={v.id} className={v.revoked_at ? 'anulado' : ''}><td>{v.email}</td><td>{date(v.granted_at)}</td><td>{v.last_seen ? dateTime(v.last_seen) : '—'}</td><td>{!v.revoked_at && <button className="link" onClick={async () => { if (window.confirm(`Remover o acesso de ${v.email}?`) && await a.run(() => del(`/api/admin/repasse/socios/${v.id}`))) list.reload(); }}>Remover</button>}</td></tr>)}</tbody></table>
    </div>
  );
}
type Ev = { id: string; at: number; action: string; entity_id: string | null; data_json: string | null; actor: string | null };
function Historico({ base }: { base: Base }) {
  const h = useLoad(() => get<{ events: Ev[] }>(`${base}/historico`));
  const resumo = (e: Ev) => {
    if (!e.data_json) return '';
    const d = JSON.parse(e.data_json) as Record<string, unknown>;
    if (e.action === 'SETTLEMENT_TERMS_CREATED') return `v${String(d.version)}: ${pctTxt(Number(d.tooruBp))} desde ${ymd(String(d.effectiveFrom))} · ${String(d.reason)}`;
    if (e.action === 'SETTLEMENT_COST_ADDED') return `${String(d.label)} ${String(d.month)}: ${brl(Number(d.amountCents))}`;
    if (e.action === 'SETTLEMENT_CLOSED') return `${ymd(String(d.start))} a ${ymd(String(d.end))} · código ${String(d.reportSha).slice(0, 10)}`;
    if ('reason' in d) return String(d.reason);
    if ('note' in d && d.note) return String(d.note);
    if ('rows' in d) return `${String(d.rows)} linha(s), ${String(d.new)} nova(s)`;
    if ('email' in d) return String(d.email);
    return '';
  };
  return (
    <div className="stack">
      <h2 className="h3">Histórico de alterações</h2>
      <p className="muted">Registro que não pode ser apagado nem editado: cada mudança de %, custo, extrato, fechamento e acesso, com quem fez e quando.</p>
      {h.loading && !h.data ? <Loading /> : <table className="small"><thead><tr><th>Quando</th><th>O quê</th><th>Detalhe</th><th>Quem</th></tr></thead>
        <tbody>{h.data?.events.map(e => <tr key={e.id}><td>{dateTime(e.at)}</td><td>{ACTIONS[e.action] ?? e.action}</td><td>{resumo(e)}</td><td>{e.actor ?? 'sistema'}</td></tr>)}</tbody></table>}
    </div>
  );
}

// ---------------- Área do sócio (#/repasse) ----------------
type SocioTab = 'fechamentos' | 'previa' | 'acordo' | 'historico';
export function SocioRepasse() {
  const [tab, setTab] = useState<SocioTab>('fechamentos');
  const [per, setPer] = useState(lastMonth);
  const prev = useLoad(() => (tab === 'previa' ? get<{ report: Rep }>(`/api/repasse/relatorio?start=${per.start}&end=${per.end}`) : Promise.resolve(null)), [tab, per.start, per.end]);
  const terms = useLoad(() => (tab === 'acordo' ? get<{ terms: TermsRow[] }>('/api/repasse/acordo') : Promise.resolve(null)), [tab]);
  return (
    <section className="stack repasse">
      <h1 className="h2 no-print">Repasse do Clube do Rolê</h1>
      <p className="muted no-print">Acesso só leitura. Os números vêm direto das cobranças do Asaas e do extrato; nada aqui pode ser alterado por você nem apagado por ninguém.</p>
      <div className="no-print"><Tabs<SocioTab> value={tab} onChange={setTab} items={[['fechamentos', 'Fechamentos'], ['previa', 'Período em aberto'], ['acordo', 'Acordo'], ['historico', 'Histórico']]} /></div>
      {tab === 'fechamentos' && <Fechamentos base="/api/repasse" />}
      {tab === 'previa' && <><Periodo value={per} onChange={setPer} /><div className="row no-print"><button className="btn quiet" disabled={!prev.data} onClick={() => prev.data && imprimir(prev.data.report)}>Imprimir ou salvar PDF</button></div>{prev.loading ? <Loading /> : prev.error ? <ErrorBox error={prev.error} /> : prev.data && <RelatorioDoc rep={prev.data.report as Rep} />}</>}
      {tab === 'acordo' && <TermsTable terms={terms.data?.terms} />}
      {tab === 'historico' && <Historico base="/api/repasse" />}
    </section>
  );
}

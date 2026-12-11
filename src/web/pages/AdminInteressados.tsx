import { useState } from 'react';
import { del, get, post } from '../api';
import { Badge, date, ErrorBox, Loading, useAction, useLoad } from '../ui';

/** Painel: estabelecimentos que pediram para ser parceiros pelo rodapé da página de vendas. */
type Lead = { id: string; city: string; business: string; contact_name: string; phone: string; email: string | null; instagram: string | null; segment: string | null; message: string | null; status: 'NEW' | 'CONTACTED' | 'ARCHIVED'; created_at: number };
const STATUS: Record<Lead['status'], [string, 'deal' | 'ok' | 'neutral']> = { NEW: ['Novo', 'deal'], CONTACTED: ['Contatado', 'ok'], ARCHIVED: ['Arquivado', 'neutral'] };
const fone = (d: string) => (d.length >= 10 ? `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}` : d);
const wa = (d: string) => `https://wa.me/${d.length <= 11 ? `55${d}` : d}`;

export function AdminInteressados() {
  const [all, setAll] = useState(false);
  const l = useLoad(() => get<{ leads: Lead[] }>(`/api/admin/partner-leads${all ? '?all=1' : ''}`), [all]);
  const a = useAction();
  const status = async (x: Lead, s: Lead['status']) => { if (await a.run(() => post(`/api/admin/partner-leads/${x.id}/status`, { status: s }))) l.reload(); };
  const remove = async (x: Lead) => {
    if (!window.confirm(`Apagar de vez o contato de ${x.business}?`)) return;
    if (await a.run(() => del(`/api/admin/partner-leads/${x.id}`))) l.reload();
  };
  const exportCsv = async () => {
    await a.run(async () => {
      const r = await fetch('/api/admin/partner-leads/export', { credentials: 'same-origin' });
      if (!r.ok) throw new Error('Não foi possível exportar.');
      const url = URL.createObjectURL(await r.blob());
      const link = document.createElement('a');
      link.href = url; link.download = 'interessados-parceria.csv'; document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  };
  const leads = l.data?.leads ?? [];
  return (
    <section className="stack">
      <h1 className="h2">Interessados em ser parceiro</h1>
      <p className="muted">Contatos enviados pelo botão "Quero ser parceiro" no rodapé da página de vendas. Use só para falar sobre a parceria; apague quando não houver interesse.</p>
      <ErrorBox error={l.error ?? a.error} />
      <div className="row" style={{ gap: 12, alignItems: 'center' }}>
        <label className="check"><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} /> Mostrar arquivados</label>
        <button className="link" onClick={exportCsv} disabled={a.busy}>Exportar CSV</button>
      </div>
      {l.loading && !l.data && <Loading />}
      {l.data && !leads.length && <p className="muted">Nenhum contato por enquanto.</p>}
      {leads.length > 0 && (
        <table><thead><tr><th>Estabelecimento</th><th>Contato</th><th>Mensagem</th><th>Situação</th><th /></tr></thead>
          <tbody>{leads.map(x => (
            <tr key={x.id}>
              <td><b>{x.business}</b><br /><span className="muted">{[x.segment, x.city, date(x.created_at)].filter(Boolean).join(' · ')}</span></td>
              <td>{x.contact_name}<br /><a href={wa(x.phone)} target="_blank" rel="noreferrer" style={{ whiteSpace: 'nowrap' }}>{fone(x.phone)}</a>
                {x.email && <><br /><a href={`mailto:${x.email}`}>{x.email}</a></>}
                {x.instagram && <><br /><a href={`https://www.instagram.com/${x.instagram}/`} target="_blank" rel="noreferrer">@{x.instagram}</a></>}</td>
              <td style={{ maxWidth: 280 }}>{x.message ?? <span className="muted">—</span>}</td>
              <td><Badge tone={STATUS[x.status][1]}>{STATUS[x.status][0]}</Badge></td>
              <td>
                {x.status !== 'CONTACTED' && <button className="link" disabled={a.busy} onClick={() => status(x, 'CONTACTED')}>Marcar contatado</button>}
                {x.status !== 'ARCHIVED' && <> <button className="link" disabled={a.busy} onClick={() => status(x, 'ARCHIVED')}>Arquivar</button></>}
                {' '}<button className="link" disabled={a.busy} onClick={() => remove(x)}>Apagar</button>
              </td>
            </tr>
          ))}</tbody></table>
      )}
    </section>
  );
}

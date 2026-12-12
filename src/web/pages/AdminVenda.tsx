import { useEffect, useState } from 'react';
import { get, post } from '../api';
import { Badge, date, ErrorBox, Field, Loading, useAction, useLoad } from '../ui';
import { useEscopo } from '../escopo';

/** Painel: página de vendas (DEC-050, 052, 054). Instagram do clube, economia estimada e lista "Avise-me". */
type Sale = {
  settings: { instagram: string; showTotal: boolean; priceHook: string };
  waitlist: Array<{ city_id: string; city: string; n: number; first_at: number | null }>;
};

export function AdminVenda() {
  const l = useLoad(() => get<Sale>('/api/admin/sale'));
  const scope = useEscopo();
  const [cfg, setCfg] = useState<Sale['settings'] | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const a = useAction();
  useEffect(() => { if (l.data && !cfg) setCfg(l.data.settings); }, [l.data]);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await a.run(() => post<{ settings: Sale['settings'] }>('/api/admin/settings/sale', cfg));
    if (r) { setCfg(r.settings); setDone('Salvo.'); l.reload(); }
  };
  const exportCsv = async (cityId: string) => {
    await a.run(async () => {
      const r = await fetch(`/api/admin/waitlist/export?city=${encodeURIComponent(cityId)}`, { credentials: 'same-origin' });
      if (!r.ok) throw new Error('Não foi possível exportar.');
      const url = URL.createObjectURL(await r.blob());
      const link = document.createElement('a');
      link.href = url; link.download = 'avise-me.csv'; document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  };
  const notify = async (w: Sale['waitlist'][number]) => {
    if (!window.confirm(`Enviar o aviso de vendas abertas para ${w.n} ${w.n === 1 ? 'pessoa' : 'pessoas'} de ${w.city}? Depois do envio os e-mails são apagados da lista.`)) return;
    const r = await a.run(() => post<{ queued: number }>('/api/admin/waitlist/notify', { cityId: w.city_id }));
    if (r) { setDone(`Aviso enfileirado para ${r.queued} ${r.queued === 1 ? 'pessoa' : 'pessoas'}. A entrega acontece nos próximos minutos.`); l.reload(); }
  };
  return (
    <section className="stack">
      <h1 className="h2">Página de vendas</h1>
      <ErrorBox error={l.error ?? a.error} />
      {l.loading && !l.data && <Loading />}
      {cfg && (
        <form className="card stack narrow" onSubmit={save}>
          <h2 className="h3">Parâmetros</h2>
          <Field label="Instagram do clube" help="Perfil oficial, sem @. Aparece na página de vendas, nas dúvidas e no rodapé. Vazio = não mostra.">
            <input value={cfg.instagram} maxLength={60} placeholder="ex.: clubedorole" onChange={e => setCfg({ ...cfg, instagram: e.target.value })} />
          </Field>
          <Field label="Frase ao lado das parcelas" help={'Aparece depois de "ou 12x de R$ …" no card de preço, por exemplo "menos que um café por mês". Confira se continua verdadeira quando mudar o preço. Vazio = não mostra.'}>
            <input value={cfg.priceHook} maxLength={60} placeholder="ex.: menos que um café por mês" onChange={e => setCfg({ ...cfg, priceHook: e.target.value })} />
          </Field>
          <label className="check"><input type="checkbox" checked={cfg.showTotal} onChange={e => setCfg({ ...cfg, showTotal: e.target.checked })} /> Mostrar a economia estimada (soma da "Economia média" das ofertas × usos na edição) e o "se paga em N usos" (preço ÷ economia média de um uso). Só aparece se alguma oferta tiver o valor.</label>
          <button className="btn primary" disabled={a.busy}>Salvar</button>
          {done && <p role="status">{done}</p>}
        </form>
      )}
      <h2 className="h3">Lista "Avise-me"</h2>
      <p className="muted">Quem pediu aviso enquanto a venda estava fechada. O aviso é único e, depois do envio, os e-mails são apagados (LGPD). Só é possível enviar com edição à venda.</p>
      {l.data && (
        <table><thead><tr><th>Cidade</th><th>Inscritos</th><th>Desde</th><th /></tr></thead>
          <tbody>{l.data.waitlist.filter(w => !scope.city || w.city_id === scope.city).map(w => (
            <tr key={w.city_id}><td>{w.city}</td><td><Badge>{w.n}</Badge></td><td>{w.first_at ? date(w.first_at) : '—'}</td>
              <td>{w.n > 0 && <><button className="link" onClick={() => exportCsv(w.city_id)}>Exportar CSV</button> <button className="link" onClick={() => notify(w)}>Avisar que abriu</button></>}</td></tr>
          ))}</tbody></table>
      )}
    </section>
  );
}

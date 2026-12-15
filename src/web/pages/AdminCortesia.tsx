// Cortesias no painel Tooru (11/12/2026): acesso completo ou só cupons escolhidos, com prazo de uso,
// e envio pelo WhatsApp do próprio admin (abre o wa.me com a mensagem pronta; sem API e sem custo).
import { useMemo, useState } from 'react';
import { get, post } from '../api';
import { date, ErrorBox, Field, useAction, useLoad } from '../ui';
import { useEscopo } from '../escopo';
import { linkWhatsApp, mensagemCortesia, telefoneWhatsApp, type CortesiaResumo } from '../../shared/cortesia';

type Share = Omit<CortesiaResumo, 'appUrl'> & { edition?: string };
type CatOffer = { id: string; partner_id: string; city_id: string; status: string; title: string };
type CatPartner = { id: string; name: string };
const STATUS: Record<string, string> = { DRAFT: 'rascunho', PAUSED: 'pausada' };

/** Hoje + n dias, como "AAAA-MM-DD" no fuso da cidade (Campo Grande). */
const plusDays = (n: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Campo_Grande' }).format(new Date(Date.now() + n * 86400000));

/** Resumo de uma cortesia já existente (lista de assinantes), para reenviar pelo WhatsApp. */
export function shareFromEntitlement(u: { email: string; name: string | null }, e: { city?: string; scope?: string; offers?: Array<{ partner: string; title: string }>; valid_from: number; valid_until: number }): Share {
  return { name: u.name, email: u.email, city: e.city ?? '', scope: e.scope === 'OFFERS' ? 'OFFERS' : 'ALL', offers: e.offers ?? [], from: date(e.valid_from), until: date(e.valid_until - 1) };
}

/** Texto curto para a linha da cortesia: "2 cupons · até 31/01/2027". */
export function resumoCortesia(e: { scope?: string; offers?: unknown[]; courtesy_until?: number | null }) {
  return [e.scope === 'OFFERS' ? `${e.offers?.length ?? 0} ${e.offers?.length === 1 ? 'cupom' : 'cupons'}` : 'acesso completo', e.courtesy_until ? 'prazo próprio' : null].filter(Boolean).join(' · ');
}

export function DarCortesia({ onDone }: { onDone: (email: string) => void }) {
  const scope = useEscopo();
  const [f, setF] = useState({ email: '', editionId: '', reason: '', scope: 'ALL' as 'ALL' | 'OFFERS', prazo: 'CAMPANHA' as 'CAMPANHA' | 'DATAS', from: '', until: plusDays(7) });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busca, setBusca] = useState('');
  const [done, setDone] = useState<Share | null>(null);
  const a = useAction();
  const editionId = f.editionId || scope.edition;
  const ed = scope.editions.find(e => e.id === editionId);
  const cat = useLoad(() => (ed && f.scope === 'OFFERS' ? get<{ partners: CatPartner[]; offers: CatOffer[] }>(`/api/admin/catalog?city=${ed.city_id}`) : Promise.resolve(null)), [ed?.city_id, f.scope]);
  const pname = useMemo(() => new Map((cat.data?.partners ?? []).map(p => [p.id, p.name])), [cat.data]);
  const offers = (cat.data?.offers ?? []).filter(o => o.status !== 'ENDED')
    .map(o => ({ ...o, partner: pname.get(o.partner_id) ?? '' }))
    .sort((x, y) => x.partner.localeCompare(y.partner) || x.title.localeCompare(y.title));
  const shown = offers.filter(o => !busca || `${o.partner} ${o.title}`.toLowerCase().includes(busca.toLowerCase()));
  const toggle = (id: string) => setPicked(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await a.run(() => post<{ id: string; updated: boolean; share: Share }>('/api/admin/courtesies', {
      email: f.email, editionId, reason: f.reason, scope: f.scope,
      offerIds: f.scope === 'OFFERS' ? [...picked] : [],
      from: f.prazo === 'DATAS' && f.from ? f.from : null,
      until: f.prazo === 'DATAS' ? f.until : null,
    }));
    if (r) { setDone(r.share); onDone(f.email); }
  };
  const novo = () => { setDone(null); setPicked(new Set()); setF({ ...f, email: '', reason: '' }); };

  if (done) return (
    <section className="card stack" aria-live="polite">
      <div className="alert ok">Cortesia liberada para <b>{done.email}</b>: {done.scope === 'OFFERS' ? `${done.offers?.length} ${done.offers?.length === 1 ? 'cupom' : 'cupons'}` : 'acesso completo'}, de {done.from} até {done.until}.</div>
      <EnviarWhatsApp share={done} />
      <button type="button" className="btn quiet" onClick={novo}>Dar outra cortesia</button>
    </section>
  );

  return (
    <form className="card stack cortesia-form" onSubmit={submit}>
      <h2 className="h3">Dar cortesia</h2>
      <p className="muted small" style={{ margin: 0 }}>Quem já tem cortesia nesta campanha recebe a nova no lugar da antiga (serve para mudar o prazo ou os cupons). Quem tem cortesia limitada continua podendo comprar: a compra libera tudo.</p>
      <div className="form-grid">
        <Field label="E-mail de quem recebe"><input type="email" required value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Campanha"><select required value={editionId} onChange={e => { setF({ ...f, editionId: e.target.value }); setPicked(new Set()); }}><option value="">Escolha</option>{scope.cityEditions.map(e => <option key={e.id} value={e.id}>{e.city} · {e.name}</option>)}</select></Field>
        <Field label="Motivo (fica na auditoria)"><input required minLength={3} maxLength={300} value={f.reason} onChange={e => setF({ ...f, reason: e.target.value })} /></Field>
      </div>

      <fieldset>
        <legend className="h3" style={{ fontSize: 16, marginBottom: 6 }}>O que liberar</legend>
        <label className="check"><input type="radio" name="c-scope" checked={f.scope === 'ALL'} onChange={() => setF({ ...f, scope: 'ALL' })} /><span><b>Acesso completo</b><br /><small className="muted">Todos os cupons da campanha, como uma assinatura.</small></span></label>
        <label className="check"><input type="radio" name="c-scope" checked={f.scope === 'OFFERS'} onChange={() => setF({ ...f, scope: 'OFFERS' })} /><span><b>Só cupons escolhidos</b><br /><small className="muted">A pessoa vê e usa só os cupons marcados abaixo.</small></span></label>
        {f.scope === 'OFFERS' && (!ed ? <p className="muted small">Escolha a campanha para ver os cupons da cidade.</p> : (
          <div className="stack" style={{ gap: 8 }}>
            <div className="inline"><input type="search" placeholder="Filtrar por parceiro ou cupom" aria-label="Filtrar cupons" value={busca} onChange={e => setBusca(e.target.value)} /><span className="muted small" style={{ alignSelf: 'center' }}>{picked.size} {picked.size === 1 ? 'escolhido' : 'escolhidos'}</span></div>
            <div className="cortesia-cupons" role="group" aria-label="Cupons da cortesia">
              {cat.loading && <p className="muted small">Carregando cupons…</p>}
              {shown.map(o => (
                <label key={o.id} className="check"><input type="checkbox" checked={picked.has(o.id)} onChange={() => toggle(o.id)} /><span><b>{o.partner}</b> · {o.title}{STATUS[o.status] ? <small className="muted"> ({STATUS[o.status]})</small> : null}</span></label>
              ))}
              {!cat.loading && !shown.length && <p className="muted small">Nenhum cupom encontrado.</p>}
            </div>
          </div>
        ))}
      </fieldset>

      <fieldset>
        <legend className="h3" style={{ fontSize: 16, marginBottom: 6 }}>Prazo de uso</legend>
        <label className="check"><input type="radio" name="c-prazo" checked={f.prazo === 'CAMPANHA'} onChange={() => setF({ ...f, prazo: 'CAMPANHA' })} /><span><b>Toda a campanha</b>{ed ? <small className="muted"> · até {ed.validUntil.split('-').reverse().join('/')}</small> : null}</span></label>
        <label className="check"><input type="radio" name="c-prazo" checked={f.prazo === 'DATAS'} onChange={() => setF({ ...f, prazo: 'DATAS' })} /><span><b>Escolher prazo</b><br /><small className="muted">Nunca passa do fim da campanha. Vale até o fim do último dia.</small></span></label>
        {f.prazo === 'DATAS' && (
          <div className="form-grid">
            <Field label="A partir de" help="Vazio = já vale hoje."><input type="date" value={f.from} onChange={e => setF({ ...f, from: e.target.value })} /></Field>
            <Field label="Vale até"><input type="date" required value={f.until} min={plusDays(0)} onChange={e => setF({ ...f, until: e.target.value })} /></Field>
            <div className="inline" role="group" aria-label="Atalhos de prazo">{[7, 15, 30].map(n => <button key={n} type="button" className="btn quiet" onClick={() => setF({ ...f, until: plusDays(n - 1) })}>{n} dias</button>)}</div>
          </div>
        )}
      </fieldset>
      <ErrorBox error={a.error} />
      <button className="btn primary" disabled={a.busy || (f.scope === 'OFFERS' && !picked.size)}>{a.busy ? 'Liberando…' : 'Liberar cortesia'}</button>
    </form>
  );
}

/** Mensagem pronta e editável, aberta no WhatsApp do admin. Telefone é opcional e não fica guardado. */
export function EnviarWhatsApp({ share, onClose }: { share: Share; onClose?: () => void }) {
  const [phone, setPhone] = useState('');
  const [text, setText] = useState(() => mensagemCortesia({ ...share, appUrl: window.location.origin }));
  const [copied, setCopied] = useState(false);
  const num = telefoneWhatsApp(phone);
  const copy = async () => { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* sem permissão de copiar: o texto está na tela */ } };
  return (
    <div className="stack cortesia-whats">
      <h3 className="h3" style={{ fontSize: 16, margin: 0 }}>Enviar pelo WhatsApp</h3>
      <Field label="Celular (opcional)" help={num === null ? 'Número incompleto: use DDD + número.' : 'Sem número, o WhatsApp pede para escolher o contato. O número não fica guardado.'}>
        <input type="tel" inputMode="tel" placeholder="(67) 99999-0000" value={phone} onChange={e => setPhone(e.target.value)} />
      </Field>
      <Field label="Mensagem"><textarea rows={9} value={text} onChange={e => setText(e.target.value)} /></Field>
      <div className="inline" style={{ flexWrap: 'wrap' }}>
        <a className={`btn primary${num === null ? ' disabled' : ''}`} aria-disabled={num === null} href={num === null ? undefined : linkWhatsApp(num, text)} target="_blank" rel="noreferrer">Abrir WhatsApp</a>
        <button type="button" className="btn quiet" onClick={copy}>{copied ? 'Copiada' : 'Copiar mensagem'}</button>
        {onClose && <button type="button" className="link" onClick={onClose}>Fechar</button>}
      </div>
    </div>
  );
}

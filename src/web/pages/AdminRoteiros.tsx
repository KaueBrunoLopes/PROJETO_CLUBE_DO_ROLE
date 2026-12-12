import { useEffect, useState } from 'react';
import { del, get, post, put } from '../api';
import { Badge, brl, ErrorBox, Field, Loading, useAction, useLoad } from '../ui';
import { useEscopo } from '../escopo';
import '../roteiros.css';
import { OCASIOES, OCASIAO_NOME, economiaRoteiro, type Ocasiao } from '../../shared/roteiros';

/** Painel: roteiros prontos de economia (DEC-068). Sugestão por IA (cota grátis) ou automática; o admin revisa e publica. */
type Item = { offerId: string; note: string | null; title: string; partner: string; refValueCents: number | null; available: boolean };
type Roteiro = { id: string; title: string; subtitle: string | null; occasion: Ocasiao; status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'; source: 'MANUAL' | 'IA' | 'AUTO'; sort: number; savingsCents: number; items: Item[] };
type Coupon = { id: string; partner: string; title: string; category: string; refValueCents: number | null };
type Ai = { available: boolean; reason: 'ok' | 'sem_binding' | 'desligada' | 'cota'; model: string; budget: number; used: number; calls: number; freeAccount: number; perCallMax: number };
type Data = { city: string; roteiros: Roteiro[]; coupons: Coupon[]; ai: Ai; budgetMax: number };
type Form = { id?: string; title: string; subtitle: string; occasion: Ocasiao; sort: number; items: Array<{ offerId: string; note: string }> };

const ORIGEM: Record<Roteiro['source'], string> = { MANUAL: 'Manual', IA: 'Sugerido pela IA', AUTO: 'Sugestão automática' };
const MOTIVO: Record<Ai['reason'], string> = {
  ok: '',
  sem_binding: 'A IA da Cloudflare só funciona na homologação e na produção. Aqui, use a sugestão automática.',
  desligada: 'A IA está desligada nas configurações abaixo.',
  cota: 'O orçamento de IA de hoje acabou. Volta às 20h (horário de MS). A sugestão automática continua disponível.',
};
const ERROS: Record<string, string> = {
  AI_QUOTA: 'O orçamento de IA de hoje acabou. Nada foi cobrado.', AI_QUOTA_CLOUDFLARE: 'A cota grátis da conta Cloudflare acabou hoje. Nada foi cobrado.',
  AI_EMPTY: 'A IA não devolveu roteiros válidos. Tente de novo ou mude o tema.', AUTO_EMPTY: 'Não há cupons de categorias que combinem para montar roteiros.',
  NOT_ENOUGH_OFFERS: 'A cidade precisa de pelo menos 2 cupons publicados.', ROTEIRO_INCOMPLETE: 'O roteiro precisa de pelo menos 2 cupons ainda publicados.',
  OFFER_NOT_AVAILABLE: 'Algum cupom escolhido não está mais publicado.', DUPLICATE_OFFER: 'O mesmo cupom aparece duas vezes.', ARCHIVE_FIRST: 'Arquive antes de apagar.',
};
const errMsg = (e: unknown) => { const c = (e as { code?: string })?.code; return c && ERROS[c] ? ERROS[c] : e; };
const fmt = (n: number) => n.toLocaleString('pt-BR');

export function AdminRoteiros() {
  const esc = useEscopo();
  // Sem filtro de cidade no painel, o servidor usa a primeira cidade ativa (a mais antiga).
  const l = useLoad(() => (esc.cities.length ? get<Data>(`/api/admin/roteiros${esc.city ? `?city=${esc.city}` : ''}`) : Promise.resolve(null)), [esc.city, esc.cities.length]);
  const city = l.data?.city ?? esc.city;
  const a = useAction();
  const [form, setForm] = useState<Form | null>(null);
  const [tema, setTema] = useState('');
  const [count, setCount] = useState(3);
  const [msg, setMsg] = useState('');
  const d = l.data;
  const sugerir = async (modo: 'ia' | 'auto') => {
    setMsg('');
    const r = await a.run(() => post<{ ids: string[]; source: string; fallback?: boolean }>('/api/admin/roteiros/sugerir', { city, count, tema: tema || null, modo }));
    if (r) setMsg(r.fallback
      ? `A IA não encontrou uma combinação válida. Criamos ${r.ids.length} rascunho(s) por sugestão automática, sem garantir o tema solicitado. Revise antes de publicar.`
      : `${r.ids.length} rascunho(s) criado(s). Revise, edite se quiser e publique.`);
    // A cota pode ter sido consumida mesmo se não houve roteiro.
    l.reload();
  };
  const status = async (r: Roteiro, s: Roteiro['status']) => { if (await a.run(() => post(`/api/admin/roteiros/${r.id}/status`, { status: s }))) l.reload(); };
  const apagar = async (r: Roteiro) => { if (window.confirm(`Apagar o rascunho "${r.title}"?`) && await a.run(() => del(`/api/admin/roteiros/${r.id}`))) l.reload(); };
  const editar = (r: Roteiro) => setForm({ id: r.id, title: r.title, subtitle: r.subtitle ?? '', occasion: r.occasion, sort: r.sort, items: r.items.filter(i => i.available).map(i => ({ offerId: i.offerId, note: i.note ?? '' })) });
  if (!esc.cities.length) return <section className="stack"><h1 className="h2">Roteiros de economia</h1><p className="muted">Cadastre uma cidade primeiro.</p></section>;
  const grupos: Array<[Roteiro['status'], string]> = [['DRAFT', 'Rascunhos para revisar'], ['PUBLISHED', 'Publicados (aparecem no Início do assinante)'], ['ARCHIVED', 'Arquivados']];
  return (
    <section className="stack">
      <h1 className="h2">Roteiros de economia</h1>
      <p className="muted">Combos prontos de cupons para ocasiões reais, como "Noite a dois" ou "Fim de semana em família". Aparecem no topo do Início do assinante. A economia mostrada é sempre calculada pelo sistema, somando a economia de referência de cada cupom.</p>
      <ErrorBox error={l.error ?? errMsg(a.error)} />
      {msg && <p className="alert ok" role="status">{msg}</p>}
      {l.loading && !d && <Loading />}
      {d && <>
        <div className="card stack">
          <h2 className="h3">Sugerir roteiros</h2>
          <p className="muted" style={{ margin: 0 }}>A sugestão usa os cupons publicados de {esc.cities.find(c => c.id === city)?.name ?? 'cidade'} como base e entra como rascunho. Nada aparece ao cliente sem você publicar.</p>
          <div className="row wrap" style={{ alignItems: 'flex-end' }}>
            <Field label="Tema (opcional)" help='Ex.: "Dia dos Namorados", "férias com as crianças", "happy hour de sexta".'><input value={tema} maxLength={120} onChange={e => setTema(e.target.value)} placeholder="Deixe vazio para variar" /></Field>
            <Field label="Quantos"><select value={count} onChange={e => setCount(Number(e.target.value))}>{[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{n}</option>)}</select></Field>
          </div>
          <div className="row wrap" style={{ justifyContent: 'flex-start' }}>
            <button className="btn primary" disabled={a.busy || !d.ai.available} onClick={() => sugerir('ia')}>{a.busy ? 'Pensando…' : 'Sugerir com IA'}</button>
            <button className="btn quiet" disabled={a.busy} onClick={() => sugerir('auto')}>Sugestão automática (sem IA)</button>
            <button className="btn quiet" disabled={a.busy} onClick={() => setForm({ title: '', subtitle: '', occasion: 'casal', sort: 100, items: [{ offerId: '', note: '' }, { offerId: '', note: '' }] })}>Criar à mão</button>
          </div>
          {!d.ai.available && <p className="muted" style={{ margin: 0 }}>{MOTIVO[d.ai.reason]}</p>}
          <Cota ai={d.ai} />
        </div>
        {form && <Editor form={form} setForm={setForm} coupons={d.coupons} city={city} onSaved={() => { setForm(null); l.reload(); }} />}
        {grupos.map(([s, titulo]) => {
          const list = d.roteiros.filter(r => r.status === s);
          if (!list.length && s === 'ARCHIVED') return null;
          return (
            <div key={s} className="stack">
              <h2 className="h3">{titulo} <span className="muted">({list.length})</span></h2>
              {!list.length && <p className="muted">{s === 'DRAFT' ? 'Nenhum rascunho. Peça uma sugestão ou crie à mão.' : 'Nenhum roteiro publicado ainda.'}</p>}
              <div className="rot-grid">
                {list.map(r => (
                  <article key={r.id} className="card stack rot-card">
                    <div className="row wrap"><span className="muted">{OCASIAO_NOME[r.occasion]}</span><Badge tone={r.source === 'IA' ? 'member' : r.source === 'AUTO' ? 'deal' : 'neutral'}>{ORIGEM[r.source]}</Badge></div>
                    <b className="rot-t">{r.title}</b>
                    {r.subtitle && <span className="muted">{r.subtitle}</span>}
                    <ol className="rot-items">{r.items.map(i => <li key={i.offerId} className={i.available ? '' : 'off'}><b>{i.partner}</b> · {i.title}{i.note ? <span className="muted"> ({i.note})</span> : null}{!i.available && <span className="muted"> · indisponível</span>}{i.refValueCents ? <span className="muted"> · {brl(i.refValueCents)}</span> : null}</li>)}</ol>
                    <div className="row"><span>{r.savingsCents ? <>Economia: <b>{brl(r.savingsCents)}</b></> : <span className="muted">Sem economia de referência nos cupons</span>}</span></div>
                    <div className="row wrap" style={{ justifyContent: 'flex-start' }}>
                      <button className="link" disabled={a.busy} onClick={() => editar(r)}>Editar</button>
                      {r.status !== 'PUBLISHED' && <button className="link" disabled={a.busy} onClick={() => status(r, 'PUBLISHED')}>Publicar</button>}
                      {r.status === 'PUBLISHED' && <button className="link" disabled={a.busy} onClick={() => status(r, 'DRAFT')}>Tirar do ar</button>}
                      {r.status !== 'ARCHIVED' && <button className="link" disabled={a.busy} onClick={() => status(r, 'ARCHIVED')}>Arquivar</button>}
                      {r.status !== 'PUBLISHED' && <button className="link" disabled={a.busy} onClick={() => apagar(r)}>Apagar</button>}
                    </div>
                  </article>
                ))}
              </div>
            </div>
          );
        })}
        <ConfigIa ai={d.ai} max={d.budgetMax} onSaved={l.reload} />
      </>}
    </section>
  );
}

function Cota({ ai }: { ai: Ai }) {
  const pct = Math.min(100, Math.round((ai.used / Math.max(1, ai.budget)) * 100));
  const restam = Math.max(0, Math.floor((ai.budget - ai.used) / Math.max(1, ai.perCallMax)));
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row"><span>IA hoje: <b>{fmt(ai.used)}</b> de {fmt(ai.budget)} neurons</span><span className="muted">{ai.reason === 'sem_binding' ? '—' : `cerca de ${restam} sugestão(ões) restante(s)`}</span></div>
      <div className="rot-bar" aria-hidden="true"><span style={{ width: `${pct}%` }} className={pct >= 90 ? 'crit' : pct >= 70 ? 'warn' : ''} /></div>
      <span className="muted" style={{ fontSize: 13 }}>Grátis: a conta Cloudflare tem {fmt(ai.freeAccount)} neurons por dia, somando homologação e produção. O sistema para antes do orçamento acima, então não há cobrança. Zera às 20h (MS).</span>
    </div>
  );
}

function Editor({ form, setForm, coupons, city, onSaved }: { form: Form; setForm: (f: Form | null) => void; coupons: Coupon[]; city: string; onSaved: () => void }) {
  const a = useAction();
  const set = (p: Partial<Form>) => setForm({ ...form, ...p });
  const setItem = (n: number, p: Partial<Form['items'][number]>) => set({ items: form.items.map((x, i) => (i === n ? { ...x, ...p } : x)) });
  const chosen = form.items.map(i => coupons.find(c => c.id === i.offerId)).filter(Boolean) as Coupon[];
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = { city, title: form.title, subtitle: form.subtitle || null, occasion: form.occasion, sort: form.sort, items: form.items.filter(i => i.offerId).map(i => ({ offerId: i.offerId, note: i.note || null })) };
    if (await a.run(() => (form.id ? put(`/api/admin/roteiros/${form.id}`, payload) : post('/api/admin/roteiros', payload)))) onSaved();
  };
  useEffect(() => { document.getElementById('rot-editor')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [form.id]);
  return (
    <form id="rot-editor" className="card stack" onSubmit={save}>
      <h2 className="h3">{form.id ? 'Editar roteiro' : 'Novo roteiro'}</h2>
      <ErrorBox error={errMsg(a.error)} />
      <Field label="Título" help="Curto e chamativo. Não escreva valores: a economia aparece sozinha."><input required minLength={3} maxLength={80} value={form.title} onChange={e => set({ title: e.target.value })} placeholder="Noite de casal" /></Field>
      <Field label="Frase de apoio (opcional)"><input maxLength={140} value={form.subtitle} onChange={e => set({ subtitle: e.target.value })} placeholder="Jantar e sobremesa gastando menos." /></Field>
      <div className="row wrap" style={{ alignItems: 'flex-end' }}>
        <Field label="Ocasião"><select value={form.occasion} onChange={e => set({ occasion: e.target.value as Ocasiao })}>{OCASIOES.map(o => <option key={o} value={o}>{OCASIAO_NOME[o]}</option>)}</select></Field>
        <Field label="Ordem" help="Menor aparece primeiro."><input type="number" min={0} max={9999} value={form.sort} onChange={e => set({ sort: Number(e.target.value) })} /></Field>
      </div>
      <div className="stack" style={{ gap: 8 }}>
        <b>Cupons do roteiro (2 a 6, na ordem do rolê)</b>
        {form.items.map((it, n) => (
          <div key={n} className="row wrap" style={{ alignItems: 'flex-end' }}>
            <Field label={`Parada ${n + 1}`}>
              <select value={it.offerId} onChange={e => setItem(n, { offerId: e.target.value })} required={n < 2}>
                <option value="">Escolha um cupom</option>
                {coupons.map(c => <option key={c.id} value={c.id} disabled={form.items.some((x, i) => i !== n && x.offerId === c.id)}>{c.partner} · {c.title}{c.refValueCents ? ` (${brl(c.refValueCents)})` : ''}</option>)}
              </select>
            </Field>
            <Field label="Nota"><input maxLength={40} value={it.note} onChange={e => setItem(n, { note: e.target.value })} placeholder="Jantar" /></Field>
            {form.items.length > 2 && <button type="button" className="link" onClick={() => set({ items: form.items.filter((_, i) => i !== n) })}>Remover</button>}
          </div>
        ))}
        {form.items.length < 6 && <button type="button" className="link" style={{ alignSelf: 'flex-start' }} onClick={() => set({ items: [...form.items, { offerId: '', note: '' }] })}>+ Adicionar parada</button>}
      </div>
      <p style={{ margin: 0 }}>Economia calculada: <b>{brl(economiaRoteiro(chosen.map(c => ({ ref_value_cents: c.refValueCents }))))}</b> <span className="muted">(soma da economia de referência dos cupons)</span></p>
      <div className="row" style={{ justifyContent: 'flex-start' }}>
        <button className="btn primary" disabled={a.busy}>Salvar como rascunho</button>
        <button type="button" className="btn quiet" onClick={() => setForm(null)}>Cancelar</button>
      </div>
    </form>
  );
}

function ConfigIa({ ai, max, onSaved }: { ai: Ai; max: number; onSaved: () => void }) {
  const [on, setOn] = useState(ai.reason !== 'desligada');
  const [budget, setBudget] = useState(ai.budget);
  const a = useAction();
  const save = async (e: React.FormEvent) => { e.preventDefault(); if (await a.run(() => post('/api/admin/roteiros/ia', { enabled: on, budget }))) onSaved(); };
  return (
    <form className="card stack narrow" onSubmit={save}>
      <h2 className="h3">Configurar a IA</h2>
      <ErrorBox error={a.error} />
      <label className="check"><input type="checkbox" checked={on} onChange={e => setOn(e.target.checked)} /> Permitir sugestões com IA</label>
      <Field label="Orçamento diário deste ambiente (neurons)" help={`Máximo ${fmt(max)}, para homologação + produção ficarem abaixo dos ${fmt(ai.freeAccount)} grátis da conta. Cada sugestão gasta até ~${fmt(ai.perCallMax)}.`}>
        <input type="number" min={100} max={max} value={budget} onChange={e => setBudget(Number(e.target.value))} />
      </Field>
      <p className="muted" style={{ margin: 0 }}>Modelo: {ai.model}</p>
      <button className="btn primary" disabled={a.busy}>Salvar</button>
    </form>
  );
}

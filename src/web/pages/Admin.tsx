import { useEntrance } from '../motion';
import { useEffect, useMemo, useState } from 'react';
import { CategoriasCupom, FotoParceiro } from './AdminVisual';
import { del, get, post, put } from '../api';
import { Badge, brl, date, dateTime, ErrorBox, Field, go, Loading, useAction, useLoad } from '../ui';
import type { Me } from './Comprar';
import { Indicadores } from './Indicadores';
import { AdminVenda } from './AdminVenda';
import { AdminInteressados } from './AdminInteressados';
import { AdminRepasse } from './Repasse';
import { AdminInfra, InfraAviso } from './AdminInfra';
import { EscopoBar, EscopoProvider, useEscopo } from '../escopo';
import { AdminClientes } from './AdminClientes';
import { DarCortesia, EnviarWhatsApp, resumoCortesia, shareFromEntitlement } from './AdminCortesia';
import { AdminSatisfacao } from './AdminSatisfacao';
import { AdminRoteiros } from './AdminRoteiros';

type Row = Record<string, unknown>;
const SECTIONS: Array<[string, string]> = [
  ['metricas', 'Indicadores'], ['edicoes', 'Cidades e edições'], ['catalogo', 'Parceiros e ofertas'], ['importar', 'Importar planilha'],
  ['operadores', 'Atendentes'], ['assinantes', 'Assinantes'], ['clientes', 'Clientes e engajamento'], ['roteiros', 'Roteiros de economia'], ['compras', 'Compras'], ['cupons', 'Cupons de desconto'],
  ['resgates', 'Resgates'], ['repasse', 'Repasse entre as partes'], ['venda', 'Página de vendas'], ['interessados', 'Interessados em parceria'], ['satisfacao', 'Satisfação e economia'], ['engajamento', 'Notificações e sugestões'], ['sistema', 'Uso e limites'], ['auditoria', 'Auditoria'], ['config', 'Configurações'],
];
const SECTION_GROUPS: Array<[string, string[]]> = [
  ['Visão geral', ['metricas']],
  ['Gestão comercial', ['catalogo', 'importar', 'interessados', 'operadores']],
  ['Relacionamento', ['assinantes', 'clientes', 'satisfacao', 'engajamento']],
  ['Financeiro', ['compras', 'cupons', 'repasse']],
  ['Operação do clube', ['edicoes', 'resgates', 'roteiros']],
  ['Marketing', ['venda']],
  ['Sistema', ['sistema', 'auditoria', 'config']],
];
function AdminNav({ section }: { section: string }) {
  const [expanded, setExpanded] = useState(false);
  const labels = new Map(SECTIONS);
  return <nav className="side ux-admin-nav" aria-label="Seções do painel">
    <button type="button" className="btn quiet ux-admin-toggle" aria-expanded={expanded} aria-controls="admin-sections" onClick={() => setExpanded(v => !v)}>Menu · {labels.get(section) ?? 'Indicadores'}</button>
    <div id="admin-sections" className={expanded ? 'ux-admin-links expanded' : 'ux-admin-links'}>
      {SECTION_GROUPS.map(([title, keys]) => <div className="ux-admin-group" key={title}><p>{title}</p>{keys.map(k => <a key={k} href={`#/admin/${k}`} className={section === k ? 'on' : ''} aria-current={section === k ? 'page' : undefined} onClick={() => setExpanded(false)}>{labels.get(k)}</a>)}</div>)}
    </div>
  </nav>;
}
/** Telas que valem para todas as cidades (o filtro global não muda nada nelas). */
const SEM_FILTRO = new Set(['importar', 'interessados', 'sistema', 'auditoria', 'config']);
const DAYS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const hhmm = (m: number | null) => (m === null ? '' : `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
const toMin = (v: string) => { if (!v) return null; const [h, m] = v.split(':').map(Number); return h! * 60 + m!; };
const reais = (c: unknown) => (typeof c === 'number' ? (c / 100).toFixed(2).replace('.', ',') : '');
const cents = (v: string) => { const n = Number(v.replace(/\./g, '').replace(',', '.')); return v.trim() && Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null; };

export function Admin({ me, section, reloadMe }: { me: Me; section?: string; reloadMe: () => void }) {
  const s = section ?? 'metricas';
  const entrance = useEntrance<HTMLDivElement>(s, !!me.admin?.mfaOk);
  if (!me.admin?.mfaOk) return <Mfa enabled={!!me.admin?.mfaEnabled} onDone={reloadMe} />;
  return (
    <EscopoProvider>
    <div className="admin">
      <AdminNav section={s} />
      <div ref={entrance} className="content">
        <InfraAviso section={s} />
        <EscopoBar aplica={!SEM_FILTRO.has(s)} />
        {s === 'metricas' && <Indicadores />}
        {s === 'edicoes' && <Edicoes />}
        {s === 'catalogo' && <Catalogo />}
        {s === 'importar' && <Importar />}
        {s === 'operadores' && <Operadores />}
        {s === 'assinantes' && <Assinantes />}
        {s === 'clientes' && <AdminClientes />}
        {s === 'roteiros' && <AdminRoteiros />}
        {s === 'compras' && <Compras />}
        {s === 'cupons' && <Promos />}
        {s === 'resgates' && <Resgates />}
        {s === 'repasse' && <AdminRepasse />}
        {s === 'venda' && <AdminVenda />}
        {s === 'interessados' && <AdminInteressados />}
        {s === 'satisfacao' && <AdminSatisfacao />}
        {s === 'engajamento' && <Engajamento />}
        {s === 'sistema' && <AdminInfra />}
        {s === 'auditoria' && <Auditoria />}
        {s === 'config' && <Config />}
      </div>
    </div>
    </EscopoProvider>
  );
}

function Mfa({ enabled, onDone }: { enabled: boolean; onDone: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [svg, setSvg] = useState('');
  const [code, setCode] = useState('');
  const a = useAction();
  useEffect(() => { if (!enabled) void a.run(async () => { const r = await post<{ enabled: boolean; secret: string; uri: string }>('/api/auth/mfa/setup'); if (!r.enabled) { setSetup(r); setSvg(await (await import('qrcode')).default.toString(r.uri, { type: 'svg', margin: 1 })); } }); }, [enabled]);  
  const verify = async (e: React.FormEvent) => { e.preventDefault(); if (await a.run(() => post('/api/auth/mfa/verify', { code }))) onDone(); };
  return (
    <form className="card narrow stack" onSubmit={verify}>
      <h1 className="h2">Verificação em duas etapas</h1>
      {setup ? <>
        <p>Escaneie no Google Authenticator, Microsoft Authenticator ou similar. Guarde a chave em local seguro.</p>
        <div className="qr" dangerouslySetInnerHTML={{ __html: svg }} />
        <p className="code small">{setup.secret}</p>
      </> : <p>Digite o código de 6 dígitos do seu aplicativo autenticador.</p>}
      <Field label="Código"><input className="code-input" inputMode="numeric" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} /></Field>
      <button className="btn primary block" disabled={code.length !== 6 || a.busy}>Confirmar</button>
      <ErrorBox error={a.error} />
    </form>
  );
}

// ---------- Cidades e edições ----------
type City = { id: string; slug: string; name: string; uf: string; timezone: string; active: number };
type Edition = { id: string; city_id: string; city: string; name: string; saleStart: string; saleEnd: string; validFrom: string; validUntil: string; price_cents: number; max_installments: number; status: string };
function Edicoes() {
  const cities = useLoad(() => get<{ cities: City[] }>('/api/admin/cities'));
  const eds = useLoad(() => get<{ editions: Edition[] }>('/api/admin/editions'));
  const scope = useEscopo();
  const [editC, setEditC] = useState<Partial<City> | null>(null);
  const [editE, setEditE] = useState<Partial<Edition> | null>(null);
  const a = useAction();
  const saveCity = async (e: React.FormEvent) => {
    e.preventDefault();
    const b = { slug: editC!.slug, name: editC!.name, uf: editC!.uf, timezone: editC!.timezone || 'America/Campo_Grande', active: editC!.active !== 0 };
    if (await a.run(() => (editC!.id ? put(`/api/admin/cities/${editC!.id}`, b) : post('/api/admin/cities', b)))) { setEditC(null); cities.reload(); scope.reload(); }
  };
  const saveEd = async (e: React.FormEvent) => {
    e.preventDefault();
    const x = editE!;
    const b = { cityId: x.city_id, name: x.name, saleStart: x.saleStart, saleEnd: x.saleEnd, validFrom: x.validFrom, validUntil: x.validUntil, priceCents: x.price_cents, maxInstallments: x.max_installments, status: x.status };
    if (await a.run(() => (x.id ? put(`/api/admin/editions/${x.id}`, b) : post('/api/admin/editions', b)))) { setEditE(null); eds.reload(); scope.reload(); }
  };
  return (
    <section className="stack">
      <div className="row wrap"><h1 className="h2">Cidades</h1><button className="btn quiet" onClick={() => setEditC({ timezone: 'America/Campo_Grande', uf: 'MS', active: 1 })}>Nova cidade</button></div>
      {editC && (
        <form className="card form-grid" onSubmit={saveCity}>
          <Field label="Nome"><input required value={editC.name ?? ''} onChange={e => setEditC({ ...editC, name: e.target.value })} /></Field>
          <Field label="Endereço na URL" help="ex.: tres-lagoas"><input required pattern="[a-z0-9-]{2,60}" value={editC.slug ?? ''} onChange={e => setEditC({ ...editC, slug: e.target.value })} /></Field>
          <Field label="UF"><input required maxLength={2} value={editC.uf ?? ''} onChange={e => setEditC({ ...editC, uf: e.target.value.toUpperCase() })} /></Field>
          <Field label="Fuso horário"><input required value={editC.timezone ?? ''} onChange={e => setEditC({ ...editC, timezone: e.target.value })} /></Field>
          <label className="check"><input type="checkbox" checked={editC.active !== 0} onChange={e => setEditC({ ...editC, active: e.target.checked ? 1 : 0 })} /> Ativa</label>
          <div className="row"><button className="btn primary" disabled={a.busy}>Salvar</button><button type="button" className="link" onClick={() => setEditC(null)}>Cancelar</button></div>
        </form>
      )}
      <table><thead><tr><th>Cidade</th><th>URL</th><th>Fuso</th><th /></tr></thead>
        <tbody>{cities.data?.cities.map(c => <tr key={c.id} className={c.id === scope.city ? 'sel' : ''}><td>{c.name}-{c.uf} {!c.active && <Badge>inativa</Badge>}</td><td>{c.slug}</td><td>{c.timezone}</td><td><button className="link" onClick={() => setEditC(c)}>Editar</button></td></tr>)}</tbody></table>

      <div className="row wrap"><h1 className="h2">Edições</h1><button className="btn quiet" disabled={!cities.data?.cities.length} onClick={() => setEditE({ city_id: scope.city || cities.data!.cities[0]!.id, status: 'DRAFT', max_installments: 1, price_cents: 0 })}>Nova edição</button></div>
      <p className="muted">Datas são dias da cidade e incluem o último dia. Mudar a validade de uma edição muda também a de quem já comprou.</p>
      {editE && (
        <form className="card form-grid" onSubmit={saveEd}>
          <Field label="Cidade"><select value={editE.city_id} onChange={e => setEditE({ ...editE, city_id: e.target.value })}>{cities.data?.cities.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Nome"><input required value={editE.name ?? ''} onChange={e => setEditE({ ...editE, name: e.target.value })} /></Field>
          <Field label="Início das vendas"><input type="date" required value={editE.saleStart ?? ''} onChange={e => setEditE({ ...editE, saleStart: e.target.value })} /></Field>
          <Field label="Fim das vendas"><input type="date" required value={editE.saleEnd ?? ''} onChange={e => setEditE({ ...editE, saleEnd: e.target.value })} /></Field>
          <Field label="Válida a partir de"><input type="date" required value={editE.validFrom ?? ''} onChange={e => setEditE({ ...editE, validFrom: e.target.value })} /></Field>
          <Field label="Válida até"><input type="date" required value={editE.validUntil ?? ''} onChange={e => setEditE({ ...editE, validUntil: e.target.value })} /></Field>
          <Field label="Preço (R$)"><input required inputMode="decimal" defaultValue={reais(editE.price_cents || null)} onChange={e => setEditE({ ...editE, price_cents: cents(e.target.value) ?? 0 })} /></Field>
          <Field label="Parcelas no cartão (máx.)"><input type="number" min={1} max={21} required value={editE.max_installments ?? 1} onChange={e => setEditE({ ...editE, max_installments: Number(e.target.value) })} /></Field>
          <Field label="Situação"><select value={editE.status} onChange={e => setEditE({ ...editE, status: e.target.value })}><option value="DRAFT">Rascunho</option><option value="PUBLISHED">Publicada</option><option value="ARCHIVED">Arquivada</option></select></Field>
          <div className="row"><button className="btn primary" disabled={a.busy}>Salvar</button><button type="button" className="link" onClick={() => setEditE(null)}>Cancelar</button></div>
        </form>
      )}
      <ErrorBox error={a.error} />
      <table><thead><tr><th>Edição</th><th>Vendas</th><th>Validade</th><th className="num">Preço</th><th>Situação</th><th /></tr></thead>
        <tbody>{eds.data?.editions.filter(e => !scope.city || e.city_id === scope.city).map(e => <tr key={e.id} className={e.id === scope.edition ? 'sel' : ''}><td>{e.city} · {e.name}</td><td>{e.saleStart.split('-').reverse().join('/')} a {e.saleEnd.split('-').reverse().join('/')}</td><td>{e.validFrom.split('-').reverse().join('/')} a {e.validUntil.split('-').reverse().join('/')}</td><td className="num">{brl(e.price_cents)} · {e.max_installments}x</td><td>{e.status === 'PUBLISHED' ? <Badge tone="ok">Publicada</Badge> : <Badge>{e.status === 'DRAFT' ? 'Rascunho' : 'Arquivada'}</Badge>}</td><td><button className="link" onClick={() => setEditE(e)}>Editar</button></td></tr>)}</tbody></table>
    </section>
  );
}

// ---------- Catálogo ----------
type Partner = { id: string; name: string; category_id: string; category: string; description: string | null; instagram: string | null; site: string | null; contact_name: string | null; contact_phone: string | null; contact_email: string | null; active: number; ext_ref: string | null; photo_url: string | null; logo_url?: string | null; featured?: number };
type Loc = { id: string; partner_id: string; city_id: string; name: string; address: string; district: string | null; phone: string | null; hours: string | null; active: number; lat: number | null; lng: number | null; geo_source: string | null; geo_checked_at: number | null; maps_url: string | null; checked?: boolean };
const GEO_SOURCE: Record<string, string> = { LINK: 'link do Google Maps', MANUAL: 'digitado no painel', SUGESTAO: 'sugestão pelo endereço (OpenStreetMap)' };
const geoState = (l: Loc) => (l.lat === null || l.lng === null ? 'sem ponto' : l.geo_checked_at ? null : 'ponto a conferir');
type Offer = { id: string; partner_id: string; city_id: string; status: string; version: number; title: string; type: string; value: number | null; cap_cents: number | null; eligible_items: string | null; excluded_items: string | null; days_mask: number; start_min: number | null; end_min: number | null; min_people: number | null; usage_limit: number; ref_value_cents: number | null; rules_text: string | null; location_ids: string | null };
const OFFER_STATUS: Record<string, string> = { DRAFT: 'Rascunho', PUBLISHED: 'Publicada', PAUSED: 'Pausada', ENDED: 'Encerrada' };

function Catalogo() {
  const scope = useEscopo();
  const c = useLoad(() => get<{ partners: Partner[]; locations: Loc[]; offers: Offer[]; categories: Array<{ id: string; name: string; sort: number; color: string | null }> }>(scope.url('/api/admin/catalog')), [scope.qs]);
  const cities = { data: { cities: scope.cities } };
  const [q, setQ] = useState('');
  const [editP, setEditP] = useState<Partial<Partner> | null>(null);
  const [editL, setEditL] = useState<Partial<Loc> | null>(null);
  const [geoMsg, setGeoMsg] = useState('');
  const [editO, setEditO] = useState<(Partial<Offer> & { locs: string[] }) | null>(null);
  const a = useAction();
  if (c.loading && !c.data) return <Loading />;
  if (c.error) return <ErrorBox error={c.error} onRetry={c.reload} />;
  const d = c.data!;
  const partners = d.partners.filter(p => !q || p.name.toLowerCase().includes(q.toLowerCase()));
  const done = () => { setEditP(null); setEditL(null); setEditO(null); c.reload(); };
  const saveP = async (e: React.FormEvent) => {
    e.preventDefault();
    const p = editP!;
    const b = { name: p.name, categoryId: p.category_id, description: p.description || null, instagram: p.instagram || null, site: p.site || null, contactName: p.contact_name || null, contactPhone: p.contact_phone || null, contactEmail: p.contact_email || null, active: p.active !== 0, extRef: p.ext_ref || null };
    if (await a.run(() => (p.id ? put(`/api/admin/partners/${p.id}`, b) : post('/api/admin/partners', b)))) done();
  };
  const saveL = async (e: React.FormEvent) => {
    e.preventDefault();
    const l = editL!;
    const geo = { lat: l.lat ?? null, lng: l.lng ?? null, source: l.geo_source ?? null, mapsUrl: l.maps_url || null, checked: !!l.checked };
    const b = { partnerId: l.partner_id, cityId: l.city_id, name: l.name, address: l.address, district: l.district || null, phone: l.phone || null, hours: l.hours || null, active: l.active !== 0, geo };
    if (await a.run(() => (l.id ? put(`/api/admin/locations/${l.id}`, b) : post('/api/admin/locations', b)))) done();
  };
  const readLink = () => a.run(async () => {
    const r = await post<{ lat: number; lng: number; source: string }>('/api/admin/geo/resolve', { mapsUrl: editL!.maps_url });
    setEditL({ ...editL!, lat: r.lat, lng: r.lng, geo_source: r.source, checked: false });
  });
  const suggest = () => a.run(async () => {
    const r = await post<{ lat: number; lng: number; source: string }>(`/api/admin/locations/${editL!.id}/geo-suggest`);
    setEditL({ ...editL!, lat: r.lat, lng: r.lng, geo_source: r.source, checked: false });
  });
  const fillPending = () => a.run(async () => {
    const r = await post<{ processed: Array<{ found: boolean }>; pendingToCheck: number }>('/api/admin/geo/fill-pending');
    setGeoMsg(`${r.processed.filter(x => x.found).length} de ${r.processed.length} unidades localizadas agora. ${r.pendingToCheck} aguardando conferência.`);
    c.reload();
  });
  const saveO = async (e: React.FormEvent) => {
    e.preventDefault();
    const o = editO!;
    const content = {
      title: o.title, type: o.type, value: o.type === '2POR1' ? null : o.value ?? null, capCents: o.cap_cents ?? null, eligibleItems: o.eligible_items || null, excludedItems: o.excluded_items || null,
      daysMask: o.days_mask, startMin: o.start_min ?? null, endMin: o.end_min ?? null, minPeople: o.min_people || null, usageLimit: o.usage_limit, refValueCents: o.ref_value_cents ?? null, rulesText: o.rules_text || null,
    };
    if (await a.run(() => (o.id ? post(`/api/admin/offers/${o.id}/versions`, { locationIds: o.locs, content }) : post('/api/admin/offers', { partnerId: o.partner_id, locationIds: o.locs, publish: o.status === 'PUBLISHED', content })))) done();
  };
  const setStatus = async (id: string, status: string) => { if (await a.run(() => post(`/api/admin/offers/${id}/status`, { status }))) c.reload(); };

  if (editP) return (
    <form className="card form-grid" onSubmit={saveP}>
      <h2 className="h2 span">{editP.id ? 'Editar parceiro' : 'Novo parceiro'}</h2>
      <Field label="Nome fantasia"><input required value={editP.name ?? ''} onChange={e => setEditP({ ...editP, name: e.target.value })} /></Field>
      <Field label="Categoria"><select required value={editP.category_id ?? ''} onChange={e => setEditP({ ...editP, category_id: e.target.value })}><option value="">Escolha</option>{d.categories.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
      <Field label="Descrição curta"><input maxLength={300} value={editP.description ?? ''} onChange={e => setEditP({ ...editP, description: e.target.value })} /></Field>
      <Field label="Instagram" help={'@perfil, perfil ou o link do perfil. Aparece como botão "Ver no Instagram" na oferta. Vazio = sem botão.'}><input value={editP.instagram ?? ''} maxLength={80} placeholder="@seunegocio" onChange={e => setEditP({ ...editP, instagram: e.target.value })} /></Field>
      <Field label="Site"><input value={editP.site ?? ''} onChange={e => setEditP({ ...editP, site: e.target.value })} /></Field>
      <Field label="Responsável"><input value={editP.contact_name ?? ''} onChange={e => setEditP({ ...editP, contact_name: e.target.value })} /></Field>
      <Field label="Telefone do responsável"><input value={editP.contact_phone ?? ''} onChange={e => setEditP({ ...editP, contact_phone: e.target.value })} /></Field>
      <Field label="E-mail do responsável"><input type="email" value={editP.contact_email ?? ''} onChange={e => setEditP({ ...editP, contact_email: e.target.value })} /></Field>
      <Field label="Código na planilha" help="id_parceiro, para reimportações"><input value={editP.ext_ref ?? ''} onChange={e => setEditP({ ...editP, ext_ref: e.target.value })} /></Field>
      <FotoParceiro partnerId={editP.id} photoUrl={editP.photo_url} onChange={url => { setEditP({ ...editP, photo_url: url }); c.reload(); }} />
      <FotoParceiro kind="logo" partnerId={editP.id} photoUrl={editP.logo_url} onChange={url => { setEditP({ ...editP, logo_url: url }); c.reload(); }} />
      {editP.id && (
        <label className="check span"><input type="checkbox" checked={!!editP.featured} disabled={a.busy} onChange={async e => { const on = e.target.checked; if (await a.run(() => post(`/api/admin/partners/${editP.id}/featured`, { on }))) { setEditP({ ...editP, featured: on ? 1 : 0 }); c.reload(); } }} /> Destacar na faixa de logos da página de vendas (salva na hora). Use para os parceiros mais conhecidos ou com os melhores benefícios.</label>
      )}
      <label className="check"><input type="checkbox" checked={editP.active !== 0} onChange={e => setEditP({ ...editP, active: e.target.checked ? 1 : 0 })} /> Ativo</label>
      <div className="row span"><button className="btn primary" disabled={a.busy}>Salvar</button><button type="button" className="link" onClick={done}>Cancelar</button></div>
      <ErrorBox error={a.error} />
    </form>
  );
  if (editL) return (
    <form className="card form-grid" onSubmit={saveL}>
      <h2 className="h2 span">{editL.id ? 'Editar unidade' : 'Nova unidade'}</h2>
      <Field label="Cidade"><select required value={editL.city_id ?? ''} onChange={e => setEditL({ ...editL, city_id: e.target.value })}><option value="">Escolha</option>{cities.data?.cities.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
      <Field label="Nome da unidade"><input required value={editL.name ?? ''} onChange={e => setEditL({ ...editL, name: e.target.value })} /></Field>
      <Field label="Endereço"><input required value={editL.address ?? ''} onChange={e => setEditL({ ...editL, address: e.target.value })} /></Field>
      <Field label="Bairro"><input value={editL.district ?? ''} onChange={e => setEditL({ ...editL, district: e.target.value })} /></Field>
      <Field label="Telefone"><input value={editL.phone ?? ''} onChange={e => setEditL({ ...editL, phone: e.target.value })} /></Field>
      <Field label="Horário de funcionamento"><input value={editL.hours ?? ''} onChange={e => setEditL({ ...editL, hours: e.target.value })} /></Field>
      <fieldset className="span stack">
        <legend>Localização (Perto de mim e Como chegar)</legend>
        <Field label="Link do Google Maps ou coordenadas" help="No Google Maps: abra o lugar, toque em Compartilhar e cole o link. Ou cole “-20.7849, -51.7007”.">
          <input value={editL.maps_url ?? ''} onChange={e => setEditL({ ...editL, maps_url: e.target.value })} />
        </Field>
        <div className="row wrap">
          <button type="button" className="btn quiet" disabled={a.busy || !editL.maps_url} onClick={readLink}>Ler link</button>
          {editL.id && <button type="button" className="btn quiet" disabled={a.busy} onClick={suggest}>Sugerir pelo endereço</button>}
        </div>
        <div className="row wrap">
          <Field label="Latitude"><input inputMode="decimal" value={editL.lat ?? ''} onChange={e => setEditL({ ...editL, lat: e.target.value === '' ? null : Number(e.target.value.replace(',', '.')), geo_source: 'MANUAL', checked: false })} /></Field>
          <Field label="Longitude"><input inputMode="decimal" value={editL.lng ?? ''} onChange={e => setEditL({ ...editL, lng: e.target.value === '' ? null : Number(e.target.value.replace(',', '.')), geo_source: 'MANUAL', checked: false })} /></Field>
        </div>
        {editL.lat != null && editL.lng != null && <>
          <small className="muted">Origem: {GEO_SOURCE[editL.geo_source ?? 'MANUAL']}. <a href={`https://www.google.com/maps?q=${editL.lat},${editL.lng}`} target="_blank" rel="noreferrer">Abrir no Google Maps para conferir</a></small>
          <label className="check"><input type="checkbox" checked={!!editL.checked} onChange={e => setEditL({ ...editL, checked: e.target.checked })} /> Conferi: o ponto está na porta do estabelecimento</label>
        </>}
        {editL.geo_source === 'SUGESTAO' && <small className="muted">Dados de endereço © colaboradores do OpenStreetMap.</small>}
      </fieldset>
      <label className="check"><input type="checkbox" checked={editL.active !== 0} onChange={e => setEditL({ ...editL, active: e.target.checked ? 1 : 0 })} /> Ativa</label>
      <div className="row span"><button className="btn primary" disabled={a.busy}>Salvar</button><button type="button" className="link" onClick={done}>Cancelar</button></div>
      <ErrorBox error={a.error} />
    </form>
  );
  if (editO) {
    const locs = d.locations.filter(l => l.partner_id === editO.partner_id);
    return (
      <form className="card form-grid" onSubmit={saveO}>
        <h2 className="h2 span">{editO.id ? `Editar oferta (vira versão ${(editO.version ?? 0) + 1})` : 'Nova oferta'}</h2>
        {editO.id && <p className="muted span">Quem já usou continua contando no limite. Cupons abertos da versão anterior deixam de valer.</p>}
        <Field label="Título"><input required minLength={3} maxLength={80} value={editO.title ?? ''} onChange={e => setEditO({ ...editO, title: e.target.value })} /></Field>
        <Field label="Tipo"><select value={editO.type} onChange={e => setEditO({ ...editO, type: e.target.value, value: null })}><option value="2POR1">2 por 1</option><option value="PERCENTUAL">Percentual</option><option value="VALOR_FIXO">Valor fixo (R$)</option><option value="COMBO">Combo (preço R$)</option></select></Field>
        {editO.type === 'PERCENTUAL' && <Field label="Percentual"><input type="number" min={1} max={100} required value={editO.value ?? ''} onChange={e => setEditO({ ...editO, value: Number(e.target.value) || null })} /></Field>}
        {(editO.type === 'VALOR_FIXO' || editO.type === 'COMBO') && <Field label="Valor (R$)"><input required inputMode="decimal" defaultValue={reais(editO.value)} onChange={e => setEditO({ ...editO, value: cents(e.target.value) })} /></Field>}
        <Field label="Teto do desconto (R$)"><input inputMode="decimal" defaultValue={reais(editO.cap_cents)} onChange={e => setEditO({ ...editO, cap_cents: cents(e.target.value) })} /></Field>
        <Field label="Vale para"><input value={editO.eligible_items ?? ''} onChange={e => setEditO({ ...editO, eligible_items: e.target.value })} /></Field>
        <Field label="Não vale para"><input value={editO.excluded_items ?? ''} onChange={e => setEditO({ ...editO, excluded_items: e.target.value })} /></Field>
        <fieldset className="span days"><legend>Dias</legend>{DAYS.map((dn, i) => <label key={dn} className="check"><input type="checkbox" checked={!!((editO.days_mask ?? 127) & (1 << i))} onChange={e => setEditO({ ...editO, days_mask: e.target.checked ? (editO.days_mask ?? 0) | (1 << i) : (editO.days_mask ?? 127) & ~(1 << i) })} />{dn}</label>)}</fieldset>
        <Field label="Das" help="vazio = o dia todo"><input type="time" value={hhmm(editO.start_min ?? null)} onChange={e => setEditO({ ...editO, start_min: toMin(e.target.value) })} /></Field>
        <Field label="Até"><input type="time" value={hhmm(editO.end_min ?? null)} onChange={e => { const m = toMin(e.target.value); setEditO({ ...editO, end_min: m === 0 ? 1440 : m }); }} /></Field>
        <Field label="Mínimo de pessoas"><input type="number" min={1} max={50} value={editO.min_people ?? ''} onChange={e => setEditO({ ...editO, min_people: Number(e.target.value) || null })} /></Field>
        <Field label="Usos por assinante na edição"><input type="number" min={1} max={100} required value={editO.usage_limit ?? 1} onChange={e => setEditO({ ...editO, usage_limit: Number(e.target.value) })} /></Field>
        <Field label="Economia média (R$)" help="para mostrar a economia estimada"><input inputMode="decimal" defaultValue={reais(editO.ref_value_cents)} onChange={e => setEditO({ ...editO, ref_value_cents: cents(e.target.value) })} /></Field>
        <Field label="Regras e observações"><textarea maxLength={2000} rows={3} value={editO.rules_text ?? ''} onChange={e => setEditO({ ...editO, rules_text: e.target.value })} /></Field>
        <fieldset className="span"><legend>Unidades onde vale</legend>{locs.map(l => <label key={l.id} className="check"><input type="checkbox" checked={editO.locs.includes(l.id)} onChange={e => setEditO({ ...editO, locs: e.target.checked ? [...editO.locs, l.id] : editO.locs.filter(x => x !== l.id) })} />{l.name}</label>)}{!locs.length && <p className="muted">Cadastre uma unidade primeiro.</p>}</fieldset>
        {!editO.id && <label className="check"><input type="checkbox" checked={editO.status === 'PUBLISHED'} onChange={e => setEditO({ ...editO, status: e.target.checked ? 'PUBLISHED' : 'DRAFT' })} /> Publicar agora</label>}
        <div className="row span"><button className="btn primary" disabled={a.busy || !editO.locs.length || !editO.days_mask}>Salvar</button><button type="button" className="link" onClick={done}>Cancelar</button></div>
        <ErrorBox error={a.error} />
      </form>
    );
  }
  return (
    <section className="stack">
      <div className="row wrap"><h1 className="h2">Parceiros e ofertas</h1><button className="btn quiet" onClick={() => setEditP({ active: 1 })}>Novo parceiro</button></div>
      <CategoriasCupom categories={d.categories} onSaved={c.reload} />
      <div className="row wrap">
        <input className="search grow" type="search" placeholder="Buscar parceiro" value={q} onChange={e => setQ(e.target.value)} />
        <small className="muted">{partners.length} {partners.length === 1 ? 'parceiro' : 'parceiros'} · {d.offers.filter(o => o.status === 'PUBLISHED').length} {d.offers.filter(o => o.status === 'PUBLISHED').length === 1 ? 'oferta publicada' : 'ofertas publicadas'}{scope.city ? ` em ${scope.cities.find(x => x.id === scope.city)?.name ?? ''}` : ''}</small>
      </div>
      {scope.city && <p className="muted small">Parceiros com unidade nesta cidade. Parceiro ainda sem unidade aparece em todas as cidades, marcado como “sem unidade”. As ofertas são da cidade e valem para a campanha vigente dela.</p>}
      {(() => {
        const pend = d.locations.filter(l => l.active && geoState(l));
        return pend.length > 0 && (
          <div className="card row wrap">
            <span className="grow">{pend.filter(l => geoState(l) === 'sem ponto').length} unidade(s) sem ponto no mapa e {pend.filter(l => geoState(l) === 'ponto a conferir').length} a conferir. Elas ficam sem distância no “Perto de mim”.</span>
            <button className="btn quiet" disabled={a.busy} onClick={fillPending}>{a.busy ? 'Localizando…' : 'Preencher pendentes'}</button>
            {geoMsg && <small className="muted span" role="status">{geoMsg}</small>}
          </div>
        );
      })()}
      <ErrorBox error={a.error} />
      {partners.map(p => (
        <article key={p.id} className="card stack">
          <div className="row wrap"><div><b>{p.name}</b> <Badge tone="member">{p.category}</Badge> {!p.active && <Badge tone="bad">inativo</Badge>} {!d.locations.some(l => l.partner_id === p.id) && <Badge>sem unidade</Badge>}</div>
            <div className="row"><button className="link" onClick={() => setEditP(p)}>Editar</button><button className="link" onClick={() => setEditL({ partner_id: p.id, city_id: scope.city || cities.data?.cities[0]?.id, active: 1 })}>+ Unidade</button><button className="link" onClick={() => setEditO({ partner_id: p.id, type: '2POR1', days_mask: 127, usage_limit: 1, status: 'PUBLISHED', locs: d.locations.filter(l => l.partner_id === p.id).map(l => l.id) })}>+ Oferta</button></div></div>
          <small className="muted">Unidades: {d.locations.filter(l => l.partner_id === p.id).map(l => <button key={l.id} className="link" onClick={() => setEditL({ ...l, checked: !!l.geo_checked_at })}>{l.name}{l.active ? '' : ' (inativa)'}{geoState(l) ? ` (${geoState(l)})` : ''}</button>)}</small>
          {d.offers.filter(o => o.partner_id === p.id).map(o => (
            <div key={o.id} className="item">
              <div className="grow"><span>{o.title}</span><small className="muted">v{o.version} · {o.type} · {o.usage_limit} uso(s)</small></div>
              <Badge tone={o.status === 'PUBLISHED' ? 'ok' : 'neutral'}>{OFFER_STATUS[o.status]}</Badge>
              <button className="link" onClick={() => setEditO({ ...o, locs: (o.location_ids ?? '').split(',').filter(Boolean) })}>Editar</button>
              {o.status === 'PUBLISHED' ? <button className="link" onClick={() => setStatus(o.id, 'PAUSED')}>Pausar</button> : <button className="link" onClick={() => setStatus(o.id, 'PUBLISHED')}>Publicar</button>}
              {o.status !== 'ENDED' && <button className="link" onClick={() => setStatus(o.id, 'ENDED')}>Encerrar</button>}
            </div>
          ))}
        </article>
      ))}
    </section>
  );
}

// ---------- Importação ----------
const SHEETS = ['Parceiros', 'Unidades', 'Ofertas'] as const;
function cell(v: unknown): unknown {
  if (v instanceof Date) return `${String(v.getUTCHours()).padStart(2, '0')}:${String(v.getUTCMinutes()).padStart(2, '0')}`;
  return v;
}
async function parseWorkbook(file: File) {
  const { readSheet } = await import('read-excel-file/browser');
  const out: Record<string, Row[]> = {};
  for (const name of SHEETS) {
    const data = await readSheet(file, name);
    const head = (data[0] ?? []).map(h => String(h ?? '').replace(/\*/g, '').trim().toLowerCase());
    out[name] = data.slice(1).map((r, i) => {
      const o: Row = { _linha: i + 2 };
      head.forEach((h, j) => { if (h) o[h] = cell(r[j]); });
      return o;
    }).filter(o => Object.entries(o).some(([k, v]) => k !== '_linha' && v !== null && v !== undefined && String(v).trim() !== ''));
  }
  // A linha de exemplo do modelo é ignorada (marcada como fictícia).
  const fake = new Set(out.Parceiros!.filter(p => /fict[ií]cio/i.test(String(p['nome_fantasia'] ?? ''))).map(p => String(p['id_parceiro'])));
  return {
    partners: out.Parceiros!.filter(p => !fake.has(String(p['id_parceiro']))),
    locations: out.Unidades!.filter(p => !fake.has(String(p['id_parceiro']))),
    offers: out.Ofertas!.filter(p => !fake.has(String(p['id_parceiro']))),
  };
}
type ImportResult = { ok: boolean; committed: boolean; summary: { partners: { new: number; updated: number }; locations: { new: number; updated: number }; offers: { new: number; updated: number }; errors: Array<{ sheet: string; row: number; message: string }> } };
function Importar() {
  const [data, setData] = useState<Awaited<ReturnType<typeof parseWorkbook>> | null>(null);
  const [res, setRes] = useState<ImportResult | null>(null);
  const a = useAction();
  const pick = async (f: File | undefined) => {
    setRes(null); setData(null);
    if (!f) return;
    const parsed = await a.run(async () => { try { return await parseWorkbook(f); } catch { throw new Error('PLANILHA'); } });
    if (!parsed) { a.setError('Não consegui ler a planilha. Use o modelo oficial (.xlsx) com as abas Parceiros, Unidades e Ofertas.'); return; }
    setData(parsed);
    const r = await a.run(() => post<ImportResult>('/api/admin/import', { dryRun: true, ...parsed }));
    if (r) setRes(r);
  };
  const commit = async () => { const r = await a.run(() => post<ImportResult>('/api/admin/import', { dryRun: false, ...data })); if (r) setRes(r); };
  const s = res?.summary;
  return (
    <section className="stack">
      <h1 className="h2">Importar planilha</h1>
      <p className="muted">Use o modelo de importação. Primeiro mostramos uma prévia; nada é gravado até você confirmar. Reimportar a mesma planilha atualiza os registros pelo código (id_parceiro, id_unidade, id_oferta).</p>
      <input type="file" accept=".xlsx" onChange={e => void pick(e.target.files?.[0])} />
      {a.busy && <Loading label="Processando…" />}
      <ErrorBox error={a.error} />
      {s && <div className="card stack">
        <p>Parceiros: {s.partners.new} novos, {s.partners.updated} atualizados · Unidades: {s.locations.new} novas, {s.locations.updated} atualizadas · Ofertas: {s.offers.new} novas, {s.offers.updated} atualizadas</p>
        {s.errors.length > 0 && <>
          <p className="alert bad">{s.errors.length} problema(s). Corrija na planilha e envie de novo.</p>
          <table><thead><tr><th>Aba</th><th className="num">Linha</th><th>Problema</th></tr></thead><tbody>{s.errors.map((e, i) => <tr key={i}><td>{e.sheet}</td><td className="num">{e.row}</td><td>{e.message}</td></tr>)}</tbody></table>
        </>}
        {res!.committed ? <p className="alert ok">Importação gravada.</p> : res!.ok && <button className="btn primary" disabled={a.busy} onClick={commit}>Confirmar importação</button>}
      </div>}
    </section>
  );
}

// ---------- Atendentes ----------
function Operadores() {
  const scope = useEscopo();
  const ops = useLoad(() => get<{ operators: Array<{ id: string; email: string; location: string; partner: string; granted_at: number }> }>(scope.url('/api/admin/operators')), [scope.qs]);
  const cat = useLoad(() => get<{ partners: Partner[]; locations: Loc[] }>(scope.url('/api/admin/catalog')), [scope.qs]);
  const [email, setEmail] = useState('');
  const [loc, setLoc] = useState('');
  const a = useAction();
  const add = async (e: React.FormEvent) => { e.preventDefault(); if (await a.run(() => post('/api/admin/operators', { email, locationId: loc }))) { setEmail(''); ops.reload(); } };
  const pname = (id: string) => cat.data?.partners.find(p => p.id === id)?.name ?? '';
  return (
    <section className="stack">
      <h1 className="h2">Atendentes dos parceiros</h1>
      <p className="muted">O atendente entra com o próprio e-mail em <b>/#/parceiro</b> e valida os cupons da unidade.</p>
      <form className="card form-grid" onSubmit={add}>
        <Field label="E-mail do atendente"><input type="email" required value={email} onChange={e => setEmail(e.target.value)} /></Field>
        <Field label="Unidade"><select required value={loc} onChange={e => setLoc(e.target.value)}><option value="">Escolha</option>{cat.data?.locations.map(l => <option key={l.id} value={l.id}>{pname(l.partner_id)} · {l.name}</option>)}</select></Field>
        <button className="btn primary" disabled={a.busy}>Liberar</button>
      </form>
      <ErrorBox error={a.error} />
      <table><thead><tr><th>E-mail</th><th>Unidade</th><th>Desde</th><th /></tr></thead>
        <tbody>{ops.data?.operators.map(o => <tr key={o.id}><td>{o.email}</td><td>{o.partner} · {o.location}</td><td>{date(o.granted_at)}</td><td><button className="link" onClick={async () => { if (await a.run(() => del(`/api/admin/operators/${o.id}`))) ops.reload(); }}>Remover</button></td></tr>)}</tbody></table>
    </section>
  );
}

// ---------- Assinantes ----------
type UserRow = { id: string; email: string; name: string | null; created_at: number; entitlements: Array<Row & { id: string; status: string; source: string; edition: string; valid_from: number; valid_until: number; city?: string; scope?: string; courtesy_until?: number | null; offers?: Array<{ id: string; partner: string; title: string }> }>; purchases: Array<Row & { id: string; status: string; amount_cents: number; edition: string; kind: string }> };
function Assinantes() {
  const [q, setQ] = useState('');
  const [users, setUsers] = useState<UserRow[] | null>(null);
  const scope = useEscopo();
  const scoped = !!(scope.city || scope.edition);
  const [whats, setWhats] = useState<string | null>(null);
  const a = useAction();
  const search = async (e?: React.FormEvent) => { e?.preventDefault(); const r = await a.run(() => get<{ users: UserRow[] }>(scope.url(`/api/admin/users?q=${encodeURIComponent(q)}`))); if (r) setUsers(r.users); };
  // Com cidade ou campanha escolhida, a lista aparece sem precisar buscar.
  useEffect(() => { if (scoped || q.length >= 3) void search(); else setUsers(null); }, [scope.qs]);
  const setEnt = async (id: string, status: string) => {
    const reason = window.prompt('Motivo (fica na auditoria):');
    if (reason && reason.trim().length >= 3 && (await a.run(() => post(`/api/admin/entitlements/${id}/status`, { status, reason })))) void search();
  };
  return (
    <section className="stack">
      <h1 className="h2">Assinantes</h1>
      <form className="inline" onSubmit={search}><input type="search" placeholder="Buscar por e-mail" value={q} onChange={e => setQ(e.target.value)} /><button className="btn quiet" disabled={q.length < 3 && !scoped}>{q.length < 3 && scoped ? 'Listar' : 'Buscar'}</button></form>
      {scoped && users && <p className="muted small">{q.length >= 3 ? `Resultado da busca em ${scope.label}.` : `${users.length === 50 ? 'Os 50 cadastros mais recentes' : `${users.length} ${users.length === 1 ? 'pessoa' : 'pessoas'}`} com acesso ou compra em ${scope.label}.`} Para buscar em todas as cidades, limpe o filtro.</p>}
      <ErrorBox error={a.error} />
      {users?.map(u => (
        <article key={u.id} className="card stack">
          <b>{u.email}</b><small className="muted">{u.name ?? 'sem nome'} · desde {date(u.created_at)}</small>
          {u.entitlements.map(e => <div key={e.id} className="stack" style={{ gap: 8 }}>
            <div className="item"><div className="grow">{e.edition} · {e.source === 'COURTESY' ? `cortesia (${resumoCortesia(e)})` : e.source === 'GIFT' ? 'presente' : 'compra'} · até {date(e.valid_until - 1)}
              {e.source === 'COURTESY' && e.scope === 'OFFERS' && !!e.offers?.length && <><br /><small className="muted">{e.offers.map(o => `${o.partner}: ${o.title}`).join(' · ')}</small></>}</div>
              <Badge tone={e.status === 'ACTIVE' ? 'ok' : 'bad'}>{e.status === 'ACTIVE' ? 'Ativo' : e.status === 'SUSPENDED' ? 'Suspenso' : 'Revogado'}</Badge>
              {e.source === 'COURTESY' && e.status === 'ACTIVE' && <button className="link" onClick={() => setWhats(whats === e.id ? null : e.id)}>WhatsApp</button>}
              {e.status === 'ACTIVE' ? <button className="link" onClick={() => setEnt(e.id, 'SUSPENDED')}>Suspender</button> : <button className="link" onClick={() => setEnt(e.id, 'ACTIVE')}>Reativar</button>}
            </div>
            {whats === e.id && <EnviarWhatsApp share={shareFromEntitlement(u, e)} onClose={() => setWhats(null)} />}
          </div>)}
          {u.purchases.map(p => <small key={p.id} className="muted">Compra {p.edition}{p.kind === 'GIFT' ? ' (presente)' : ''} · {brl(p.amount_cents)} · {p.status}</small>)}
        </article>
      ))}
      {users && !users.length && <p className="muted">Nenhum usuário encontrado.</p>}
      <DarCortesia onDone={email => setQ(email)} />
    </section>
  );
}

// ---------- Compras ----------
function Compras() {
  const scope = useEscopo();
  const [filter, setFilter] = useState('ATTENTION');
  const l = useLoad(() => get<{ purchases: Array<Row & { id: string; status: string; amount_cents: number; email: string; edition: string; city: string; kind: string; created_at: number; cancel_requested_at: number | null; cancel_reason: string | null; review_reason: string | null }>; eventsNeedingAttention: Row[] }>(scope.url(`/api/admin/purchases${filter ? `?status=${filter}` : ''}`)), [filter, scope.qs]);
  const a = useAction();
  const verify = async (id: string) => { const r = await a.run(() => post<{ result: string }>(`/api/admin/purchases/${id}/verify`)); if (r) { a.setError(`Situação no Asaas: ${r.result}`); l.reload(); } };
  const refund = async (id: string) => {
    const reason = window.prompt('Motivo do reembolso (vai para o Asaas e para a auditoria):');
    if (reason && reason.trim().length >= 3 && (await a.run(() => post(`/api/admin/purchases/${id}/refund`, { reason })))) l.reload();
  };
  return (
    <section className="stack">
      <div className="row wrap"><h1 className="h2">Compras</h1>
        <select value={filter} onChange={e => setFilter(e.target.value)} aria-label="Filtro"><option value="ATTENTION">Precisam de atenção</option><option value="">Todas</option><option value="CONFIRMED">Confirmadas</option><option value="PENDING">Aguardando pagamento</option><option value="REFUNDED">Reembolsadas</option><option value="REVIEW">Em análise</option></select></div>
      <ErrorBox error={a.error || l.error} />
      {(l.data?.eventsNeedingAttention.length ?? 0) > 0 && <p className="alert">{l.data!.eventsNeedingAttention.length} aviso(s) do Asaas com falha de processamento. A conciliação tenta de novo sozinha.</p>}
      <table><thead><tr><th>Data</th><th>Cliente</th><th>Campanha</th><th className="num">Valor</th><th>Situação</th><th /></tr></thead>
        <tbody>{l.data?.purchases.map(p => <tr key={p.id}><td>{dateTime(p.created_at)}</td><td>{p.email}</td><td>{scope.city ? '' : `${p.city} · `}{p.edition}{p.kind === 'GIFT' ? ' (presente)' : ''}</td><td className="num">{brl(p.amount_cents)}</td>
          <td>{p.status}{p.review_reason ? ` · ${p.review_reason}` : ''}{p.cancel_requested_at ? ` · pediu cancelamento: ${p.cancel_reason ?? ''}` : ''}</td>
          <td><button className="link" onClick={() => verify(p.id)}>Conferir no Asaas</button>{['CONFIRMED', 'REVIEW'].includes(p.status) && <button className="link" onClick={() => refund(p.id)}>Reembolsar</button>}</td></tr>)}</tbody></table>
    </section>
  );
}

// ---------- Cupons de desconto ----------
function Promos() {
  const scope = useEscopo();
  const l = useLoad(() => get<{ promos: Array<Row & { id: string; code: string; kind: string; value: number; valid_from: number; valid_until: number; max_uses: number; used_count: number; active: number; edition: string | null; city: string | null }> }>(scope.url('/api/admin/promos')), [scope.qs]);
  const [f, setF] = useState({ code: '', kind: 'PERCENT', value: '', editionId: scope.edition, validFrom: '', validUntil: '', maxUses: '100' });
  useEffect(() => setF(x => ({ ...x, editionId: scope.edition })), [scope.edition]);
  const a = useAction();
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = f.kind === 'PERCENT' ? Number(f.value) : cents(f.value);
    if (await a.run(() => post('/api/admin/promos', { code: f.code, kind: f.kind, value, editionId: f.editionId || null, validFrom: f.validFrom, validUntil: f.validUntil, maxUses: Number(f.maxUses) }))) { setF({ ...f, code: '', value: '' }); l.reload(); }
  };
  return (
    <section className="stack">
      <h1 className="h2">Cupons de desconto</h1>
      <form className="card form-grid" onSubmit={create}>
        <Field label="Código"><input required pattern="[A-Za-z0-9_-]{3,32}" value={f.code} onChange={e => setF({ ...f, code: e.target.value.toUpperCase() })} /></Field>
        <Field label="Tipo"><select value={f.kind} onChange={e => setF({ ...f, kind: e.target.value })}><option value="PERCENT">Percentual</option><option value="FIXED">Valor (R$)</option></select></Field>
        <Field label={f.kind === 'PERCENT' ? 'Percentual' : 'Valor (R$)'}><input required inputMode="decimal" value={f.value} onChange={e => setF({ ...f, value: e.target.value })} /></Field>
        <Field label="Campanha"><select value={f.editionId} onChange={e => setF({ ...f, editionId: e.target.value })}><option value="">Qualquer</option>{scope.cityEditions.map(e => <option key={e.id} value={e.id}>{e.city} · {e.name}</option>)}</select></Field>
        <Field label="Válido de"><input type="date" required value={f.validFrom} onChange={e => setF({ ...f, validFrom: e.target.value })} /></Field>
        <Field label="Até"><input type="date" required value={f.validUntil} onChange={e => setF({ ...f, validUntil: e.target.value })} /></Field>
        <Field label="Limite de usos"><input type="number" min={1} required value={f.maxUses} onChange={e => setF({ ...f, maxUses: e.target.value })} /></Field>
        <button className="btn primary" disabled={a.busy}>Criar cupom</button>
      </form>
      <ErrorBox error={a.error} />
      <table><thead><tr><th>Código</th><th>Desconto</th><th>Campanha</th><th>Validade</th><th className="num">Usos</th><th /></tr></thead>
        <tbody>{l.data?.promos.map(p => <tr key={p.id}><td>{p.code} {!p.active && <Badge>inativo</Badge>}</td><td>{p.kind === 'PERCENT' ? `${p.value}%` : brl(p.value)}</td><td>{p.edition ? `${p.city} · ${p.edition}` : 'Qualquer'}</td><td>{date(p.valid_from)} a {date(p.valid_until - 1)}</td><td className="num">{p.used_count}/{p.max_uses}</td>
          <td><button className="link" onClick={async () => { if (await a.run(() => post(`/api/admin/promos/${p.id}/active`, { active: !p.active }))) l.reload(); }}>{p.active ? 'Desativar' : 'Ativar'}</button></td></tr>)}</tbody></table>
    </section>
  );
}

// ---------- Resgates ----------
function Resgates() {
  const scope = useEscopo();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const l = useLoad(() => get<{ redemptions: Array<{ id: string; receipt_code: string; created_at: number; reversed_at: number | null; reversal_reason: string | null; email: string; location: string; partner: string; title: string; edition: string }> }>(scope.url(`/api/admin/redemptions${query ? `?q=${encodeURIComponent(query)}` : ''}`)), [query, scope.qs]);
  const a = useAction();
  const reverse = async (id: string) => {
    const reason = window.prompt('Motivo do estorno (mín. 5 letras). O cliente poderá usar o benefício de novo:');
    if (reason && reason.trim().length >= 5 && (await a.run(() => post(`/api/admin/redemptions/${id}/reverse`, { reason })))) l.reload();
  };
  return (
    <section className="stack">
      <h1 className="h2">Resgates</h1>
      <form className="inline" onSubmit={e => { e.preventDefault(); setQuery(q); }}><input type="search" placeholder="Comprovante ou e-mail" value={q} onChange={e => setQ(e.target.value)} /><button className="btn quiet">Buscar</button></form>
      <ErrorBox error={a.error || l.error} />
      <table><thead><tr><th>Quando</th><th>Cliente</th><th>Benefício</th><th>Local</th><th>Campanha</th><th>Comprovante</th><th /></tr></thead>
        <tbody>{l.data?.redemptions.map(r => <tr key={r.id}><td>{dateTime(r.created_at)}</td><td>{r.email}</td><td>{r.title}</td><td>{r.partner} · {r.location}</td><td>{r.edition}</td><td>{r.receipt_code}</td>
          <td>{r.reversed_at ? <Badge tone="bad" >Estornado</Badge> : <button className="link" onClick={() => reverse(r.id)}>Estornar</button>}</td></tr>)}</tbody></table>
    </section>
  );
}

function Auditoria() {
  const l = useLoad(() => get<{ events: Array<{ id: string; at: number; actor: string | null; action: string; entity: string; entity_id: string | null; data_json: string | null }> }>('/api/admin/audit'));
  return (
    <section className="stack">
      <h1 className="h2">Auditoria</h1>
      <p className="muted">Registro permanente das ações. Não pode ser editado nem apagado.</p>
      <ErrorBox error={l.error} />
      <table><thead><tr><th>Quando</th><th>Quem</th><th>Ação</th><th>Objeto</th></tr></thead>
        <tbody>{l.data?.events.map(e => <tr key={e.id}><td>{dateTime(e.at)}</td><td>{e.actor ?? 'sistema'}</td><td>{e.action}</td><td title={e.data_json ?? ''}>{e.entity} {e.entity_id ?? ''}</td></tr>)}</tbody></table>
    </section>
  );
}

// ---------- Notificações, selo Nova e sugestões (DEC-044, 045, 047) ----------
type Eng = {
  settings: { newOfferDays: number; pushNewOffer: boolean; pushExpiry: boolean };
  push: { devices: number; users: number; activeUsers: number; pending: number };
  suggestions: Array<{ city_id: string; city: string; normalized: string; name: string; n: number; last_at: number; notes: string | null }>;
};
function Engajamento() {
  const scope = useEscopo();
  const l = useLoad(() => get<Eng>(`/api/admin/engagement${scope.city ? `?city=${encodeURIComponent(scope.city)}` : ''}`), [scope.city]);
  const cities = { data: { cities: scope.cities } };
  const [cfg, setCfg] = useState<Eng['settings'] | null>(null);
  const [msg, setMsg] = useState({ cityId: '', title: '', body: '' });
  const [sent, setSent] = useState<string | null>(null);
  const a = useAction();
  useEffect(() => { if (l.data && !cfg) setCfg(l.data.settings); }, [l.data]);
  const city = msg.cityId || scope.city || cities.data?.cities[0]?.id || '';
  const saveCfg = async (e: React.FormEvent) => { e.preventDefault(); if (await a.run(() => post('/api/admin/settings/engagement', cfg))) l.reload(); };
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!window.confirm(`Enviar "${msg.title}" para os assinantes ativos com notificações ligadas?`)) return;
    const r = await a.run(() => post<{ queued: number }>('/api/admin/push/send', { cityId: city, title: msg.title, body: msg.body }));
    if (r) { setSent(`Enviado para ${r.queued} ${r.queued === 1 ? 'aparelho' : 'aparelhos'}. A entrega acontece nos próximos minutos.`); setMsg({ cityId: msg.cityId, title: '', body: '' }); l.reload(); }
  };
  const archive = async (s: Eng['suggestions'][number]) => { if (await a.run(() => post('/api/admin/suggestions/archive', { cityId: s.city_id, normalized: s.normalized }))) l.reload(); };
  const p = l.data?.push;
  return (
    <section className="stack">
      <h1 className="h2">Notificações e sugestões</h1>
      <ErrorBox error={l.error ?? a.error} />
      {l.loading && !l.data && <Loading />}
      {p && <p className="muted">{p.devices} {p.devices === 1 ? 'aparelho inscrito' : 'aparelhos inscritos'} ({p.activeUsers} {p.activeUsers === 1 ? 'assinante ativo' : 'assinantes ativos'}){p.pending ? ` · ${p.pending} na fila de envio` : ''}. Notificação é gratuita: usa o serviço do próprio navegador.</p>}
      {cfg && (
        <form className="card stack narrow" onSubmit={saveCfg}>
          <h2 className="h3">Parâmetros</h2>
          <Field label='Selo "Nova" por quantos dias' help="Conta a partir da primeira publicação da oferta, só depois do início da edição. 0 desliga o selo.">
            <input type="number" min={0} max={90} value={cfg.newOfferDays} onChange={e => setCfg({ ...cfg, newOfferDays: Math.max(0, Math.min(90, Number(e.target.value) || 0)) })} />
          </Field>
          <label className="check"><input type="checkbox" checked={cfg.pushNewOffer} onChange={e => setCfg({ ...cfg, pushNewOffer: e.target.checked })} /> Avisar por notificação quando uma oferta for publicada pela primeira vez</label>
          <label className="check"><input type="checkbox" checked={cfg.pushExpiry} onChange={e => setCfg({ ...cfg, pushExpiry: e.target.checked })} /> Avisar por notificação 15 dias antes do fim do acesso (além do e-mail)</label>
          <button className="btn primary" disabled={a.busy}>Salvar parâmetros</button>
        </form>
      )}
      <form className="card stack narrow" onSubmit={send}>
        <h2 className="h3">Enviar aviso</h2>
        <p className="muted">Vai para os assinantes ativos da cidade que ligaram as notificações. Use com moderação.</p>
        {(cities.data?.cities.length ?? 0) > 1 && <Field label="Cidade"><select value={city} onChange={e => setMsg({ ...msg, cityId: e.target.value })}>{cities.data!.cities.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
        <Field label="Título" help={`${msg.title.length}/60`}><input maxLength={60} value={msg.title} placeholder="Ex.: Feriado com rolê garantido" onChange={e => setMsg({ ...msg, title: e.target.value })} /></Field>
        <Field label="Texto" help={`${msg.body.length}/180`}><input maxLength={180} value={msg.body} placeholder="Ex.: Veja quem abre amanhã e já separa seus cupons." onChange={e => setMsg({ ...msg, body: e.target.value })} /></Field>
        <button className="btn primary" disabled={!city || msg.title.trim().length < 3 || msg.body.trim().length < 3 || a.busy}>Enviar aviso</button>
        {sent && <p role="status">{sent}</p>}
      </form>
      <h2 className="h3">Lugares sugeridos pelos clientes</h2>
      <p className="muted">Pedidos iguais são agrupados pelo nome. Arquive quando já tiver tratado.</p>
      {l.data && !l.data.suggestions.length && <p className="muted">Nenhuma sugestão por enquanto.</p>}
      {!!l.data?.suggestions.length && (
        <table><thead><tr><th>Lugar</th><th>Pedidos</th><th>Comentários</th><th>Último</th><th /></tr></thead>
          <tbody>{l.data.suggestions.map(s => (
            <tr key={s.city_id + s.normalized}><td>{s.name}{(cities.data?.cities.length ?? 0) > 1 ? ` · ${s.city}` : ''}</td><td><Badge>{s.n}</Badge></td><td>{s.notes ?? ''}</td><td>{date(s.last_at)}</td>
              <td><button className="link" onClick={() => archive(s)}>Arquivar</button></td></tr>
          ))}</tbody></table>
      )}
    </section>
  );
}

function Config() {
  const cfg = useLoad(() => get<{ termsVersion: string }>('/api/public/config'));
  const [v, setV] = useState('');
  const a = useAction();
  const save = async (e: React.FormEvent) => { e.preventDefault(); if (await a.run(() => post('/api/admin/settings/terms', { version: v }))) { cfg.reload(); setV(''); } };
  const back = useMemo(() => () => go('/admin'), []);
  return (
    <section className="stack">
      <h1 className="h2">Configurações</h1>
      <form className="card stack narrow" onSubmit={save}>
        <p>Versão atual dos termos: <b>{cfg.data?.termsVersion}</b></p>
        <p className="muted">Ao publicar uma nova versão dos termos, todos precisam aceitar de novo no próximo acesso.</p>
        <Field label="Nova versão" help="ex.: 2027-01"><input pattern="[a-z0-9.\-]{3,40}" value={v} onChange={e => setV(e.target.value)} /></Field>
        <button className="btn primary" disabled={!v || a.busy}>Publicar nova versão</button>
        <button type="button" className="link" onClick={back}>Voltar</button>
        <ErrorBox error={a.error} />
      </form>
    </section>
  );
}

import { z } from 'zod';
import type { Env } from '../lib/env';
import { body, fail, json } from '../lib/http';
import { type Auth, requireAdmin, upsertUserByEmail } from '../lib/auth';
import { audit, auditStmt } from '../lib/audit';
import { newId, now } from '../lib/util';
import { requestRefund, verifyPurchase } from '../lib/billing';
import { reverseRedemption } from '../lib/redeem';
import { localDateToEpoch, epochToLocalDate, parseDays, parseTime } from '../../shared/schedule';
import { parseBRL } from '../../shared/money';
import { OFFER_TYPES } from '../../shared/offers';
import { isShortMapsLink, isValidLatLng, parseCoordinates, parseRadiusOptions } from '../../shared/geo';
import { resolveMapsLink, suggestFromAddress } from '../lib/geo';
import { computeMetrics } from '../lib/metrics';
import { catalogoVisualRoute } from './catalogo-visual';
import { adminSatisfaction, setSatisfactionSettings } from './economia';
import { archiveSuggestion, getEngagement, pushFirstPublished, sendCityPush, setEngagementSettings } from './admin-engajamento';
import { repasseRoute } from './repasse';
import { adminInfraRoute } from './admin-infra';
import * as CL from './admin-clientes';
import { exportWaitlist, getSaleSettings, notifyWaitlist, setSaleSettings } from './venda';
import { deletePartnerLead, exportPartnerLeads, listPartnerLeads, setPartnerLeadStatus } from './parceria';
import { instagramHandle } from '../../shared/instagram';

type Ctx = { env: Env; request: Request; auth: Auth; url: URL };
const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const addDay = (d: string) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };

async function chunkedBatch(db: D1Database, stmts: D1PreparedStatement[], size = 50) {
  for (let i = 0; i < stmts.length; i += size) await db.batch(stmts.slice(i, i + size));
}
async function cityTz(env: Env, cityId: string) {
  const c = await env.DB.prepare('SELECT timezone FROM cities WHERE id=?').bind(cityId).first<{ timezone: string }>();
  if (!c) fail(404, 'CITY_NOT_FOUND');
  return c!.timezone;
}

/**
 * Filtro global do painel Tooru: cidade e campanha (edição). A edição manda: quando vem, a cidade é a dela.
 * Sem filtro = todas as cidades. Telas que não dependem de cidade ignoram os parâmetros.
 */
export type Scope = { cityId: string | null; editionId: string | null };
export async function scopeOf(env: Env, url: URL): Promise<Scope> {
  const param = (k: string) => { const v = (url.searchParams.get(k) ?? '').trim(); if (v.length > 64) fail(422, 'SCOPE_INVALID'); return v || null; };
  const editionId = param('edition');
  let cityId = param('city');
  if (editionId) {
    const e = await env.DB.prepare('SELECT city_id FROM editions WHERE id=?').bind(editionId).first<{ city_id: string }>();
    if (!e) fail(404, 'EDITION_NOT_FOUND');
    cityId = e!.city_id;
  }
  return { cityId, editionId };
}

// ---------- Cidades e edições ----------
const CityInput = z.object({ slug: z.string().regex(/^[a-z0-9-]{2,60}$/), name: z.string().trim().min(2).max(80), uf: z.string().length(2).toUpperCase(), timezone: z.string().min(3).max(64), active: z.boolean().default(true) });
async function listCities({ env }: Ctx) {
  return json({ cities: (await env.DB.prepare('SELECT * FROM cities ORDER BY name').all()).results });
}
async function saveCity({ env, request, auth }: Ctx, id?: string) {
  const i = await body(request, CityInput);
  try { new Intl.DateTimeFormat('en-US', { timeZone: i.timezone }); } catch { fail(422, 'TIMEZONE_INVALID'); }
  const cid = id ?? newId('cty');
  if (id) await env.DB.prepare('UPDATE cities SET slug=?,name=?,uf=?,timezone=?,active=? WHERE id=?').bind(i.slug, i.name, i.uf, i.timezone, i.active ? 1 : 0, id).run();
  else await env.DB.prepare('INSERT INTO cities(id,slug,name,uf,timezone,active,created_at) VALUES(?,?,?,?,?,?,?)').bind(cid, i.slug, i.name, i.uf, i.timezone, i.active ? 1 : 0, now()).run();
  await audit(env.DB, auth.user.id, id ? 'CITY_UPDATED' : 'CITY_CREATED', 'city', cid, i);
  return json({ id: cid });
}

const EditionInput = z.object({
  cityId: z.string(), name: z.string().trim().min(2).max(80),
  saleStart: DateStr, saleEnd: DateStr, validFrom: DateStr, validUntil: DateStr,
  priceCents: z.number().int().min(500).max(10000000), maxInstallments: z.number().int().min(1).max(21),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']),
});
async function listEditions({ env }: Ctx) {
  const rows = await env.DB.prepare(`SELECT e.*,c.name city,c.timezone FROM editions e JOIN cities c ON c.id=e.city_id ORDER BY e.valid_from DESC`).all<Record<string, unknown> & { timezone: string; sale_starts_at: number; sale_ends_at: number; valid_from: number; valid_until: number }>();
  return json({
    editions: rows.results.map(e => ({
      ...e,
      saleStart: epochToLocalDate(e.sale_starts_at, e.timezone), saleEnd: epochToLocalDate(e.sale_ends_at - 1, e.timezone),
      validFrom: epochToLocalDate(e.valid_from, e.timezone), validUntil: epochToLocalDate(e.valid_until - 1, e.timezone),
    })),
  });
}
/** Datas são dias locais da cidade, inclusivos: fim = meia-noite do dia seguinte. */
async function saveEdition({ env, request, auth }: Ctx, id?: string) {
  const i = await body(request, EditionInput);
  const tz = await cityTz(env, i.cityId);
  const t = (d: string) => localDateToEpoch(d, tz)!;
  const v = { saleStart: t(i.saleStart), saleEnd: t(addDay(i.saleEnd)), validFrom: t(i.validFrom), validUntil: t(addDay(i.validUntil)) };
  if (v.saleStart >= v.saleEnd || v.validFrom >= v.validUntil || v.saleEnd > v.validUntil) fail(422, 'DATES_INVALID');
  const eid = id ?? newId('edi');
  if (id) {
    // Mudança de preço vale só para compras novas (a compra guarda o próprio valor). Direitos existentes acompanham as novas datas.
    await env.DB.batch([
      env.DB.prepare('UPDATE editions SET name=?,sale_starts_at=?,sale_ends_at=?,valid_from=?,valid_until=?,price_cents=?,max_installments=?,status=?,updated_at=? WHERE id=? AND city_id=?')
        .bind(i.name, v.saleStart, v.saleEnd, v.validFrom, v.validUntil, i.priceCents, i.maxInstallments, i.status, now(), id, i.cityId),
      env.DB.prepare("UPDATE entitlements SET valid_from=?,valid_until=?,updated_at=? WHERE edition_id=?").bind(v.validFrom, v.validUntil, now(), id),
      auditStmt(env.DB, auth.user.id, 'EDITION_UPDATED', 'edition', id, i),
    ]);
  } else {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO editions(id,city_id,name,sale_starts_at,sale_ends_at,valid_from,valid_until,price_cents,max_installments,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(eid, i.cityId, i.name, v.saleStart, v.saleEnd, v.validFrom, v.validUntil, i.priceCents, i.maxInstallments, i.status, now(), now()),
      auditStmt(env.DB, auth.user.id, 'EDITION_CREATED', 'edition', eid, i),
    ]);
  }
  return json({ id: eid });
}

// ---------- Parceiros, unidades e ofertas ----------
async function listCatalog({ env, url }: Ctx) {
  // Parceiro não tem cidade própria: aparece na cidade onde tem unidade. Parceiro ainda sem unidade aparece em todas (para não sumir do painel).
  const { cityId } = await scopeOf(env, url);
  const partners = await env.DB.prepare(`SELECT p.*,c.name category FROM partners p JOIN categories c ON c.id=p.category_id
    ${cityId ? 'WHERE EXISTS (SELECT 1 FROM locations l WHERE l.partner_id=p.id AND l.city_id=?) OR NOT EXISTS (SELECT 1 FROM locations l WHERE l.partner_id=p.id)' : ''} ORDER BY p.name`)
    .bind(...(cityId ? [cityId] : [])).all();
  const locations = await env.DB.prepare(`SELECT * FROM locations ${cityId ? 'WHERE city_id=?' : ''} ORDER BY name`).bind(...(cityId ? [cityId] : [])).all();
  const offers = await env.DB.prepare(
    `SELECT o.id,o.partner_id,o.city_id,o.status,o.ext_ref,o.replaced_by_offer_id,v.version,v.title,v.type,v.value,v.cap_cents,v.eligible_items,v.excluded_items,v.days_mask,v.start_min,v.end_min,v.min_people,v.usage_limit,v.ref_value_cents,v.rules_text,
      (SELECT group_concat(location_id) FROM offer_locations WHERE offer_id=o.id) location_ids
     FROM offers o JOIN offer_versions v ON v.id=o.current_version_id ${cityId ? 'WHERE o.city_id=?' : ''} ORDER BY v.title`)
    .bind(...(cityId ? [cityId] : [])).all();
  const categories = await env.DB.prepare('SELECT * FROM categories ORDER BY sort').all();
  return json({ partners: partners.results, locations: locations.results, offers: offers.results, categories: categories.results });
}

const PartnerInput = z.object({
  name: z.string().trim().min(2).max(120), categoryId: z.string(), description: z.string().trim().max(300).nullable().optional(),
  instagram: z.string().trim().max(80).nullable().optional(), site: z.string().trim().max(200).nullable().optional(),
  contactName: z.string().trim().max(120).nullable().optional(), contactPhone: z.string().trim().max(40).nullable().optional(), contactEmail: z.string().trim().max(254).nullable().optional(),
  active: z.boolean().default(true), extRef: z.string().trim().max(40).nullable().optional(),
});
async function savePartner({ env, request, auth }: Ctx, id?: string) {
  const i = await body(request, PartnerInput);
  const pid = id ?? newId('ptn');
  // DEC-064: aceita @perfil, perfil ou o link; grava só o nome do perfil.
  const ig = i.instagram ? instagramHandle(i.instagram) : null;
  if (i.instagram && !ig) fail(400, 'INSTAGRAM_INVALID');
  const vals = [i.name, i.categoryId, i.description ?? null, ig, i.site ?? null, i.contactName ?? null, i.contactPhone ?? null, i.contactEmail ?? null, i.active ? 1 : 0, i.extRef || null];
  if (id) await env.DB.prepare('UPDATE partners SET name=?,category_id=?,description=?,instagram=?,site=?,contact_name=?,contact_phone=?,contact_email=?,active=?,ext_ref=?,updated_at=? WHERE id=?').bind(...vals, now(), id).run();
  else await env.DB.prepare('INSERT INTO partners(name,category_id,description,instagram,site,contact_name,contact_phone,contact_email,active,ext_ref,id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(...vals, pid, now(), now()).run();
  await audit(env.DB, auth.user.id, id ? 'PARTNER_UPDATED' : 'PARTNER_CREATED', 'partner', pid);
  return json({ id: pid });
}

const LocationInput = z.object({
  partnerId: z.string(), cityId: z.string(), name: z.string().trim().min(1).max(120), address: z.string().trim().min(3).max(200),
  district: z.string().trim().max(80).nullable().optional(), phone: z.string().trim().max(40).nullable().optional(), hours: z.string().trim().max(120).nullable().optional(),
  active: z.boolean().default(true), extRef: z.string().trim().max(40).nullable().optional(),
  // Localização (DEC-039). Campos ausentes = manter o que já está gravado.
  geo: z.object({
    lat: z.number().min(-90).max(90).nullable(), lng: z.number().min(-180).max(180).nullable(),
    source: z.enum(['LINK', 'MANUAL', 'SUGESTAO']).nullable().optional(), mapsUrl: z.string().trim().max(2000).nullable().optional(), checked: z.boolean().default(false),
  }).optional(),
});
async function saveLocation({ env, request, auth }: Ctx, id?: string) {
  const i = await body(request, LocationInput);
  const lid = id ?? newId('loc');
  const vals = [i.partnerId, i.cityId, i.name, i.address, i.district ?? null, i.phone ?? null, i.hours ?? null, i.active ? 1 : 0, i.extRef || null];
  const stmts = [id
    ? env.DB.prepare('UPDATE locations SET partner_id=?,city_id=?,name=?,address=?,district=?,phone=?,hours=?,active=?,ext_ref=?,updated_at=? WHERE id=?').bind(...vals, now(), id)
    : env.DB.prepare('INSERT INTO locations(partner_id,city_id,name,address,district,phone,hours,active,ext_ref,id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(...vals, lid, now(), now())];
  if (i.geo) stmts.push(await geoUpdateStmt(env, lid, i.geo));
  stmts.push(auditStmt(env.DB, auth.user.id, id ? 'LOCATION_UPDATED' : 'LOCATION_CREATED', 'location', lid, i.geo ? { geo: i.geo } : undefined));
  await env.DB.batch(stmts);
  return json({ id: lid });
}

// ---------- Localização das unidades (DEC-035..039) ----------
type GeoIn = { lat: number | null; lng: number | null; source?: 'LINK' | 'MANUAL' | 'SUGESTAO' | null; mapsUrl?: string | null; checked: boolean };
async function geoUpdateStmt(env: Env, locationId: string, g: GeoIn) {
  let p = g.lat !== null && g.lng !== null ? { lat: g.lat, lng: g.lng } : null;
  let source = g.source ?? null;
  if (!p && g.mapsUrl) { p = await resolveMapsLink(g.mapsUrl); if (p) source = 'LINK'; }
  if (p && !isValidLatLng(p)) fail(422, 'GEO_INVALID');
  if (p && !source) source = 'MANUAL';
  return env.DB.prepare('UPDATE locations SET lat=?,lng=?,geo_source=?,maps_url=?,geo_checked_at=?,updated_at=? WHERE id=?')
    .bind(p?.lat ?? null, p?.lng ?? null, p ? source : null, g.mapsUrl || null, p && g.checked ? now() : null, now(), locationId);
}

/** Converte link do Google Maps (longo ou curto) ou "lat, lng" em coordenadas, sem gravar. */
async function geoResolve({ request }: Ctx) {
  const i = await body(request, z.object({ mapsUrl: z.string().trim().min(3).max(2000) }));
  const p = await resolveMapsLink(i.mapsUrl);
  if (!p) fail(422, 'GEO_LINK_NOT_RECOGNIZED');
  return json({ ...p!, source: 'LINK' });
}

async function locationForGeo(env: Env, id: string) {
  const l = await env.DB.prepare('SELECT l.id,l.address,l.district,c.name city,c.uf FROM locations l JOIN cities c ON c.id=l.city_id WHERE l.id=?').bind(id)
    .first<{ id: string; address: string; district: string | null; city: string; uf: string }>();
  if (!l) fail(404, 'NOT_FOUND');
  return l!;
}

/** Sugestão pelo endereço (OpenStreetMap), sem gravar: o admin confere e salva. */
async function geoSuggest({ env, auth }: Ctx, id: string) {
  const l = await locationForGeo(env, id);
  const p = await suggestFromAddress(env.DB, l);
  await audit(env.DB, auth.user.id, 'LOCATION_GEO_SUGGESTED', 'location', id, { found: !!p });
  if (!p) fail(422, 'GEO_ADDRESS_NOT_FOUND');
  return json({ ...p!, source: 'SUGESTAO' });
}

/** Admin confere o ponto gravado (sai da lista de pendentes). */
async function geoConfirm({ env, auth }: Ctx, id: string) {
  const r = await env.DB.prepare('UPDATE locations SET geo_checked_at=?,updated_at=? WHERE id=? AND lat IS NOT NULL AND lng IS NOT NULL').bind(now(), now(), id).run();
  if (!r.meta.changes) fail(409, 'GEO_MISSING');
  await audit(env.DB, auth.user.id, 'LOCATION_GEO_CHECKED', 'location', id);
  return json({ ok: true });
}

/**
 * Preenche pendências em lote, para depois da importação: resolve links curtos do Google Maps e,
 * onde não houver link, sugere pelo endereço (1 por segundo, máximo 8 por chamada). Nada fica conferido:
 * tudo aparece como pendente para o admin confirmar.
 */
async function geoFillPending({ env, auth }: Ctx) {
  const links = (await env.DB.prepare("SELECT id,maps_url FROM locations WHERE lat IS NULL AND maps_url IS NOT NULL AND active=1 LIMIT 20").all<{ id: string; maps_url: string }>()).results;
  const done: Array<{ id: string; source: string; found: boolean }> = [];
  const stmts: D1PreparedStatement[] = [];
  for (const l of links) {
    const p = await resolveMapsLink(l.maps_url).catch(() => null);
    done.push({ id: l.id, source: 'LINK', found: !!p });
    if (p) stmts.push(env.DB.prepare("UPDATE locations SET lat=?,lng=?,geo_source='LINK',geo_checked_at=NULL,updated_at=? WHERE id=?").bind(p.lat, p.lng, now(), l.id));
  }
  const noLink = (await env.DB.prepare(
    `SELECT l.id,l.address,l.district,c.name city,c.uf FROM locations l JOIN cities c ON c.id=l.city_id
     WHERE l.lat IS NULL AND l.maps_url IS NULL AND l.active=1 AND NOT EXISTS (SELECT 1 FROM audit_events a WHERE a.entity='location' AND a.entity_id=l.id AND a.action='LOCATION_GEO_SUGGEST_FAILED')
     LIMIT 8`).all<{ id: string; address: string; district: string | null; city: string; uf: string }>()).results;
  for (const [n, l] of noLink.entries()) {
    if (n > 0) await new Promise(r => setTimeout(r, 1100));
    let p: { lat: number; lng: number } | null;
    try { p = await suggestFromAddress(env.DB, l); } catch { continue; } // limite/instabilidade: tenta de novo na próxima chamada
    done.push({ id: l.id, source: 'SUGESTAO', found: !!p });
    stmts.push(p
      ? env.DB.prepare("UPDATE locations SET lat=?,lng=?,geo_source='SUGESTAO',geo_checked_at=NULL,updated_at=? WHERE id=?").bind(p.lat, p.lng, now(), l.id)
      : auditStmt(env.DB, auth.user.id, 'LOCATION_GEO_SUGGEST_FAILED', 'location', l.id));
  }
  stmts.push(auditStmt(env.DB, auth.user.id, 'LOCATION_GEO_FILL', 'location', null, { total: done.length, found: done.filter(d => d.found).length }));
  await env.DB.batch(stmts);
  const pending = await env.DB.prepare('SELECT COUNT(*) n FROM locations WHERE active=1 AND (lat IS NULL OR geo_checked_at IS NULL)').first<{ n: number }>();
  return json({ processed: done, pendingToCheck: pending?.n ?? 0 });
}

async function setGeoSettings({ env, request, auth }: Ctx) {
  const i = await body(request, z.object({ radiusKm: z.array(z.number().positive().max(100)).min(1).max(4) }));
  const value = parseRadiusOptions(i.radiusKm.join(',')).join(',');
  await env.DB.batch([
    env.DB.prepare("INSERT INTO settings(key,value,updated_at) VALUES('geo_radius_km',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(value, now()),
    auditStmt(env.DB, auth.user.id, 'GEO_SETTINGS', 'settings', 'geo_radius_km', { value }),
  ]);
  return json({ radiusKm: value.split(',').map(Number) });
}

const OfferContent = z.object({
  title: z.string().trim().min(3).max(80), type: z.enum(OFFER_TYPES), value: z.number().int().positive().nullable(), capCents: z.number().int().positive().nullable(),
  eligibleItems: z.string().trim().max(500).nullable(), excludedItems: z.string().trim().max(500).nullable(),
  daysMask: z.number().int().min(1).max(127), startMin: z.number().int().min(0).max(1439).nullable(), endMin: z.number().int().min(1).max(1440).nullable(),
  minPeople: z.number().int().min(1).max(50).nullable(), usageLimit: z.number().int().min(1).max(100), refValueCents: z.number().int().min(0).nullable(),
  rulesText: z.string().trim().max(2000).nullable(),
}).superRefine((o, ctx) => {
  if (o.type === '2POR1' && o.value !== null) ctx.addIssue({ code: 'custom', message: '2POR1 não tem valor', path: ['value'] });
  if (o.type !== '2POR1' && !o.value) ctx.addIssue({ code: 'custom', message: 'valor obrigatório', path: ['value'] });
  if (o.type === 'PERCENTUAL' && (o.value ?? 0) > 100) ctx.addIssue({ code: 'custom', message: 'percentual até 100', path: ['value'] });
  if ((o.startMin === null) !== (o.endMin === null)) ctx.addIssue({ code: 'custom', message: 'informe início e fim', path: ['startMin'] });
});
type OfferContentT = z.infer<typeof OfferContent>;
function versionStmt(db: D1Database, vid: string, offerId: string, version: number, c: OfferContentT, by: string) {
  return db.prepare(`INSERT INTO offer_versions(id,offer_id,version,title,type,value,cap_cents,eligible_items,excluded_items,days_mask,start_min,end_min,min_people,usage_limit,ref_value_cents,rules_text,created_by,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(vid, offerId, version, c.title, c.type, c.value, c.capCents, c.eligibleItems, c.excludedItems, c.daysMask, c.startMin, c.endMin, c.minPeople, c.usageLimit, c.refValueCents, c.rulesText, by, now());
}
async function locationsCity(env: Env, partnerId: string, locationIds: string[]): Promise<string> {
  if (!locationIds.length) fail(422, 'LOCATIONS_REQUIRED');
  const rows = await env.DB.prepare(`SELECT city_id,partner_id FROM locations WHERE id IN (${locationIds.map(() => '?').join(',')})`).bind(...locationIds).all<{ city_id: string; partner_id: string }>();
  if (rows.results.length !== locationIds.length || rows.results.some(r => r.partner_id !== partnerId)) fail(422, 'LOCATIONS_INVALID');
  const cities = new Set(rows.results.map(r => r.city_id));
  if (cities.size !== 1) fail(422, 'LOCATIONS_MULTIPLE_CITIES');
  return [...cities][0];
}
async function createOffer({ env, request, auth }: Ctx) {
  const i = await body(request, z.object({ partnerId: z.string(), locationIds: z.array(z.string()).min(1).max(50), publish: z.boolean(), content: OfferContent, extRef: z.string().trim().max(40).nullable().optional() }));
  const cityId = await locationsCity(env, i.partnerId, i.locationIds);
  const oid = newId('ofr'), vid = newId('ofv'), t0 = now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO offers(id,partner_id,city_id,ext_ref,status,current_version_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').bind(oid, i.partnerId, cityId, i.extRef || null, i.publish ? 'PUBLISHED' : 'DRAFT', vid, now(), now()),
    versionStmt(env.DB, vid, oid, 1, i.content, auth.user.id),
    ...i.locationIds.map(l => env.DB.prepare('INSERT INTO offer_locations(offer_id,location_id) VALUES(?,?)').bind(oid, l)),
    auditStmt(env.DB, auth.user.id, 'OFFER_CREATED', 'offer', oid, { publish: i.publish }),
  ]);
  if (i.publish) await pushFirstPublished(env, t0);
  return json({ id: oid });
}
/** Editar oferta = nova versão imutável. O limite de uso pertence à família, então nada é "resetado". */
async function newOfferVersion({ env, request, auth }: Ctx, offerId: string) {
  const i = await body(request, z.object({ locationIds: z.array(z.string()).min(1).max(50), content: OfferContent }));
  const o = await env.DB.prepare('SELECT partner_id,city_id,(SELECT max(version) FROM offer_versions WHERE offer_id=offers.id) v FROM offers WHERE id=?').bind(offerId).first<{ partner_id: string; city_id: string; v: number }>();
  if (!o) fail(404, 'NOT_FOUND');
  const cityId = await locationsCity(env, o!.partner_id, i.locationIds);
  if (cityId !== o!.city_id) fail(422, 'LOCATIONS_MULTIPLE_CITIES');
  const vid = newId('ofv');
  await env.DB.batch([
    versionStmt(env.DB, vid, offerId, o!.v + 1, i.content, auth.user.id),
    env.DB.prepare('UPDATE offers SET current_version_id=?,updated_at=? WHERE id=?').bind(vid, now(), offerId),
    env.DB.prepare('DELETE FROM offer_locations WHERE offer_id=?').bind(offerId),
    ...i.locationIds.map(l => env.DB.prepare('INSERT INTO offer_locations(offer_id,location_id) VALUES(?,?)').bind(offerId, l)),
    // Códigos abertos da versão anterior deixam de valer.
    env.DB.prepare("UPDATE redemption_challenges SET status='INVALIDATED' WHERE offer_id=? AND status='ISSUED'").bind(offerId),
    auditStmt(env.DB, auth.user.id, 'OFFER_VERSIONED', 'offer', offerId, { version: o!.v + 1 }),
  ]);
  return json({ id: offerId, version: o!.v + 1 });
}
async function setOfferStatus({ env, request, auth }: Ctx, offerId: string) {
  const i = await body(request, z.object({ status: z.enum(['DRAFT', 'PUBLISHED', 'PAUSED', 'ENDED']), replacedByOfferId: z.string().nullable().optional() }));
  const t0 = now();
  const stmts = [
    env.DB.prepare('UPDATE offers SET status=?,replaced_by_offer_id=coalesce(?,replaced_by_offer_id),updated_at=? WHERE id=?').bind(i.status, i.replacedByOfferId ?? null, now(), offerId),
    auditStmt(env.DB, auth.user.id, 'OFFER_STATUS', 'offer', offerId, i),
  ];
  if (i.status !== 'PUBLISHED') stmts.push(env.DB.prepare("UPDATE redemption_challenges SET status='INVALIDATED' WHERE offer_id=? AND status='ISSUED'").bind(offerId));
  await env.DB.batch(stmts);
  if (i.status === 'PUBLISHED') await pushFirstPublished(env, t0);
  return json({ ok: true });
}

// ---------- Importação da planilha (DEC-032) ----------
const Cell = z.union([z.string(), z.number(), z.boolean(), z.null()]).optional();
const Row = z.record(z.string(), Cell);
const ImportInput = z.object({ dryRun: z.boolean(), partners: z.array(Row).max(2000), locations: z.array(Row).max(5000), offers: z.array(Row).max(5000) });
const rowNo = (r: Record<string, unknown>, idx: number) => (typeof r['_linha'] === 'number' ? r['_linha'] : idx + 2);
const s = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
const yes = (v: unknown) => !/^(n|nao|não|no|false|0)$/i.test(s(v) || 'SIM');
const norm = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

async function importCatalog({ env, request, auth }: Ctx) {
  const input = await body(request, ImportInput, 4 * 1024 * 1024);
  const errors: { sheet: string; row: number; message: string }[] = [];
  const err = (sheet: string, row: number, message: string) => { if (errors.length < 300) errors.push({ sheet, row, message }); };
  const cats = (await env.DB.prepare('SELECT id,name FROM categories').all<{ id: string; name: string }>()).results;
  const cities = (await env.DB.prepare('SELECT id,name,uf FROM cities').all<{ id: string; name: string; uf: string }>()).results;
  const existingPartners = new Map((await env.DB.prepare('SELECT id,ext_ref FROM partners WHERE ext_ref IS NOT NULL').all<{ id: string; ext_ref: string }>()).results.map(r => [r.ext_ref, r.id]));
  const locRows = (await env.DB.prepare('SELECT id,ext_ref,maps_url FROM locations WHERE ext_ref IS NOT NULL').all<{ id: string; ext_ref: string; maps_url: string | null }>()).results;
  const existingLocs = new Map(locRows.map(r => [r.ext_ref, r.id]));
  const existingLinks = new Map(locRows.map(r => [r.ext_ref, r.maps_url]));
  const existingOffers = new Map((await env.DB.prepare(`SELECT o.id,o.ext_ref,o.city_id,v.version,v.title,v.type,v.value,v.cap_cents,v.eligible_items,v.excluded_items,v.days_mask,v.start_min,v.end_min,v.min_people,v.usage_limit,v.ref_value_cents,v.rules_text
    FROM offers o JOIN offer_versions v ON v.id=o.current_version_id WHERE o.ext_ref IS NOT NULL`).all<Record<string, unknown> & { id: string; ext_ref: string }>()).results.map(r => [r.ext_ref, r]));

  const partnerRefs = new Map<string, { id: string; isNew: boolean }>();
  const P: { id: string; isNew: boolean; ref: string; v: unknown[] }[] = [];
  input.partners.forEach((r, idx) => {
    const row = rowNo(r, idx), ref = s(r['id_parceiro']), name = s(r['nome_fantasia']), cat = cats.find(c => norm(c.name) === norm(s(r['categoria'])));
    if (!ref) return err('Parceiros', row, 'id_parceiro vazio');
    if (partnerRefs.has(ref)) return err('Parceiros', row, `id_parceiro ${ref} repetido`);
    if (name.length < 2) return err('Parceiros', row, 'nome_fantasia obrigatório');
    if (!cat) return err('Parceiros', row, `categoria "${s(r['categoria'])}" não existe`);
    const id = existingPartners.get(ref) ?? newId('ptn');
    partnerRefs.set(ref, { id, isNew: !existingPartners.has(ref) });
    P.push({ id, isNew: !existingPartners.has(ref), ref, v: [name, cat!.id, s(r['descricao_curta']).slice(0, 300) || null, instagramHandle(s(r['instagram'])), s(r['site']) || null, s(r['responsavel_nome']) || null, s(r['responsavel_telefone']) || null, s(r['responsavel_email']) || null, yes(r['ativo']) ? 1 : 0] });
  });
  const locRefs = new Map<string, { id: string; partnerRef: string; cityId: string }>();
  const L: { id: string; isNew: boolean; ref: string; v: unknown[]; geo?: { url: string; lat: number | null; lng: number | null } }[] = [];
  input.locations.forEach((r, idx) => {
    const row = rowNo(r, idx), ref = s(r['id_unidade']), pref = s(r['id_parceiro']);
    if (!ref) return err('Unidades', row, 'id_unidade vazio');
    if (locRefs.has(ref)) return err('Unidades', row, `id_unidade ${ref} repetido`);
    const partner = partnerRefs.get(pref) ?? (existingPartners.has(pref) ? { id: existingPartners.get(pref)!, isNew: false } : undefined);
    if (!partner) return err('Unidades', row, `id_parceiro ${pref} não encontrado`);
    const city = cities.find(c => norm(c.name) === norm(s(r['cidade'])) && c.uf.toUpperCase() === s(r['uf']).toUpperCase());
    if (!city) return err('Unidades', row, `cidade "${s(r['cidade'])}-${s(r['uf'])}" não cadastrada`);
    if (s(r['endereco']).length < 3) return err('Unidades', row, 'endereco obrigatório');
    if (!s(r['nome_unidade'])) return err('Unidades', row, 'nome_unidade obrigatório');
    // DEC-039: link do Google Maps (ou "lat, lng"). Vazio = mantém o ponto já gravado. Link curto é resolvido depois ("Preencher pendentes").
    const link = s(r['link_google_maps']);
    let geo: { url: string; lat: number | null; lng: number | null } | undefined;
    if (link && link !== existingLinks.get(ref)) {
      const p = parseCoordinates(link);
      if (!p && !isShortMapsLink(link)) return err('Unidades', row, 'link_google_maps não reconhecido (cole o link do lugar no Google Maps ou "latitude, longitude")');
      geo = { url: link, lat: p?.lat ?? null, lng: p?.lng ?? null };
    }
    const id = existingLocs.get(ref) ?? newId('loc');
    locRefs.set(ref, { id, partnerRef: pref, cityId: city!.id });
    L.push({ id, isNew: !existingLocs.has(ref), ref, geo, v: [partner.id, city!.id, s(r['nome_unidade']), s(r['endereco']), s(r['bairro']) || null, s(r['telefone']) || null, s(r['horario_funcionamento']) || null, yes(r['ativa']) ? 1 : 0] });
  });
  const O: { ref: string; existing?: Record<string, unknown> & { id: string }; partnerId: string; cityId: string; locIds: string[]; content: OfferContentT; publish: boolean }[] = [];
  const offerRefs = new Set<string>();
  input.offers.forEach((r, idx) => {
    const row = rowNo(r, idx), ref = s(r['id_oferta']), pref = s(r['id_parceiro']);
    if (!ref) return err('Ofertas', row, 'id_oferta vazio');
    if (offerRefs.has(ref)) return err('Ofertas', row, `id_oferta ${ref} repetido`);
    offerRefs.add(ref);
    const partnerId = partnerRefs.get(pref)?.id ?? existingPartners.get(pref);
    if (!partnerId) return err('Ofertas', row, `id_parceiro ${pref} não encontrado`);
    const units = s(r['unidades']).toUpperCase();
    const unitRefs = units === 'TODAS' || !units ? [...locRefs.entries()].filter(([, l]) => l.partnerRef === pref).map(([k]) => k) : units.split(/[,;\s]+/).filter(Boolean);
    const locs = unitRefs.map(u => locRefs.get(u));
    if (!locs.length) return err('Ofertas', row, 'nenhuma unidade para esta oferta (preencha a aba Unidades)');
    if (locs.some(l => !l || l.partnerRef !== pref)) return err('Ofertas', row, `unidade não encontrada ou de outro parceiro: ${unitRefs.join(',')}`);
    const cityIds = new Set(locs.map(l => l!.cityId));
    if (cityIds.size > 1) return err('Ofertas', row, 'unidades de cidades diferentes na mesma oferta');
    const type = s(r['tipo']).toUpperCase() as OfferContentT['type'];
    if (!OFFER_TYPES.includes(type)) return err('Ofertas', row, `tipo "${s(r['tipo'])}" inválido`);
    let value: number | null = null;
    if (type === 'PERCENTUAL') { value = Math.round(Number(s(r['valor']).replace(',', '.').replace('%', ''))); if (!(value > 0 && value <= 100)) return err('Ofertas', row, 'percentual inválido'); }
    if (type === 'VALOR_FIXO' || type === 'COMBO') { value = parseBRL(s(r['valor'])); if (!value) return err('Ofertas', row, 'valor em reais inválido'); }
    const cap = s(r['teto_desconto']) ? parseBRL(s(r['teto_desconto'])) : null;
    if (s(r['teto_desconto']) && !cap) return err('Ofertas', row, 'teto_desconto inválido');
    const days = parseDays(s(r['dias_semana']));
    if (!days) return err('Ofertas', row, 'dias_semana inválido (use SEG,TER,... ou TODOS)');
    const st = parseTime(s(r['horario_inicio'])), en = parseTime(s(r['horario_fim']));
    if (st === 'invalid' || en === 'invalid' || (st === null) !== (en === null)) return err('Ofertas', row, 'horário inválido (use 18:00 e preencha início e fim)');
    const limit = s(r['limite_usos']) ? Number(s(r['limite_usos'])) : 1;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) return err('Ofertas', row, 'limite_usos inválido');
    const minPeople = s(r['minimo_pessoas']) ? Number(s(r['minimo_pessoas'])) : null;
    if (minPeople !== null && (!Number.isInteger(minPeople) || minPeople < 1 || minPeople > 50)) return err('Ofertas', row, 'minimo_pessoas inválido');
    const refValue = s(r['valor_referencia']) ? parseBRL(s(r['valor_referencia'])) : null;
    const content = OfferContent.safeParse({
      title: s(r['titulo']), type, value, capCents: cap, eligibleItems: s(r['itens_elegiveis']) || null, excludedItems: s(r['itens_excluidos']) || null,
      daysMask: days, startMin: st, endMin: en === 0 ? 1440 : en, minPeople, usageLimit: limit, refValueCents: refValue, rulesText: s(r['regras_observacoes']) || null,
    });
    if (!content.success) return err('Ofertas', row, content.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; '));
    const existing = existingOffers.get(ref);
    if (existing && existing.city_id !== [...cityIds][0]) return err('Ofertas', row, 'oferta existente não pode mudar de cidade');
    O.push({ ref, existing, partnerId, cityId: [...cityIds][0], locIds: locs.map(l => l!.id), content: content.data, publish: yes(r['ativa']) });
  });

  const summary = {
    partners: { new: P.filter(p => p.isNew).length, updated: P.filter(p => !p.isNew).length },
    locations: { new: L.filter(l => l.isNew).length, updated: L.filter(l => !l.isNew).length },
    offers: { new: O.filter(o => !o.existing).length, updated: O.filter(o => o.existing).length },
    errors,
  };
  if (input.dryRun || errors.length) return json({ ok: !errors.length, committed: false, summary });

  const t = now();
  const stmts: D1PreparedStatement[] = [];
  for (const p of P) stmts.push(p.isNew
    ? env.DB.prepare('INSERT INTO partners(name,category_id,description,instagram,site,contact_name,contact_phone,contact_email,active,id,ext_ref,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(...p.v, p.id, p.ref, t, t)
    : env.DB.prepare('UPDATE partners SET name=?,category_id=?,description=?,instagram=?,site=?,contact_name=?,contact_phone=?,contact_email=?,active=?,updated_at=? WHERE id=?').bind(...p.v, t, p.id));
  for (const l of L) stmts.push(l.isNew
    ? env.DB.prepare('INSERT INTO locations(partner_id,city_id,name,address,district,phone,hours,active,id,ext_ref,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(...l.v, l.id, l.ref, t, t)
    : env.DB.prepare('UPDATE locations SET partner_id=?,city_id=?,name=?,address=?,district=?,phone=?,hours=?,active=?,updated_at=? WHERE id=?').bind(...l.v, t, l.id));
  for (const l of L) if (l.geo) stmts.push(env.DB.prepare("UPDATE locations SET maps_url=?,lat=?,lng=?,geo_source=?,geo_checked_at=NULL WHERE id=?")
    .bind(l.geo.url, l.geo.lat, l.geo.lng, l.geo.lat === null ? null : 'LINK', l.id));
  for (const o of O) {
    const c = o.content;
    const same = o.existing && ['title', 'type', 'value', 'cap_cents', 'eligible_items', 'excluded_items', 'days_mask', 'start_min', 'end_min', 'min_people', 'usage_limit', 'ref_value_cents', 'rules_text']
      .every((k, i) => (o.existing![k] ?? null) === ([c.title, c.type, c.value, c.capCents, c.eligibleItems, c.excludedItems, c.daysMask, c.startMin, c.endMin, c.minPeople, c.usageLimit, c.refValueCents, c.rulesText][i] ?? null));
    const oid = o.existing?.id ?? newId('ofr');
    if (!o.existing) {
      const vid = newId('ofv');
      stmts.push(env.DB.prepare('INSERT INTO offers(id,partner_id,city_id,ext_ref,status,current_version_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').bind(oid, o.partnerId, o.cityId, o.ref, o.publish ? 'PUBLISHED' : 'DRAFT', vid, t, t));
      stmts.push(versionStmt(env.DB, vid, oid, 1, c, auth.user.id));
    } else {
      if (!same) {
        const vid = newId('ofv');
        stmts.push(versionStmt(env.DB, vid, oid, Number(o.existing.version) + 1, c, auth.user.id));
        stmts.push(env.DB.prepare('UPDATE offers SET current_version_id=? WHERE id=?').bind(vid, oid));
        stmts.push(env.DB.prepare("UPDATE redemption_challenges SET status='INVALIDATED' WHERE offer_id=? AND status='ISSUED'").bind(oid));
      }
      stmts.push(env.DB.prepare('UPDATE offers SET status=?,updated_at=? WHERE id=?').bind(o.publish ? 'PUBLISHED' : 'PAUSED', t, oid));
      stmts.push(env.DB.prepare('DELETE FROM offer_locations WHERE offer_id=?').bind(oid));
    }
    for (const l of o.locIds) stmts.push(env.DB.prepare('INSERT INTO offer_locations(offer_id,location_id) VALUES(?,?)').bind(oid, l));
  }
  const batchId = newId('imp');
  stmts.push(env.DB.prepare('INSERT INTO import_batches(id,created_by,created_at,summary_json) VALUES(?,?,?,?)').bind(batchId, auth.user.id, t, JSON.stringify(summary)));
  stmts.push(auditStmt(env.DB, auth.user.id, 'CATALOG_IMPORTED', 'import', batchId, summary));
  await chunkedBatch(env.DB, stmts);
  await pushFirstPublished(env, t);
  return json({ ok: true, committed: true, summary, batchId });
}

// ---------- Operadores ----------
async function listOperators({ env, url }: Ctx) {
  const { cityId } = await scopeOf(env, url);
  const rows = await env.DB.prepare(
    `SELECT r.id,u.email,l.name location,p.name partner,r.granted_at,l.city_id FROM user_roles r JOIN users u ON u.id=r.user_id JOIN locations l ON l.id=r.location_id JOIN partners p ON p.id=l.partner_id
     WHERE r.role='OPERATOR' AND r.revoked_at IS NULL ${cityId ? 'AND l.city_id=?' : ''} ORDER BY p.name,l.name`).bind(...(cityId ? [cityId] : [])).all();
  return json({ operators: rows.results });
}
async function addOperator({ env, request, auth }: Ctx) {
  const i = await body(request, z.object({ email: z.string().trim().toLowerCase().email(), locationId: z.string() }));
  const loc = await env.DB.prepare('SELECT id FROM locations WHERE id=?').bind(i.locationId).first();
  if (!loc) fail(404, 'LOCATION_NOT_FOUND');
  const user = await upsertUserByEmail(env, i.email);
  const id = newId('rol');
  await env.DB.batch([
    env.DB.prepare("INSERT INTO user_roles(id,user_id,role,location_id,granted_by,granted_at) VALUES(?,?,'OPERATOR',?,?,?) ON CONFLICT DO NOTHING").bind(id, user.id, i.locationId, auth.user.id, now()),
    auditStmt(env.DB, auth.user.id, 'OPERATOR_GRANTED', 'user', user.id, { location: i.locationId }),
  ]);
  return json({ ok: true });
}
async function revokeOperator({ env, auth }: Ctx, roleId: string) {
  await env.DB.batch([
    env.DB.prepare("UPDATE user_roles SET revoked_at=? WHERE id=? AND role='OPERATOR' AND revoked_at IS NULL").bind(now(), roleId),
    auditStmt(env.DB, auth.user.id, 'OPERATOR_REVOKED', 'role', roleId),
  ]);
  return json({ ok: true });
}

// ---------- Assinantes, direitos e cortesias ----------
/** Com filtro de cidade/campanha: só quem tem acesso ou compra nela; sem busca, lista os 50 mais recentes do filtro. */
async function searchUsers({ env, url }: Ctx) {
  const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
  const { cityId, editionId } = await scopeOf(env, url);
  const scoped = !!(cityId || editionId);
  if (q.length < 3 && !scoped) return json({ users: [] });
  const inScope = editionId
    ? '(EXISTS (SELECT 1 FROM entitlements e WHERE e.user_id=u.id AND e.edition_id=?) OR EXISTS (SELECT 1 FROM purchases p WHERE p.user_id=u.id AND p.edition_id=?))'
    : '(EXISTS (SELECT 1 FROM entitlements e WHERE e.user_id=u.id AND e.city_id=?) OR EXISTS (SELECT 1 FROM purchases p JOIN editions ed ON ed.id=p.edition_id WHERE p.user_id=u.id AND ed.city_id=?))';
  const where = [q.length >= 3 ? 'u.email LIKE ?' : null, scoped ? inScope : null].filter(Boolean).join(' AND ');
  const args = [...(q.length >= 3 ? [`%${q.replace(/[%_]/g, '')}%`] : []), ...(scoped ? [editionId ?? cityId, editionId ?? cityId] : [])];
  const order = q.length >= 3 ? 'u.email' : 'u.created_at DESC';
  const users = await env.DB.prepare(`SELECT u.id,u.email,u.name,u.created_at,u.blocked_at FROM users u WHERE ${where} ORDER BY ${order} LIMIT ${q.length >= 3 ? 20 : 50}`).bind(...args).all<{ id: string }>();
  const ids = users.results.map(u => u.id);
  if (!ids.length) return json({ users: [] });
  const marks = ids.map(() => '?').join(',');
  const ents = await env.DB.prepare(`SELECT e.*,ed.name edition,ed.city_id edition_city_id FROM entitlements e JOIN editions ed ON ed.id=e.edition_id WHERE e.user_id IN (${marks})`).bind(...ids).all<{ user_id: string }>();
  const purs = await env.DB.prepare(`SELECT p.id,p.user_id,p.kind,p.status,p.amount_cents,p.created_at,p.confirmed_at,p.cancel_requested_at,p.review_reason,ed.name edition FROM purchases p JOIN editions ed ON ed.id=p.edition_id WHERE p.user_id IN (${marks}) ORDER BY p.created_at DESC`).bind(...ids).all<{ user_id: string }>();
  return json({ users: users.results.map(u => ({ ...u, entitlements: ents.results.filter(e => e.user_id === u.id), purchases: purs.results.filter(p => p.user_id === u.id) })) });
}
async function grantCourtesy({ env, request, auth }: Ctx) {
  const i = await body(request, z.object({ email: z.string().trim().toLowerCase().email(), editionId: z.string(), reason: z.string().trim().min(3).max(300) }));
  const ed = await env.DB.prepare('SELECT city_id,valid_from,valid_until FROM editions WHERE id=?').bind(i.editionId).first<{ city_id: string; valid_from: number; valid_until: number }>();
  if (!ed) fail(404, 'EDITION_NOT_FOUND');
  const user = await upsertUserByEmail(env, i.email);
  const id = newId('ent');
  try {
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO entitlements(id,user_id,edition_id,city_id,source,granted_by,reason,status,valid_from,valid_until,created_at,updated_at) VALUES(?,?,?,?,'COURTESY',?,?,'ACTIVE',?,?,?,?)`)
        .bind(id, user.id, i.editionId, ed!.city_id, auth.user.id, i.reason, ed!.valid_from, ed!.valid_until, now(), now()),
      auditStmt(env.DB, auth.user.id, 'COURTESY_GRANTED', 'entitlement', id, { email: i.email, reason: i.reason }),
    ]);
  } catch { fail(409, 'ALREADY_HAS_ACCESS'); }
  return json({ id });
}
async function setEntitlementStatus({ env, request, auth }: Ctx, id: string) {
  const i = await body(request, z.object({ status: z.enum(['ACTIVE', 'SUSPENDED', 'REVOKED']), reason: z.string().trim().min(3).max(300) }));
  const r = await env.DB.prepare("UPDATE entitlements SET status=?,reason=?,updated_at=? WHERE id=? AND status<>'REVOKED'").bind(i.status, i.reason, now(), id).run();
  if (!r.meta.changes) fail(409, 'NOT_CHANGEABLE');
  await audit(env.DB, auth.user.id, 'ENTITLEMENT_STATUS', 'entitlement', id, i);
  return json({ ok: true });
}

// ---------- Vendas e conciliação ----------
async function listPurchases({ env, url }: Ctx) {
  const status = url.searchParams.get('status');
  const { cityId, editionId } = await scopeOf(env, url);
  const conds: string[] = [], args: unknown[] = [];
  if (status === 'ATTENTION') conds.push("(p.status='REVIEW' OR (p.cancel_requested_at IS NOT NULL AND p.status='CONFIRMED'))");
  else if (status) { conds.push('p.status=?'); args.push(status); }
  if (editionId) { conds.push('p.edition_id=?'); args.push(editionId); } else if (cityId) { conds.push('ed.city_id=?'); args.push(cityId); }
  const rows = await env.DB.prepare(
    `SELECT p.id,p.kind,p.status,p.amount_cents,p.discount_cents,p.created_at,p.confirmed_at,p.cancel_requested_at,p.cancel_reason,p.review_reason,p.external_reference,u.email,ed.name edition,c.name city
     FROM purchases p JOIN users u ON u.id=p.user_id JOIN editions ed ON ed.id=p.edition_id JOIN cities c ON c.id=ed.city_id ${conds.length ? `WHERE ${conds.join(' AND ')}` : ''} ORDER BY p.created_at DESC LIMIT 200`)
    .bind(...args).all();
  const events = await env.DB.prepare("SELECT event_id,event_type,object_id,state,attempts,note,received_at FROM asaas_events WHERE state IN ('REVIEW','RETRY') ORDER BY received_at DESC LIMIT 50").all();
  return json({ purchases: rows.results, eventsNeedingAttention: events.results });
}
async function verifyPurchaseRoute({ env, auth }: Ctx, id: string) {
  return json({ result: await verifyPurchase(env, id, auth.user.id) });
}
async function refundPurchaseRoute({ env, request, auth }: Ctx, id: string) {
  const i = await body(request, z.object({ reason: z.string().trim().min(3).max(300) }));
  return json(await requestRefund(env, id, auth.user.id, i.reason, true));
}

// ---------- Cupons promocionais ----------
/** Cupom sem edição vale para qualquer uma, então aparece em todos os filtros. */
async function listPromos({ env, url }: Ctx) {
  const { cityId, editionId } = await scopeOf(env, url);
  const filter = editionId ? 'WHERE pc.edition_id IS NULL OR pc.edition_id=?' : cityId ? 'WHERE pc.edition_id IS NULL OR ed.city_id=?' : '';
  const rows = await env.DB.prepare(`SELECT pc.*,ed.name edition,c.name city FROM promo_codes pc LEFT JOIN editions ed ON ed.id=pc.edition_id LEFT JOIN cities c ON c.id=ed.city_id ${filter} ORDER BY pc.created_at DESC`)
    .bind(...(editionId ? [editionId] : cityId ? [cityId] : [])).all();
  return json({ promos: rows.results });
}
async function createPromo({ env, request, auth }: Ctx) {
  const i = await body(request, z.object({
    code: z.string().trim().regex(/^[A-Za-z0-9_-]{3,32}$/), kind: z.enum(['PERCENT', 'FIXED']), value: z.number().int().positive(),
    editionId: z.string().nullable(), validFrom: DateStr, validUntil: DateStr, maxUses: z.number().int().positive().max(100000),
  }));
  if (i.kind === 'PERCENT' && i.value > 100) fail(422, 'PERCENT_MAX_100');
  const tzRow = i.editionId
    ? await env.DB.prepare('SELECT c.timezone FROM editions e JOIN cities c ON c.id=e.city_id WHERE e.id=?').bind(i.editionId).first<{ timezone: string }>()
    : await env.DB.prepare('SELECT timezone FROM cities WHERE active=1 ORDER BY created_at LIMIT 1').first<{ timezone: string }>();
  if (!tzRow) fail(422, 'CITY_REQUIRED');
  const tz = tzRow!.timezone;
  const vf = localDateToEpoch(i.validFrom, tz)!, vu = localDateToEpoch(addDay(i.validUntil), tz)!;
  if (vf >= vu) fail(422, 'DATES_INVALID');
  const id = newId('prm');
  try {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO promo_codes(id,code,kind,value,edition_id,valid_from,valid_until,max_uses,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id, i.code.toUpperCase(), i.kind, i.value, i.editionId, vf, vu, i.maxUses, auth.user.id, now()),
      auditStmt(env.DB, auth.user.id, 'PROMO_CREATED', 'promo', id, i),
    ]);
  } catch { fail(409, 'PROMO_CODE_EXISTS'); }
  return json({ id });
}
async function setPromoActive({ env, request, auth }: Ctx, id: string) {
  const i = await body(request, z.object({ active: z.boolean() }));
  await env.DB.batch([env.DB.prepare('UPDATE promo_codes SET active=? WHERE id=?').bind(i.active ? 1 : 0, id), auditStmt(env.DB, auth.user.id, 'PROMO_ACTIVE', 'promo', id, i)]);
  return json({ ok: true });
}

// ---------- Resgates ----------
async function listRedemptions({ env, url }: Ctx) {
  const q = (url.searchParams.get('q') ?? '').trim();
  const { cityId, editionId } = await scopeOf(env, url);
  const conds: string[] = [], args: unknown[] = [];
  if (q) { conds.push('(r.receipt_code=? OR u.email LIKE ?)'); args.push(q.toUpperCase(), `%${q.toLowerCase().replace(/[%_]/g, '')}%`); }
  if (editionId) { conds.push('r.edition_id=?'); args.push(editionId); } else if (cityId) { conds.push('l.city_id=?'); args.push(cityId); }
  const rows = await env.DB.prepare(
    `SELECT r.id,r.receipt_code,r.created_at,r.reversed_at,r.reversal_reason,r.snapshot_json,u.email,l.name location,p.name partner,ed.name edition
     FROM redemptions r JOIN users u ON u.id=r.user_id JOIN locations l ON l.id=r.location_id JOIN partners p ON p.id=l.partner_id JOIN editions ed ON ed.id=r.edition_id
     ${conds.length ? `WHERE ${conds.join(' AND ')}` : ''} ORDER BY r.created_at DESC LIMIT 200`)
    .bind(...args).all<{ snapshot_json: string } & Record<string, unknown>>();
  return json({ redemptions: rows.results.map(({ snapshot_json, ...r }) => ({ ...r, title: (JSON.parse(snapshot_json) as { title: string }).title })) });
}
async function reverseRoute({ env, request, auth }: Ctx, id: string) {
  const i = await body(request, z.object({ reason: z.string().trim().min(5).max(500) }));
  await reverseRedemption(env, auth.user.id, id, i.reason);
  return json({ ok: true });
}

// ---------- Indicadores (DEC-008b, DEC-040, DEC-042; cálculo em lib/metrics.ts) ----------
const MetricsInput = z.object({
  city: z.string().max(64).optional(), edition: z.string().max(64).optional(),
  from: DateStr.optional(), to: DateStr.optional(), group: z.enum(['day', 'week', 'month']).default('day'),
});
async function metrics({ env, url }: Ctx) {
  const p = MetricsInput.safeParse(Object.fromEntries(url.searchParams));
  if (!p.success) fail(422, 'METRICS_QUERY_INVALID');
  const q = p.data!;
  const to = q.to ?? epochToLocalDate(now(), 'America/Campo_Grande');
  const from = q.from ?? (() => { const x = new Date(`${to}T00:00:00Z`); x.setUTCDate(x.getUTCDate() - 29); return x.toISOString().slice(0, 10); })();
  if (from > to) fail(422, 'DATES_INVALID');
  if ((Date.parse(to) - Date.parse(from)) / 86400000 > 800) fail(422, 'PERIOD_TOO_LONG');
  return json(await computeMetrics(env.DB, { city: q.city || null, edition: q.edition || null, from, to, group: q.group }));
}

async function listAudit({ env, url }: Ctx) {
  const entity = url.searchParams.get('entity');
  const rows = await env.DB.prepare(`SELECT a.*,u.email actor FROM audit_events a LEFT JOIN users u ON u.id=a.actor_user_id ${entity ? 'WHERE a.entity=?' : ''} ORDER BY a.at DESC LIMIT 200`)
    .bind(...(entity ? [entity] : [])).all();
  return json({ events: rows.results });
}
async function setTermsVersion({ env, request, auth }: Ctx) {
  const i = await body(request, z.object({ version: z.string().trim().regex(/^[a-z0-9.-]{3,40}$/) }));
  await env.DB.batch([
    env.DB.prepare("UPDATE settings SET value=?,updated_at=? WHERE key='terms_version'").bind(i.version, now()),
    auditStmt(env.DB, auth.user.id, 'TERMS_VERSION', 'settings', 'terms_version', i),
  ]);
  return json({ ok: true });
}

export async function adminRoute(env: Env, request: Request, auth: Auth | null, path: string): Promise<Response | null> {
  const a = requireAdmin(auth);
  const ctx: Ctx = { env, request, auth: a, url: new URL(request.url) };
  const m = request.method;
  const seg = path.replace(/^\/api\/admin\//, '').split('/');
  const [r0, r1, r2] = seg;
  if (r0 === 'cities') { if (m === 'GET' && !r1) return listCities(ctx); if (m === 'POST' && !r1) return saveCity(ctx); if (m === 'PUT' && r1) return saveCity(ctx, r1); }
  if (r0 === 'editions') { if (m === 'GET' && !r1) return listEditions(ctx); if (m === 'POST' && !r1) return saveEdition(ctx); if (m === 'PUT' && r1) return saveEdition(ctx, r1); }
  if (r0 === 'catalog' && m === 'GET') return listCatalog(ctx);
  const visual = catalogoVisualRoute(ctx, m, r0, r1, r2);
  if (visual) return visual;
  const infra = adminInfraRoute(ctx, m, r0, r1);
  if (infra) return infra;
  if (r0 === 'partners') { if (m === 'POST' && !r1) return savePartner(ctx); if (m === 'PUT' && r1) return savePartner(ctx, r1); }
  if (r0 === 'locations') {
    if (m === 'POST' && !r1) return saveLocation(ctx); if (m === 'PUT' && r1 && !r2) return saveLocation(ctx, r1);
    if (m === 'POST' && r1 && r2 === 'geo-suggest') return geoSuggest(ctx, r1);
    if (m === 'POST' && r1 && r2 === 'geo-confirm') return geoConfirm(ctx, r1);
  }
  if (r0 === 'geo' && m === 'POST') { if (r1 === 'resolve') return geoResolve(ctx); if (r1 === 'fill-pending') return geoFillPending(ctx); }
  if (r0 === 'offers') {
    if (m === 'POST' && !r1) return createOffer(ctx);
    if (m === 'POST' && r1 && r2 === 'versions') return newOfferVersion(ctx, r1);
    if (m === 'POST' && r1 && r2 === 'status') return setOfferStatus(ctx, r1);
  }
  if (r0 === 'import' && m === 'POST') return importCatalog(ctx);
  if (r0 === 'operators') { if (m === 'GET') return listOperators(ctx); if (m === 'POST') return addOperator(ctx); if (m === 'DELETE' && r1) return revokeOperator(ctx, r1); }
  if (r0 === 'users' && m === 'GET') return searchUsers(ctx);
  if (r0 === 'courtesies' && m === 'POST') return grantCourtesy(ctx);
  if (r0 === 'entitlements' && r1 && r2 === 'status' && m === 'POST') return setEntitlementStatus(ctx, r1);
  if (r0 === 'purchases') {
    if (m === 'GET' && !r1) return listPurchases(ctx);
    if (m === 'POST' && r1 && r2 === 'verify') return verifyPurchaseRoute(ctx, r1);
    if (m === 'POST' && r1 && r2 === 'refund') return refundPurchaseRoute(ctx, r1);
  }
  if (r0 === 'promos') { if (m === 'GET') return listPromos(ctx); if (m === 'POST' && !r1) return createPromo(ctx); if (m === 'POST' && r1 && r2 === 'active') return setPromoActive(ctx, r1); }
  if (r0 === 'redemptions') { if (m === 'GET') return listRedemptions(ctx); if (m === 'POST' && r1 && r2 === 'reverse') return reverseRoute(ctx, r1); }
  if (r0 === 'repasse') return repasseRoute(env, request, a, seg.slice(1), true);
  if (r0 === 'metrics' && m === 'GET') return metrics(ctx);
  if (r0 === 'audit' && m === 'GET') return listAudit(ctx);
  if (r0 === 'settings' && r1 === 'terms' && m === 'POST') return setTermsVersion(ctx);
  if (r0 === 'settings' && r1 === 'geo' && m === 'POST') return setGeoSettings(ctx);
  if (r0 === 'engagement' && m === 'GET' && !r1) return getEngagement(ctx);
  if (r0 === 'satisfacao' && m === 'GET' && !r1) return adminSatisfaction(ctx);
  if (r0 === 'settings' && r1 === 'satisfacao' && m === 'POST') return setSatisfactionSettings(ctx);
  if (r0 === 'settings' && r1 === 'engagement' && m === 'POST') return setEngagementSettings(ctx);
  if (r0 === 'push' && r1 === 'send' && m === 'POST') return sendCityPush(ctx);
  if (r0 === 'suggestions' && r1 === 'archive' && m === 'POST') return archiveSuggestion(ctx);
  if (r0 === 'clientes') {
    if (m === 'GET' && !r1) return CL.clientesLista(ctx);
    if (m === 'GET' && r1 === 'resumo') return CL.clientesResumo(ctx);
    if (m === 'GET' && r1 === 'historico') return CL.clientesHistorico(ctx);
    if (m === 'POST' && r1 === 'previa') return CL.clientesPrevia(ctx);
    if (m === 'POST' && r1 === 'enviar') return CL.clientesEnviar(ctx);
  }
  if (r0 === 'modelos') { if (m === 'GET' && !r1) return CL.modelosLista(ctx); if (m === 'POST' && !r1) return CL.modeloSalvar(ctx); if (m === 'PUT' && r1) return CL.modeloSalvar(ctx, r1); if (m === 'DELETE' && r1) return CL.modeloExcluir(ctx, r1); }
  if (r0 === 'automacoes') { if (m === 'GET') return CL.automacoesGet(ctx); if (m === 'POST') return CL.automacoesSalvar(ctx); }
  if (r0 === 'sale' && m === 'GET' && !r1) return getSaleSettings(ctx);
  if (r0 === 'settings' && r1 === 'sale' && m === 'POST') return setSaleSettings(ctx);
  if (r0 === 'waitlist' && r1 === 'export' && m === 'GET') return exportWaitlist(ctx);
  if (r0 === 'waitlist' && r1 === 'notify' && m === 'POST') return notifyWaitlist(ctx);
  if (r0 === 'partner-leads') {
    if (m === 'GET' && !r1) return listPartnerLeads(ctx);
    if (m === 'GET' && r1 === 'export') return exportPartnerLeads(ctx);
    if (m === 'POST' && r1 && r2 === 'status') return setPartnerLeadStatus(ctx, r1);
    if (m === 'DELETE' && r1) return deletePartnerLead(ctx, r1);
  }
  return null;
}

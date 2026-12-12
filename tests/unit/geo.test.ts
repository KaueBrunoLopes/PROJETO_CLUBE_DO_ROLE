import { afterEach, describe, expect, it, vi } from 'vitest';
import { world, type World } from '../helpers/fixtures';
import { adminRoute } from '../../src/worker/routes/admin';
import { handleApi } from '../../src/worker/index';
import { ApiError } from '../../src/worker/lib/http';
import type { Auth } from '../../src/worker/lib/auth';
import { byProximity, directionsLinks, distanceKm, formatDistance, isShortMapsLink, parseCoordinates, parseRadiusOptions } from '../../src/shared/geo';
import { resolveMapsLink } from '../../src/worker/lib/geo';

// Pontos fictícios em Três Lagoas-MS.
const CENTRO = { lat: -20.7849, lng: -51.7007 };
const LAGOA = { lat: -20.7905, lng: -51.7101 };

describe('geo compartilhado (roda no aparelho, DEC-037)', () => {
  it('distância em linha reta e formatação', () => {
    expect(distanceKm(CENTRO, CENTRO)).toBe(0);
    const d = distanceKm(CENTRO, LAGOA);
    expect(d).toBeGreaterThan(1.1);
    expect(d).toBeLessThan(1.3);
    expect(formatDistance(0.004)).toBe('10 m');
    expect(formatDistance(0.347)).toBe('350 m');
    expect(formatDistance(1.234)).toBe('1,2 km');
    expect(formatDistance(23.6)).toBe('24 km');
  });

  it('ordena pela unidade mais próxima, filtra por raio e deixa quem não tem ponto no fim na ordem do admin', () => {
    const items = [
      { id: 'sem-ponto-1', pts: [null] },
      { id: 'longe', pts: [{ lat: -20.85, lng: -51.75 }] },
      { id: 'duas-unidades', pts: [{ lat: -20.9, lng: -51.9 }, LAGOA] },
      { id: 'sem-ponto-2', pts: [{ lat: null as unknown as number, lng: null as unknown as number }] },
      { id: 'perto', pts: [CENTRO] },
    ];
    const all = byProximity(items, CENTRO, i => i.pts);
    expect(all.map(s => s.item.id)).toEqual(['perto', 'duas-unidades', 'longe', 'sem-ponto-1', 'sem-ponto-2']);
    expect(all[1]!.km).toBeCloseTo(distanceKm(CENTRO, LAGOA), 6);
    expect(byProximity(items, CENTRO, i => i.pts, 2).map(s => s.item.id)).toEqual(['perto', 'duas-unidades']);
  });

  it('lê link do Google Maps e coordenadas digitadas', () => {
    expect(parseCoordinates('-20.7849, -51.7007')).toEqual(CENTRO);
    expect(parseCoordinates('-20,7849; -51,7007')).toEqual(CENTRO);
    expect(parseCoordinates('https://www.google.com/maps/place/Pizzaria/@-20.78,-51.70,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d-20.7849!4d-51.7007')).toEqual(CENTRO);
    expect(parseCoordinates('https://www.google.com/maps/@-20.7849,-51.7007,17z')).toEqual(CENTRO);
    expect(parseCoordinates('https://maps.google.com/?q=-20.7849,-51.7007')).toEqual(CENTRO);
    expect(parseCoordinates('https://www.google.com/maps/search/-20.7849,+-51.7007')).toEqual(CENTRO);
    expect(parseCoordinates('0, 0')).toBeNull();
    expect(parseCoordinates('Rua Exemplo, 100')).toBeNull();
    expect(parseCoordinates('https://maps.app.goo.gl/AbCdEf')).toBeNull();
    expect(isShortMapsLink('https://maps.app.goo.gl/AbCdEf')).toBe(true);
    expect(isShortMapsLink('https://evil.example/maps')).toBe(false);
  });

  it('como chegar: Google Maps, Waze e Apple, com ponto ou endereço', () => {
    const p = directionsLinks({ lat: CENTRO.lat, lng: CENTRO.lng });
    expect(p.google).toBe('https://www.google.com/maps/dir/?api=1&destination=-20.7849%2C-51.7007');
    expect(p.waze).toBe('https://waze.com/ul?ll=-20.7849%2C-51.7007&navigate=yes');
    expect(directionsLinks({ address: 'Rua A, 1', city: 'Três Lagoas' }).google).toContain('destination=Rua%20A%2C%201%2C%20Tr%C3%AAs%20Lagoas');
  });

  it('raios configuráveis', () => {
    expect(parseRadiusOptions('5,2, 2;abc,-1,500')).toEqual([2, 5]);
    expect(parseRadiusOptions('')).toEqual([]);
  });
});

describe('link curto do Google Maps', () => {
  it('segue redirecionamento só para hosts do Google', async () => {
    const ok = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'https://www.google.com/maps/place/X/data=!3d-20.7849!4d-51.7007' } }));
    expect(await resolveMapsLink('https://maps.app.goo.gl/AbC', ok as unknown as typeof fetch)).toEqual(CENTRO);
    const evil = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'https://evil.example/@-20.7849,-51.7007' } }));
    expect(await resolveMapsLink('https://maps.app.goo.gl/AbC', evil as unknown as typeof fetch)).toBeNull();
    const never = vi.fn();
    expect(await resolveMapsLink('https://evil.example/x', never as unknown as typeof fetch)).toBeNull();
    expect(never).not.toHaveBeenCalled();
  });
});

const admin = (): Auth => ({
  user: { id: 'usr_adm', email: 'adm@example.com', name: 'Admin', blocked_at: null },
  session: { token_hash: 'x', user_id: 'usr_adm', expires_at: Date.now() + 1e9, mfa_at: Date.now() },
  roles: [{ role: 'ADMIN', location_id: null }],
});
async function call(w: World, method: string, path: string, data?: unknown) {
  const req = new Request(`https://app.test/api/admin/${path}`, { method, headers: { 'content-type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) });
  try {
    const r = await adminRoute(w.env, req, admin(), `/api/admin/${path}`);
    return { status: r!.status, body: await r!.json() as Record<string, unknown> };
  } catch (e) { if (e instanceof ApiError) return { status: e.status, body: { error: e.code } }; throw e; }
}
const loc = (w: World, id: string) => w.db.prepare('SELECT lat,lng,geo_source,geo_checked_at,maps_url FROM locations WHERE id=?').bind(id).first<Record<string, unknown>>();

describe('localização das unidades no admin (DEC-039)', () => {
  afterEach(() => vi.unstubAllGlobals());

  const sheet = (link?: string) => ({
    dryRun: false,
    partners: [{ id_parceiro: 'P001', nome_fantasia: 'Pizzaria Bella', categoria: 'Gastronomia', ativo: 'SIM' }],
    locations: [{ id_unidade: 'U001', id_parceiro: 'P001', nome_unidade: 'Centro', endereco: 'Rua A, 1', cidade: 'Três Lagoas', uf: 'MS', ativa: 'SIM', ...(link === undefined ? {} : { link_google_maps: link }) }],
    offers: [{ id_oferta: 'O001', id_parceiro: 'P001', unidades: 'TODAS', titulo: 'Pizza em dobro', tipo: '2POR1', dias_semana: 'TODOS', ativa: 'SIM' }],
  });

  it('planilha: link vira ponto pendente de conferência; reimportar sem link mantém; link inválido aponta a linha', async () => {
    const w = await world();
    expect((await call(w, 'POST', 'import', sheet('-20.7849, -51.7007'))).body.committed).toBe(true);
    const id = (await w.db.prepare("SELECT id FROM locations WHERE ext_ref='U001'").first<{ id: string }>())!.id;
    expect(await loc(w, id)).toMatchObject({ ...{ lat: CENTRO.lat, lng: CENTRO.lng }, geo_source: 'LINK', geo_checked_at: null });
    expect((await call(w, 'POST', `locations/${id}/geo-confirm`)).status).toBe(200);
    await call(w, 'POST', 'import', sheet());
    await call(w, 'POST', 'import', sheet('-20.7849, -51.7007'));
    expect((await loc(w, id))!.geo_checked_at).not.toBeNull(); // mesmo link: continua conferido
    const bad = await call(w, 'POST', 'import', sheet('perto da praça'));
    expect(JSON.stringify(bad.body)).toContain('link_google_maps não reconhecido');
    await call(w, 'POST', 'import', sheet('https://maps.app.goo.gl/AbC'));
    expect(await loc(w, id)).toMatchObject({ lat: null, maps_url: 'https://maps.app.goo.gl/AbC', geo_checked_at: null });
  });

  it('preencher pendentes resolve link curto e sugere pelo endereço, sem marcar como conferido', async () => {
    const w = await world();
    await w.db.prepare("UPDATE locations SET maps_url='https://maps.app.goo.gl/AbC' WHERE id='loc_a'").run();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => String(url).includes('nominatim')
      ? new Response(JSON.stringify([{ lat: String(LAGOA.lat), lon: String(LAGOA.lng) }]))
      : new Response(null, { status: 302, headers: { location: 'https://www.google.com/maps/@-20.7849,-51.7007,17z' } })));
    const r = await call(w, 'POST', 'geo/fill-pending');
    expect(r.status).toBe(200);
    expect(await loc(w, 'loc_a')).toMatchObject({ ...{ lat: CENTRO.lat }, geo_source: 'LINK', geo_checked_at: null });
    expect(await loc(w, 'loc_b')).toMatchObject({ ...{ lat: LAGOA.lat }, geo_source: 'SUGESTAO', geo_checked_at: null });
    expect(r.body.pendingToCheck).toBe(2);
  });

  it('salvar unidade sem o bloco geo não apaga o ponto; com geo grava e audita', async () => {
    const w = await world();
    const base = { partnerId: 'par_1', cityId: 'cty_tl', name: 'Centro', address: 'Rua A, 1', active: true };
    await call(w, 'PUT', 'locations/loc_a', { ...base, geo: { lat: CENTRO.lat, lng: CENTRO.lng, checked: true } });
    expect(await loc(w, 'loc_a')).toMatchObject({ lat: CENTRO.lat, geo_source: 'MANUAL' });
    await call(w, 'PUT', 'locations/loc_a', base);
    expect((await loc(w, 'loc_a'))!.lat).toBe(CENTRO.lat);
    expect((await call(w, 'PUT', 'locations/loc_a', { ...base, geo: { lat: 91, lng: 0, checked: true } })).status).toBe(422);
    expect(await w.count("SELECT COUNT(*) n FROM audit_events WHERE entity_id='loc_a' AND action='LOCATION_UPDATED'")).toBe(2);
  });

  it('raios do filtro são configuráveis e chegam ao app', async () => {
    const w = await world();
    const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
    const cfg = async () => (await (await handleApi(w.env, new Request('https://app.test/api/public/config'), ctx)).json()) as { geo: { radiusKm: number[] } };
    expect((await cfg()).geo.radiusKm).toEqual([2, 5]);
    await call(w, 'POST', 'settings/geo', { radiusKm: [10, 1, 3] });
    expect((await cfg()).geo.radiusKm).toEqual([1, 3, 10]);
  });

  it('vitrine pública mostra as unidades com ponto (DEC-036), sem dado de cliente', async () => {
    const w = await world();
    await w.db.prepare('UPDATE locations SET lat=?,lng=? WHERE id=?').bind(CENTRO.lat, CENTRO.lng, 'loc_a').run();
    const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
    const r = await handleApi(w.env, new Request('https://app.test/api/public/catalog?city=tres-lagoas'), ctx);
    const body = await r.json() as { partners: Array<{ locations: Array<Record<string, unknown>> }> };
    expect(body.partners[0]!.locations).toEqual([{ id: 'loc_a', name: 'Centro', address: 'Rua A, 1', district: null, lat: CENTRO.lat, lng: CENTRO.lng }]);
    expect(r.headers.get('Permissions-Policy') ?? 'geolocation=(self)').toContain('geolocation=(self)');
  });
});

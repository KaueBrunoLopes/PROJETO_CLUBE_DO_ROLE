import { describe, expect, it } from 'vitest';
import { DAY, world, type World } from '../helpers/fixtures';
import { adminRoute } from '../../src/worker/routes/admin';
import { memberOffers } from '../../src/worker/routes/app';
import { pushSubscribe, pushUnsubscribe, pushKey, setFavorite, suggestPlace, normalizePlace } from '../../src/worker/routes/engajamento';
import { drainPush, resetVapidCache, vapidKeys } from '../../src/worker/lib/push';
import { drainOutbox } from '../../src/worker/lib/email';
import { queueExpiryNotices } from '../../src/worker/index';
import { b64url, encryptPayload, isAllowedEndpoint, unb64url, vapidAuthorization } from '../../src/worker/lib/webpush';
import { isValidToday, localDateToEpoch } from '../../src/shared/schedule';
import { ApiError } from '../../src/worker/lib/http';
import type { Auth } from '../../src/worker/lib/auth';

const TZ = 'America/Campo_Grande';
const user = (id: string, roles: Auth['roles'] = []): Auth => ({
  user: { id, email: `${id}@example.com`, name: id, blocked_at: null },
  session: { token_hash: 'x', user_id: id, expires_at: Date.now() + 1e9, mfa_at: Date.now() },
  roles,
});
const ana = user('usr_ana'), bob = user('usr_bob'), adm = user('usr_adm', [{ role: 'ADMIN', location_id: null }]);
const req = (method: string, path: string, data?: unknown) =>
  new Request(`https://app.test${path}`, { method, headers: { 'content-type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) });
async function out(p: Promise<Response>) {
  try { const r = await p; return { status: r.status, body: (await r.json()) as Record<string, any> }; } // eslint-disable-line @typescript-eslint/no-explicit-any
  catch (e) { if (e instanceof ApiError) return { status: e.status, body: { error: e.code } as Record<string, any> }; throw e; } // eslint-disable-line @typescript-eslint/no-explicit-any
}
const admin = (w: World, method: string, path: string, data?: unknown) => out(adminRoute(w.env, req(method, `/api/admin/${path}`, data), adm, `/api/admin/${path}`).then(r => r!));
const offers = async (w: World, a = ana) => (await out(memberOffers(w.env, req('GET', '/api/offers?city=tres-lagoas'), a))).body.offers as Array<Record<string, unknown>>;

/** Aparelho de teste: par de chaves ECDH e segredo, como o navegador cria. */
async function device() {
  const kp = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const pub = new Uint8Array((await crypto.subtle.exportKey('raw', kp.publicKey)) as ArrayBuffer);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { kp, p256dh: b64url(pub), auth: b64url(auth), pub, authRaw: auth };
}
/** Decifra como o navegador (RFC 8291), para provar que a mensagem chega legível só para o aparelho. */
async function decrypt(body: Uint8Array, d: Awaited<ReturnType<typeof device>>) {
  const salt = body.slice(0, 16), idlen = body[20]!, asPub = body.slice(21, 21 + idlen), ct = body.slice(21 + idlen);
  const asKey = await crypto.subtle.importKey('raw', B(asPub), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey } as EcdhKeyDeriveParams, d.kp.privateKey, 256));
  const hk = async (s: Uint8Array, ikm: Uint8Array, info: Uint8Array, n: number) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: B(s), info: B(info) }, await crypto.subtle.importKey('raw', B(ikm), 'HKDF', false, ['deriveBits']), n * 8));
  const te = new TextEncoder();
  const ikm = await hk(d.authRaw, shared, new Uint8Array([...te.encode('WebPush: info\0'), ...d.pub, ...asPub]), 32);
  const cek = await hk(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hk(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: B(nonce) }, await crypto.subtle.importKey('raw', B(cek), 'AES-GCM', false, ['decrypt']), B(ct)));
  expect(pt.at(-1)).toBe(2);
  return new TextDecoder().decode(pt.slice(0, -1));
}
const B = (u: Uint8Array) => u as unknown as BufferSource;
const FCM = 'https://fcm.googleapis.com/fcm/send/abcdefghijklmnopqrstuvwxyz';

describe('Vale hoje (DEC-043)', () => {
  // 10/12/2026 é quinta-feira (bit 3).
  const at = (hhmm: string) => localDateToEpoch('2026-12-10', TZ)! + (Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))) * 60000;
  const QUI = 1 << 3, SEX = 1 << 4;
  it('dia certo sem horário vale o dia todo; outro dia não', () => {
    expect(isValidToday({ days_mask: QUI, start_min: null, end_min: null }, at('23:30'), TZ)).toBe(true);
    expect(isValidToday({ days_mask: SEX, start_min: null, end_min: null }, at('10:00'), TZ)).toBe(false);
  });
  it('começa mais tarde conta; horário que já acabou hoje não', () => {
    const s = { days_mask: QUI, start_min: 18 * 60, end_min: 22 * 60 };
    expect(isValidToday(s, at('10:00'), TZ)).toBe(true);
    expect(isValidToday(s, at('19:00'), TZ)).toBe(true);
    expect(isValidToday(s, at('22:30'), TZ)).toBe(false);
  });
  it('janela que cruza a meia-noite: madrugada de sexta ainda vale pela quinta', () => {
    const s = { days_mask: QUI, start_min: 22 * 60, end_min: 2 * 60 };
    expect(isValidToday(s, at('20:00'), TZ)).toBe(true);
    const sexta1h = localDateToEpoch('2026-12-11', TZ)! + 60 * 60000;
    expect(isValidToday(s, sexta1h, TZ)).toBe(true);
    expect(isValidToday(s, sexta1h + 2 * 3600000, TZ)).toBe(false);
  });
  it('vem no catálogo do assinante', async () => {
    const w = await world();
    expect((await offers(w))[0]).toMatchObject({ validToday: true, availableNow: true });
  });
});

describe('selo Nova (DEC-044)', () => {
  it('primeira publicação grava published_at; pausar e voltar não renova', async () => {
    const w = await world();
    expect(await w.count("SELECT COUNT(*) n FROM offers WHERE id='off_1' AND published_at IS NOT NULL")).toBe(1);
    await w.run("UPDATE offers SET published_at=? WHERE id='off_1'", w.t - 3 * DAY);
    await admin(w, 'POST', 'offers/off_1/status', { status: 'PAUSED' });
    await admin(w, 'POST', 'offers/off_1/status', { status: 'PUBLISHED' });
    expect(await w.count("SELECT published_at n FROM offers WHERE id='off_1'")).toBe(w.t - 3 * DAY);
  });
  it('nova = publicada nos últimos N dias e depois do início da edição; 0 desliga', async () => {
    const w = await world();
    // Edição começou ontem; oferta do catálogo de abertura (antes do início) não é "nova".
    await w.run("UPDATE offers SET published_at=? WHERE id='off_1'", w.t - 2 * DAY);
    expect((await offers(w))[0]!.isNew).toBe(false);
    await w.run("UPDATE offers SET published_at=? WHERE id='off_1'", w.t - 3600000);
    expect((await offers(w))[0]!.isNew).toBe(true);
    expect((await admin(w, 'POST', 'settings/engagement', { newOfferDays: 0, pushNewOffer: true, pushExpiry: true })).status).toBe(200);
    expect((await offers(w))[0]!.isNew).toBe(false);
  });
});

describe('favoritos (DEC-046)', () => {
  it('liga, aparece no catálogo só para quem marcou, desliga', async () => {
    const w = await world();
    expect((await out(setFavorite(w.env, req('POST', '/x', { on: true }), ana, 'off_1'))).body.favorite).toBe(true);
    await out(setFavorite(w.env, req('POST', '/x', { on: true }), ana, 'off_1'));
    expect(await w.count('SELECT COUNT(*) n FROM favorites')).toBe(1);
    expect((await offers(w))[0]!.favorite).toBe(true);
    await w.run("INSERT INTO entitlements(id,user_id,edition_id,city_id,source,status,valid_from,valid_until,created_at,updated_at) VALUES('ent_bob','usr_bob','edi_1','cty_tl','COURTESY','ACTIVE',?,?,?,?)", w.t - DAY, w.t + DAY, w.t, w.t);
    expect((await offers(w, bob))[0]!.favorite).toBe(false);
    await out(setFavorite(w.env, req('POST', '/x', { on: false }), ana, 'off_1'));
    expect((await offers(w))[0]!.favorite).toBe(false);
  });
  it('não favorita oferta inexistente ou não publicada; exige login', async () => {
    const w = await world();
    expect((await out(setFavorite(w.env, req('POST', '/x', { on: true }), ana, 'off_x'))).status).toBe(404);
    await w.run("UPDATE offers SET status='PAUSED' WHERE id='off_1'");
    expect((await out(setFavorite(w.env, req('POST', '/x', { on: true }), ana, 'off_1'))).status).toBe(404);
    expect((await out(setFavorite(w.env, req('POST', '/x', { on: true }), null, 'off_1'))).status).toBe(401);
  });
});

describe('Sugira um lugar (DEC-047)', () => {
  it('agrupa nomes iguais sem acento, não conta repetição da mesma pessoa, admin arquiva', async () => {
    const w = await world();
    expect(normalizePlace('  Bar do Zé!! ')).toBe('bar do ze');
    const s = (a: Auth, name: string, note?: string) => out(suggestPlace(w.env, req('POST', '/x', { city: 'tres-lagoas', name, note }), a));
    expect((await s(ana, 'Bar do Zé', 'chopp bom')).status).toBe(200);
    await s(ana, 'bar do ze');
    await s(bob, 'BAR DO ZE');
    await s(bob, 'Pastelaria Central');
    expect((await s(ana, 'x')).status).toBe(422);
    expect((await out(suggestPlace(w.env, req('POST', '/x', { city: 'nao-existe', name: 'Bar' }), ana))).status).toBe(404);
    const list = (await admin(w, 'GET', 'engagement')).body.suggestions as Array<Record<string, unknown>>;
    expect(list[0]).toMatchObject({ normalized: 'bar do ze', n: 2, notes: 'chopp bom' });
    expect(list).toHaveLength(2);
    await admin(w, 'POST', 'suggestions/archive', { cityId: 'cty_tl', normalized: 'bar do ze' });
    expect(((await admin(w, 'GET', 'engagement')).body.suggestions as unknown[]).length).toBe(1);
  });
});

describe('notificações push (DEC-045)', () => {
  it('cifra para o aparelho (RFC 8291) e assina o VAPID (ES256)', async () => {
    const d = await device();
    const body = await encryptPayload(new TextEncoder().encode('{"title":"Oi"}'), d.p256dh, d.auth);
    expect(await decrypt(body, d)).toBe('{"title":"Oi"}');
    const w = await world();
    resetVapidCache();
    const keys = (await vapidKeys(w.env, true))!;
    expect((await vapidKeys(w.env, true))!.publicKey).toBe(keys.publicKey);
    const header = await vapidAuthorization(FCM, keys, 'https://app.test');
    const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!;
    expect(k).toBe(keys.publicKey);
    const [h, c, sig] = jwt!.split('.');
    expect(JSON.parse(new TextDecoder().decode(unb64url(c!)))).toMatchObject({ aud: 'https://fcm.googleapis.com', sub: 'https://app.test' });
    const pub = await crypto.subtle.importKey('raw', B(unb64url(keys.publicKey)), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, B(unb64url(sig!)), new TextEncoder().encode(`${h}.${c}`))).toBe(true);
    // Chave privada não fica em claro no banco.
    expect(JSON.stringify(await w.db.prepare("SELECT value FROM settings WHERE key='vapid_keys'").first())).not.toContain('"d"');
  });

  it('só aceita endpoints de serviços de push conhecidos', async () => {
    expect(isAllowedEndpoint(FCM)).toBe(true);
    expect(isAllowedEndpoint('https://web.push.apple.com/abc')).toBe(true);
    for (const bad of ['http://fcm.googleapis.com/x', 'https://evil.example/fcm.googleapis.com', 'https://fcm.googleapis.com.evil.example/x', 'https://169.254.169.254/x', 'https://fcm.googleapis.com:8443/x'])
      expect(isAllowedEndpoint(bad)).toBe(false);
    const w = await world();
    const d = await device();
    const r = await out(pushSubscribe(w.env, req('POST', '/x', { endpoint: 'https://evil.example/push/abcdefghijk', keys: { p256dh: d.p256dh, auth: d.auth } }), ana));
    expect(r.body.error).toBe('PUSH_ENDPOINT_NOT_ALLOWED');
  });

  it('oferta publicada avisa só assinantes ativos inscritos, uma vez; envia, remove aparelho cancelado', async () => {
    const w = await world();
    resetVapidCache();
    expect((await out(pushKey(w.env, ana))).body.publicKey).toBeTruthy();
    const da = await device(), db = await device();
    await out(pushSubscribe(w.env, req('POST', '/x', { endpoint: `${FCM}-ana`, keys: { p256dh: da.p256dh, auth: da.auth } }), ana));
    // Bob está inscrito mas não tem acesso ativo: não recebe.
    await out(pushSubscribe(w.env, req('POST', '/x', { endpoint: `${FCM}-bob`, keys: { p256dh: db.p256dh, auth: db.auth } }), bob));
    await w.run("INSERT INTO offers(id,partner_id,city_id,status,created_at,updated_at) VALUES('off_2','par_1','cty_tl','DRAFT',?,?)", w.t, w.t);
    await w.run("INSERT INTO offer_versions(id,offer_id,version,title,type,days_mask,usage_limit,created_at) VALUES('ofv_2','off_2',1,'Porção em dobro','2POR1',127,1,?)", w.t);
    await w.run("UPDATE offers SET current_version_id='ofv_2' WHERE id='off_2'");
    await admin(w, 'POST', 'offers/off_2/status', { status: 'PUBLISHED' });
    await admin(w, 'POST', 'offers/off_2/status', { status: 'PAUSED' });
    await admin(w, 'POST', 'offers/off_2/status', { status: 'PUBLISHED' });
    const rows = await w.db.prepare("SELECT payload_json FROM outbox WHERE kind='PUSH'").all<{ payload_json: string }>();
    expect(rows.results).toHaveLength(1);
    expect(JSON.parse(rows.results[0]!.payload_json)).toMatchObject({ title: 'Novidade no clube: Bar do Zé', body: 'Porção em dobro' });
    // E-mail não tenta mandar push.
    await drainOutbox(w.env, 50);
    expect(await w.count("SELECT COUNT(*) n FROM outbox WHERE kind='PUSH' AND status='PENDING'")).toBe(1);
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const orig = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response('', { status: 201 }); }) as typeof fetch;
    try { expect(await drainPush(w.env, 40)).toBe(1); } finally { globalThis.fetch = orig; }
    expect(calls[0]!.url).toBe(`${FCM}-ana`);
    expect(JSON.parse(await decrypt(new Uint8Array(calls[0]!.init.body as ArrayBuffer), da))).toMatchObject({ body: 'Porção em dobro' });
    // Aviso manual; o aparelho foi desinstalado (410): a inscrição é apagada.
    expect((await admin(w, 'POST', 'push/send', { cityId: 'cty_tl', title: 'Feriado', body: 'Confira quem abre hoje' })).body.queued).toBe(1);
    globalThis.fetch = (async () => new Response('', { status: 410 })) as unknown as typeof fetch;
    try { expect(await drainPush(w.env, 40)).toBe(0); } finally { globalThis.fetch = orig; }
    expect(await w.count("SELECT COUNT(*) n FROM push_subscriptions WHERE user_id='usr_ana'")).toBe(0);
  });

  it('desligar o tipo no painel não enfileira; vencimento avisa uma vez; desinscrever só o próprio aparelho', async () => {
    const w = await world();
    const d = await device();
    await out(pushSubscribe(w.env, req('POST', '/x', { endpoint: `${FCM}-ana`, keys: { p256dh: d.p256dh, auth: d.auth } }), ana));
    await admin(w, 'POST', 'settings/engagement', { newOfferDays: 15, pushNewOffer: false, pushExpiry: true });
    await w.run("UPDATE offers SET status='DRAFT',published_at=NULL WHERE id='off_1'");
    await admin(w, 'POST', 'offers/off_1/status', { status: 'PUBLISHED' });
    expect(await w.count("SELECT COUNT(*) n FROM outbox WHERE kind='PUSH'")).toBe(0);
    await w.run("UPDATE entitlements SET valid_until=? WHERE id='ent_ana'", w.t + 5 * DAY);
    await queueExpiryNotices(w.env);
    await queueExpiryNotices(w.env);
    expect(await w.count("SELECT COUNT(*) n FROM outbox WHERE kind='PUSH' AND dedupe_key LIKE 'pushexp:%'")).toBe(1);
    expect(await w.count("SELECT COUNT(*) n FROM outbox WHERE kind='EXPIRY_NOTICE'")).toBe(1);
    await out(pushUnsubscribe(w.env, req('POST', '/x', { endpoint: `${FCM}-ana` }), bob));
    expect(await w.count('SELECT COUNT(*) n FROM push_subscriptions')).toBe(1);
    await out(pushUnsubscribe(w.env, req('POST', '/x', { endpoint: `${FCM}-ana` }), ana));
    expect(await w.count('SELECT COUNT(*) n FROM push_subscriptions')).toBe(0);
  });
});

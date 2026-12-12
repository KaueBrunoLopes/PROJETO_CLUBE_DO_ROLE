import { describe, expect, it } from 'vitest';
import { world, type World } from '../helpers/fixtures';
import { adminRoute } from '../../src/worker/routes/admin';
import { memberOffers, myRedemptions, publicCatalog } from '../../src/worker/routes/app';
import { partnerPhoto, sniffImage } from '../../src/worker/routes/catalogo-visual';
import { confirmRedemption, issueChallenge } from '../../src/worker/lib/redeem';
import { handleApi } from '../../src/worker/index';
import { isPhotoUrl, suggestTicketCor, ticketCor, TICKET_CORES } from '../../src/shared/categorias';
import { ApiError } from '../../src/worker/lib/http';
import type { Auth } from '../../src/worker/lib/auth';

const user = (id: string, roles: Auth['roles'] = []): Auth => ({
  user: { id, email: `${id}@example.com`, name: id, blocked_at: null },
  session: { token_hash: 'x', user_id: id, expires_at: Date.now() + 1e9, mfa_at: Date.now() },
  roles,
});
const ana = user('usr_ana'), adm = user('usr_adm', [{ role: 'ADMIN', location_id: null }]);
const req = (method: string, path: string, data?: unknown) =>
  new Request(`https://app.test${path}`, { method, headers: { 'content-type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) });
async function out(p: Promise<Response | null>) {
  try { const r = (await p)!; return { status: r.status, body: (await r.json()) as Record<string, any> }; } // eslint-disable-line @typescript-eslint/no-explicit-any
  catch (e) { if (e instanceof ApiError) return { status: e.status, body: { error: e.code } as Record<string, any> }; throw e; } // eslint-disable-line @typescript-eslint/no-explicit-any
}
const admin = (w: World, method: string, path: string, data?: unknown, auth: Auth = adm) => out(adminRoute(w.env, req(method, `/api/admin/${path}`, data), auth, `/api/admin/${path}`));
const upload = (w: World, id: string, bytes: Uint8Array, type = 'image/webp') =>
  out(adminRoute(w.env, new Request(`https://app.test/api/admin/partners/${id}/photo`, { method: 'POST', headers: { 'content-type': type }, body: bytes as unknown as BodyInit }), adm, `/api/admin/partners/${id}/photo`));
const WEBP = new Uint8Array([...new TextEncoder().encode('RIFF'), 8, 0, 0, 0, ...new TextEncoder().encode('WEBPVP8 '), 1, 2, 3, 4]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 1, 2]);

describe('cor do canhoto por categoria (DEC-055)', () => {
  it('sugere cores diferentes para pizza e sushi e respeita a escolha do painel', () => {
    expect(suggestTicketCor('Pizzaria')).toBe('brasa');
    expect(suggestTicketCor('Sushi e japonesa')).toBe('ceu');
    expect(suggestTicketCor('Pizza')).not.toBe(suggestTicketCor('Sushi'));
    expect(ticketCor('spray', 'Pizza')).toBe('spray');
    expect(ticketCor('#ff0000', 'Pizza')).toBe('brasa');
    expect(TICKET_CORES).toContain(suggestTicketCor('Categoria qualquer xyz'));
  });

  it('admin cria categoria com cor; cor fora da paleta e nome repetido são recusados; não-admin não entra', async () => {
    const w = await world();
    expect((await admin(w, 'POST', 'categories', { name: 'Pizza', sort: 10, color: 'brasa' })).status).toBe(200);
    expect((await admin(w, 'POST', 'categories', { name: 'Sushi', color: '#00ff00' })).status).toBe(422);
    expect((await admin(w, 'POST', 'categories', { name: 'pizza', color: null })).body.error).toBe('CATEGORY_EXISTS');
    expect((await admin(w, 'PUT', 'categories/cat_bares', { name: 'Bares e pubs', sort: 2, color: 'sol-listras' })).status).toBe(200);
    expect((await admin(w, 'PUT', 'categories/cat_nao_existe', { name: 'X1', sort: 1, color: null })).status).toBe(404);
    expect((await admin(w, 'POST', 'categories', { name: 'Hamburguer' }, ana)).status).toBe(403);
    // A trava também está no banco.
    await expect(w.run("UPDATE categories SET color='rosa' WHERE id='cat_bares'")).rejects.toThrow();
  });

  it('o catálogo do assinante traz a cor resolvida e a foto do parceiro', async () => {
    const w = await world();
    let o = (await out(memberOffers(w.env, req('GET', '/api/offers?city=tres-lagoas'), ana))).body.offers[0];
    expect(o.category_color).toBe('spray'); // "Bares e pubs" sem cor escolhida: sugestão
    expect(o.partner_photo).toBeNull();
    await admin(w, 'PUT', 'categories/cat_bares', { name: 'Bares e pubs', sort: 2, color: 'ceu-listras' });
    await admin(w, 'PUT', 'partners/par_1/photo', { url: 'https://exemplo.com.br/fachada.jpg' });
    o = (await out(memberOffers(w.env, req('GET', '/api/offers?city=tres-lagoas'), ana))).body.offers[0];
    expect(o.category_color).toBe('ceu-listras');
    expect(o.partner_photo).toBe('https://exemplo.com.br/fachada.jpg');
  });

  it('histórico traz os dados do ticket destacado (cor, categoria, foto e selo do momento do uso)', async () => {
    const w = await world();
    await admin(w, 'PUT', 'categories/cat_bares', { name: 'Bares e pubs', sort: 2, color: 'laranja' });
    const ch = await issueChallenge(w.env, 'usr_ana', 'off_1');
    await confirmRedemption(w.env, 'usr_op', ['loc_a'], { challengeId: ch.challengeId, locationId: 'loc_a', idempotencyKey: 'idem-ticket-000001' });
    const r = (await out(myRedemptions(w.env, ana))).body.redemptions[0];
    expect(r).toMatchObject({ partner: 'Bar do Zé', title: 'Chopp em dobro', type: '2POR1', value: null, category: 'Bares e pubs', categoryColor: 'laranja', photo: null, reversed: false });
  });
});

describe('foto do parceiro (DEC-056)', () => {
  it('reconhece a imagem pela assinatura, não pelo tipo declarado', () => {
    expect(sniffImage(WEBP)).toBe('image/webp');
    expect(sniffImage(JPEG)).toBe('image/jpeg');
    expect(sniffImage(new TextEncoder().encode('<svg onload=alert(1)>'))).toBeNull();
  });

  it('só aceita link https ou a imagem do próprio sistema', () => {
    expect(isPhotoUrl('https://exemplo.com/a.jpg')).toBe(true);
    expect(isPhotoUrl('http://exemplo.com/a.jpg')).toBe(false);
    expect(isPhotoUrl('javascript:alert(1)')).toBe(false);
    expect(isPhotoUrl('https://user:pw@exemplo.com/a.jpg')).toBe(false);
    expect(isPhotoUrl('/api/img/partners/par_1?v=123')).toBe(true);
  });

  it('envio guarda a imagem, serve com cache longo e troca a URL versionada; trocar por link apaga a enviada', async () => {
    const w = await world();
    const up = await upload(w, 'par_1', WEBP, 'image/png');
    expect(up.status).toBe(200);
    expect(up.body.photoUrl).toMatch(/^\/api\/img\/partners\/par_1\?v=\d+$/);
    const img = await partnerPhoto(w.env, 'par_1');
    expect(img.headers.get('content-type')).toBe('image/webp');
    expect(img.headers.get('cache-control')).toContain('immutable');
    expect(new Uint8Array(await img.arrayBuffer())).toEqual(WEBP);
    // Pela rota pública completa o cache longo é mantido (o resto da API segue no-store).
    const viaApi = await handleApi(w.env, new Request(`https://app.test/api/img/partners/par_1`), {} as ExecutionContext);
    expect(viaApi.status).toBe(200);
    expect(await w.count("SELECT COUNT(*) n FROM audit_events WHERE action='PARTNER_PHOTO_UPLOADED'")).toBe(1);
    await admin(w, 'PUT', 'partners/par_1/photo', { url: 'https://exemplo.com/b.jpg' });
    expect(await w.count('SELECT COUNT(*) n FROM partner_photos')).toBe(0);
    expect((await partnerPhoto(w.env, 'par_1')).status).toBe(404);
    await admin(w, 'PUT', 'partners/par_1/photo', { url: null });
    expect(await w.count('SELECT COUNT(*) n FROM partners WHERE photo_url IS NULL')).toBe(1);
  });

  it('recusa arquivo que não é imagem, grande demais, link http e parceiro inexistente', async () => {
    const w = await world();
    expect((await upload(w, 'par_1', new TextEncoder().encode('<svg/>'), 'image/webp')).body.error).toBe('PHOTO_INVALID');
    const big = new Uint8Array(716801); big.set(JPEG);
    expect((await upload(w, 'par_1', big, 'image/jpeg')).body.error).toBe('PHOTO_TOO_BIG');
    expect((await admin(w, 'PUT', 'partners/par_1/photo', { url: 'http://exemplo.com/a.jpg' })).body.error).toBe('PHOTO_URL_INVALID');
    expect((await admin(w, 'PUT', 'partners/par_1/photo', { url: '/api/img/partners/par_1?v=1' })).body.error).toBe('PHOTO_URL_INVALID');
    expect((await upload(w, 'par_x', WEBP)).status).toBe(404);
    expect(await w.count('SELECT COUNT(*) n FROM partner_photos')).toBe(0);
  });

  it('a página de vendas recebe a foto do parceiro', async () => {
    const w = await world();
    await admin(w, 'PUT', 'partners/par_1/photo', { url: 'https://exemplo.com/a.jpg' });
    const r = await out(publicCatalog(w.env, req('GET', '/api/public/catalog?city=tres-lagoas')));
    expect(r.body.partners[0].photo).toBe('https://exemplo.com/a.jpg');
  });

  it('editar o parceiro pelo formulário não apaga a foto', async () => {
    const w = await world();
    await admin(w, 'PUT', 'partners/par_1/photo', { url: 'https://exemplo.com/a.jpg' });
    await admin(w, 'PUT', 'partners/par_1', { name: 'Bar do Zé', categoryId: 'cat_bares', active: true });
    expect(await w.count("SELECT COUNT(*) n FROM partners WHERE photo_url='https://exemplo.com/a.jpg'")).toBe(1);
  });
});

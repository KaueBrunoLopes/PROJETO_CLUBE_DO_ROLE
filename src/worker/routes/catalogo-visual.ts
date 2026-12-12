import { z } from 'zod';
import type { Env } from '../lib/env';
import { body, fail, json } from '../lib/http';
import type { Auth } from '../lib/auth';
import { audit } from '../lib/audit';
import { newId, now } from '../lib/util';
import { TICKET_CORES, isPhotoUrl } from '../../shared/categorias';

/** Categorias com cor do canhoto (DEC-055/057) e foto do parceiro (DEC-056). */
type Ctx = { env: Env; request: Request; auth: Auth; url: URL };

const CategoryInput = z.object({
  name: z.string().trim().min(2).max(60),
  sort: z.number().int().min(0).max(999).default(0),
  color: z.enum(TICKET_CORES).nullable().default(null),
});
export async function saveCategory({ env, request, auth }: Ctx, id?: string) {
  const i = await body(request, CategoryInput);
  const cid = id ?? newId('cat');
  try {
    if (id) {
      const r = await env.DB.prepare('UPDATE categories SET name=?,sort=?,color=? WHERE id=?').bind(i.name, i.sort, i.color, id).run();
      if (!r.meta.changes) fail(404, 'NOT_FOUND');
    } else await env.DB.prepare('INSERT INTO categories(id,name,sort,color) VALUES(?,?,?,?)').bind(cid, i.name, i.sort, i.color).run();
  } catch (e) {
    if (String((e as Error).message).includes('UNIQUE')) fail(409, 'CATEGORY_EXISTS');
    throw e;
  }
  await audit(env.DB, auth.user.id, id ? 'CATEGORY_UPDATED' : 'CATEGORY_CREATED', 'category', cid, i);
  return json({ id: cid });
}

export const PHOTO_MAX_BYTES = 716800;
type Mime = 'image/jpeg' | 'image/png' | 'image/webp';
/** Confere a assinatura do arquivo: o tipo declarado não basta. */
export function sniffImage(b: Uint8Array): Mime | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

async function partnerExists(env: Env, id: string) {
  if (!(await env.DB.prepare('SELECT 1 FROM partners WHERE id=?').bind(id).first())) fail(404, 'NOT_FOUND');
}

/** Foto do card (DEC-056) ou logo da faixa da venda (DEC-058): mesma regra, tabela e coluna próprias. */
type Kind = 'photo' | 'logo';
const KIND: Record<Kind, { table: string; col: string; url: (id: string, t: number) => string; ev: string }> = {
  photo: { table: 'partner_photos', col: 'photo_url', url: (id, t) => `/api/img/partners/${id}?v=${t}`, ev: 'PARTNER_PHOTO' },
  logo: { table: 'partner_logos', col: 'logo_url', url: (id, t) => `/api/img/partners/${id}/logo?v=${t}`, ev: 'PARTNER_LOGO' },
};

/** Envio pelo painel: corpo bruto da imagem (já reduzida no navegador). */
export async function uploadPartnerPhoto({ env, request, auth }: Ctx, id: string, kind: Kind = 'photo') {
  const k = KIND[kind];
  await partnerExists(env, id);
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > PHOTO_MAX_BYTES) fail(413, 'PHOTO_TOO_BIG');
  const buf = new Uint8Array(await request.arrayBuffer());
  if (!buf.length) fail(422, 'PHOTO_INVALID');
  if (buf.length > PHOTO_MAX_BYTES) fail(413, 'PHOTO_TOO_BIG');
  const mime = sniffImage(buf);
  if (!mime) fail(422, 'PHOTO_INVALID');
  const t = now();
  const url = k.url(id, t);
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO ${k.table}(partner_id,mime,data,bytes,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(partner_id) DO UPDATE SET mime=excluded.mime,data=excluded.data,bytes=excluded.bytes,updated_at=excluded.updated_at`)
      .bind(id, mime, buf, buf.length, t),
    env.DB.prepare(`UPDATE partners SET ${k.col}=?,updated_at=? WHERE id=?`).bind(url, t, id),
  ]);
  await audit(env.DB, auth.user.id, `${k.ev}_UPLOADED`, 'partner', id, { bytes: buf.length, mime });
  return json({ photoUrl: url });
}

/** Link externo (https) ou remoção (null). Trocar por link apaga a imagem enviada antes. */
export async function setPartnerPhotoUrl({ env, request, auth }: Ctx, id: string, kind: Kind = 'photo') {
  const k = KIND[kind];
  const i = await body(request, z.object({ url: z.string().trim().max(1000).nullable() }));
  await partnerExists(env, id);
  if (i.url !== null && (!isPhotoUrl(i.url) || i.url.startsWith('/'))) fail(422, 'PHOTO_URL_INVALID');
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM ${k.table} WHERE partner_id=?`).bind(id),
    env.DB.prepare(`UPDATE partners SET ${k.col}=?,updated_at=? WHERE id=?`).bind(i.url, now(), id),
  ]);
  await audit(env.DB, auth.user.id, i.url ? `${k.ev}_LINKED` : `${k.ev}_REMOVED`, 'partner', id);
  return json({ photoUrl: i.url });
}

/** DEC-058: liga/desliga o parceiro na faixa de logos da página de vendas. */
export async function setPartnerFeatured({ env, request, auth }: Ctx, id: string) {
  const i = await body(request, z.object({ on: z.boolean() }));
  await partnerExists(env, id);
  await env.DB.prepare('UPDATE partners SET featured=?,updated_at=? WHERE id=?').bind(i.on ? 1 : 0, now(), id).run();
  await audit(env.DB, auth.user.id, i.on ? 'PARTNER_FEATURED' : 'PARTNER_UNFEATURED', 'partner', id);
  return json({ featured: i.on });
}

/** Imagem pública do parceiro (fachada/prato ou logo do estabelecimento, sem dado pessoal). URL versionada: cache longo. */
export async function partnerPhoto(env: Env, id: string, kind: Kind = 'photo') {
  const r = await env.DB.prepare(`SELECT mime,data FROM ${KIND[kind].table} WHERE partner_id=?`).bind(id).first<{ mime: string; data: ArrayBuffer | Uint8Array | number[] }>();
  if (!r) return json({ error: 'NOT_FOUND' }, 404);
  const bytes = r.data instanceof Uint8Array ? r.data : Array.isArray(r.data) ? new Uint8Array(r.data) : new Uint8Array(r.data);
  return new Response(new Uint8Array(bytes).buffer as ArrayBuffer, {
    headers: { 'content-type': r.mime, 'cache-control': 'public, max-age=31536000, immutable', 'content-security-policy': "default-src 'none'; sandbox" },
  });
}

export function catalogoVisualRoute(ctx: Ctx, m: string, r0?: string, r1?: string, r2?: string): Promise<Response> | null {
  if (r0 === 'categories') { if (m === 'POST' && !r1) return saveCategory(ctx); if (m === 'PUT' && r1) return saveCategory(ctx, r1); }
  if (r0 === 'partners' && r1 && r2 === 'photo') { if (m === 'POST') return uploadPartnerPhoto(ctx, r1); if (m === 'PUT') return setPartnerPhotoUrl(ctx, r1); }
  if (r0 === 'partners' && r1 && r2 === 'logo') { if (m === 'POST') return uploadPartnerPhoto(ctx, r1, 'logo'); if (m === 'PUT') return setPartnerPhotoUrl(ctx, r1, 'logo'); }
  if (r0 === 'partners' && r1 && r2 === 'featured' && m === 'POST') return setPartnerFeatured(ctx, r1);
  return null;
}

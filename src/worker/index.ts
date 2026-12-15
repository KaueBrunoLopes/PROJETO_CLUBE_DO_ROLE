import type { Env } from './lib/env';
import { ApiError, json } from './lib/http';
import { checkOrigin, loadAuth } from './lib/auth';
import { drainAsaasInbox, reconcile } from './lib/billing';
import { drainOutbox, enqueueEmailStmt, layout } from './lib/email';
import { now } from './lib/util';
import { formatDate } from '../shared/schedule';
import * as A from './routes/auth';
import * as P from './routes/app';
import * as O from './routes/operator';
import { partnerPhoto } from './routes/catalogo-visual';
import { adminRoute } from './routes/admin';
import { partnerRepasseRoute } from './routes/repasse';
import * as I from './routes/indicadores';
import { asaasWebhook } from './routes/webhook';
import * as E from './routes/engajamento';
import * as EC from './routes/economia';
import { joinWaitlist } from './routes/venda';
import { createPartnerLead } from './routes/parceria';
import { memberRoteiros } from './routes/roteiros';
import { injectSeo, loadSeo, robotsTxt, sitemapXml } from './lib/seo';
import { appOrigin } from './lib/env';
import { drainPush, enqueueUserPushStmt, pushSetting } from './lib/push';
import { DEFAULT_MAP_STYLE } from '../shared/geo';
import { runInfra } from './lib/infra';
import { getEmailPref, setEmailPref, unsubscribeDo, unsubscribePage } from './routes/email-sair';
import { runAutomations } from './lib/clientes';

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  // geolocation=(self): "Perto de mim" (DEC-035); a posição fica só no aparelho (DEC-037).
  'Permissions-Policy': 'camera=(self), geolocation=(self), microphone=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};

/**
 * Política de conteúdo das páginas: só scripts do próprio site e do Turnstile; mapa, fotos externas (https) e
 * o desafio anti-robô são as únicas origens de fora. Estilos inline ficam liberados (React usa style={...}).
 */
export function contentSecurityPolicy(env: Pick<Env, 'MAP_STYLE_URL'>): string {
  let map = '';
  try { map = new URL(env.MAP_STYLE_URL || DEFAULT_MAP_STYLE).origin; } catch { /* sem mapa externo */ }
  const turnstile = 'https://challenges.cloudflare.com';
  return [
    "default-src 'self'",
    `script-src 'self' ${turnstile}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src 'self' ${turnstile}${map ? ` ${map}` : ''}`,
    "worker-src 'self' blob:",
    "child-src 'self' blob:",
    `frame-src ${turnstile}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

function secured(r: Response, api: boolean, env?: Env): Response {
  const headers = new Headers(r.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v);
  if (!api && env && headers.get('content-type')?.includes('text/html')) headers.set('Content-Security-Policy', contentSecurityPolicy(env));
  // Só a foto do parceiro (URL versionada) pode ficar em cache; o resto da API nunca.
  if (api && !(r.ok && r.headers.get('cache-control')?.startsWith('public') && r.headers.get('content-type')?.startsWith('image/'))) headers.set('Cache-Control', 'no-store');
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers });
}

type Handler = (env: Env, request: Request, m: string[], ctx: ExecutionContext) => Promise<Response>;
const routes: Array<[string, RegExp, Handler]> = [];
const on = (method: string, pattern: string, h: Handler) => routes.push([method, new RegExp(`^${pattern}$`), h]);
const withAuth = (h: (env: Env, request: Request, auth: Awaited<ReturnType<typeof loadAuth>>, m: string[]) => Promise<Response>): Handler =>
  async (env, request, m) => h(env, request, await loadAuth(env, request), m);

on('GET', '/api/health', async env => json({ status: 'ok', env: env.APP_ENV }));
on('GET', '/api/img/partners/([A-Za-z0-9_-]+)', (env, _r, m) => partnerPhoto(env, m[1]!));
on('GET', '/api/img/partners/([A-Za-z0-9_-]+)/logo', (env, _r, m) => partnerPhoto(env, m[1]!, 'logo'));
on('GET', '/api/public/config', env => P.publicConfig(env));
on('GET', '/api/public/cities', env => P.publicCities(env));
on('GET', '/api/public/landing', env => P.publicLanding(env));
on('GET', '/api/public/catalog', (env, r) => P.publicCatalog(env, r));
on('POST', '/api/public/visit', (env, r) => I.countVisit(env, r));
on('POST', '/api/public/waitlist', (env, r) => joinWaitlist(env, r));
on('POST', '/api/public/partner-lead', (env, r) => createPartnerLead(env, r));

on('POST', '/api/auth/email/start', (env, r) => A.startEmailLogin(env, r));
on('POST', '/api/auth/email/verify', (env, r) => A.verifyEmailLogin(env, r));
on('GET', '/api/auth/google/start', (env, r) => A.googleStart(env, r));
on('GET', '/api/auth/google/callback', (env, r) => A.googleCallback(env, r));
on('POST', '/api/auth/logout', withAuth((env, _r, a) => A.logout(env, a)));
on('POST', '/api/auth/terms', withAuth((env, r, a) => A.acceptTerms(env, r, a)));
on('POST', '/api/auth/mfa/setup', withAuth((env, _r, a) => A.mfaSetup(env, a)));
on('POST', '/api/auth/mfa/verify', withAuth((env, r, a) => A.mfaVerify(env, r, a)));

on('GET', '/api/me', withAuth((env, _r, a) => P.me(env, a)));
on('POST', '/api/purchases/quote', withAuth((env, r, a) => P.quotePurchase(env, r, a)));
on('POST', '/api/purchases', withAuth((env, r, a) => P.createPurchase(env, r, a)));
on('GET', '/api/purchases', withAuth((env, _r, a) => P.myPurchases(env, a)));
on('GET', '/api/purchases/([A-Za-z0-9_-]+)', withAuth((env, _r, a, m) => P.purchaseStatus(env, a, m[1]!)));
on('POST', '/api/purchases/([A-Za-z0-9_-]+)/cancel', withAuth((env, r, a, m) => P.cancelPurchase(env, r, a, m[1]!)));
on('POST', '/api/gifts/redeem', withAuth((env, r, a) => P.giftRedeem(env, r, a)));
on('GET', '/api/offers', withAuth((env, r, a) => P.memberOffers(env, r, a)));
on('POST', '/api/offers/([A-Za-z0-9_-]+)/challenge', withAuth((env, r, a, m) => P.createChallenge(env, r, a, m[1]!)));
on('GET', '/api/challenges/([A-Za-z0-9_-]+)', withAuth((env, _r, a, m) => P.challengeStatus(env, a, m[1]!)));
on('GET', '/api/roteiros', withAuth((env, r, a) => memberRoteiros(env, r, a)));
on('GET', '/api/redemptions', withAuth((env, _r, a) => P.myRedemptions(env, a)));
on('POST', '/api/redemptions/([A-Za-z0-9_-]+)/feedback', withAuth((env, r, a, m) => EC.saveFeedback(env, r, a, m[1]!)));
on('GET', '/api/economia', withAuth((env, _r, a) => EC.myEconomy(env, a)));
on('POST', '/api/favorites/([A-Za-z0-9_-]+)', withAuth((env, r, a, m) => E.setFavorite(env, r, a, m[1]!)));
on('POST', '/api/suggestions', withAuth((env, r, a) => E.suggestPlace(env, r, a)));
on('GET', '/api/push/key', withAuth((env, _r, a) => E.pushKey(env, a)));
on('POST', '/api/push/subscribe', withAuth((env, r, a) => E.pushSubscribe(env, r, a)));
on('POST', '/api/push/unsubscribe', withAuth((env, r, a) => E.pushUnsubscribe(env, r, a)));

on('GET', '/api/operator/me', withAuth((env, _r, a) => O.operatorMe(env, a)));
on('POST', '/api/operator/lookup', withAuth((env, r, a) => O.operatorLookup(env, r, a)));
on('POST', '/api/operator/confirm', withAuth((env, r, a) => O.operatorConfirm(env, r, a)));
on('GET', '/api/operator/history', withAuth((env, r, a) => O.operatorHistory(env, r, a)));
on('GET', '/api/operator/stats', withAuth((env, r, a) => I.operatorStats(env, r, a)));

on('GET', '/api/me/email', withAuth((env, _r, a) => getEmailPref(env, a)));
on('POST', '/api/me/email', withAuth((env, r, a) => setEmailPref(env, r, a)));
on('GET', '/api/email/sair', (env, r) => unsubscribePage(env, r));
on('POST', '/api/email/sair', (env, r) => unsubscribeDo(env, r));

on('POST', '/api/webhooks/asaas', (env, r, _m, ctx) => asaasWebhook(env, r, ctx, () => drainAsaasInbox(env, 5)));

// Só local: caixa de e-mails de desenvolvimento (códigos de login nos testes E2E).
on('GET', '/api/dev/mail', async env => {
  if (env.APP_ENV !== 'local') return json({ error: 'NOT_FOUND' }, 404);
  const rows = await env.DB.prepare("SELECT payload_json,created_at FROM outbox WHERE kind='DEV_MAIL' ORDER BY created_at DESC LIMIT 20").all<{ payload_json: string; created_at: number }>();
  return json({ mails: rows.results.map(r => ({ ...JSON.parse(r.payload_json), at: r.created_at })) });
});

export async function handleApi(env: Env, request: Request, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  try {
    if (env.APP_ENV !== 'local' && !env.DATA_ENC_KEY) return json({ error: 'NOT_CONFIGURED' }, 503);
    // Descadastro em um clique vem do provedor de e-mail (sem Origin); a autorização é o token assinado do link.
    if (!url.pathname.startsWith('/api/webhooks/') && url.pathname !== '/api/email/sair') checkOrigin(env, request);
    if (url.pathname.startsWith('/api/admin/')) {
      const r = await adminRoute(env, request, await loadAuth(env, request), url.pathname);
      return r ?? json({ error: 'NOT_FOUND' }, 404);
    }
    if (url.pathname.startsWith('/api/repasse/')) {
      const r = await partnerRepasseRoute(env, request, await loadAuth(env, request), url.pathname);
      return r ?? json({ error: 'NOT_FOUND' }, 404);
    }
    let methodMismatch = false;
    for (const [method, re, h] of routes) {
      const m = re.exec(url.pathname);
      if (!m) continue;
      if (method !== request.method) { methodMismatch = true; continue; }
      return await h(env, request, m, ctx);
    }
    return json({ error: methodMismatch ? 'METHOD' : 'NOT_FOUND' }, methodMismatch ? 405 : 404);
  } catch (e) {
    if (e instanceof ApiError) return json({ error: e.code, detail: e.detail ?? undefined }, e.status);
    console.error('unhandled', url.pathname, (e as Error)?.message);
    return json({ error: 'INTERNAL' }, 500);
  }
}

/** Aviso de vencimento (DEC-011): ~15 dias antes do fim, uma vez por direito. */
export async function queueExpiryNotices(env: Env, days = 15): Promise<number> {
  const t = now();
  const rows = await env.DB.prepare(
    `SELECT e.id,e.user_id,e.valid_until,u.email,u.name,c.name city,c.timezone FROM entitlements e JOIN users u ON u.id=e.user_id JOIN cities c ON c.id=e.city_id
     WHERE e.status='ACTIVE' AND e.valid_until>? AND e.valid_until<=? LIMIT 200`,
  ).bind(t, t + days * 86400000).all<{ id: string; user_id: string; valid_until: number; email: string; name: string | null; city: string; timezone: string }>();
  if (!rows.results.length) return 0;
  // DEC-045: também por notificação, se o tipo estiver ligado no painel (a deduplicação evita repetir a cada rodada).
  const push = await pushSetting(env, 'push_expiry');
  await env.DB.batch(rows.results.flatMap(r => {
    const m = layout('Seu Clube do Rolê está perto de vencer', [
      `Olá${r.name ? `, ${r.name.split(' ')[0]}` : ''}!`,
      `Seu acesso ao Clube do Rolê ${r.city} vale até ${formatDate(r.valid_until - 1, r.timezone)}.`,
      'Aproveite os benefícios e fique de olho na próxima edição.',
    ]);
    const mail = enqueueEmailStmt(env.DB, 'EXPIRY_NOTICE', `expiry:${r.id}`, { to: r.email, subject: 'Seu Clube do Rolê está perto de vencer', ...m });
    return push ? [mail, enqueueUserPushStmt(env.DB, r.user_id, `pushexp:${r.id}`, { title: 'Seu Clube do Rolê está perto de vencer', body: `Vale até ${formatDate(r.valid_until - 1, r.timezone)}. Aproveite os cupons que faltam!`, url: '/#/conta', tag: 'vencimento' })] : [mail];
  }));
  return rows.results.length;
}

/** Limpeza de dados temporários (códigos de login, sessões vencidas, janelas de limite). */
export async function cleanup(env: Env) {
  const t = now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM login_codes WHERE expires_at<?').bind(t - 86400000),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at<? OR revoked_at<?').bind(t, t - 86400000),
    env.DB.prepare('DELETE FROM rate_limits WHERE window_start<?').bind(t - 86400000),
  ]);
}

/** Fora de produção, nada entra no Google (DEC-049 item 7): cabeçalho em todas as respostas. */
function noindex(env: Env, r: Response): Response {
  if (env.APP_ENV === 'production') return r;
  const h = new Headers(r.headers); h.set('X-Robots-Tag', 'noindex, nofollow');
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
}

/** "/" recebe as metatags de compartilhamento/Google; robots.txt e sitemap.xml variam por ambiente. */
async function serveAsset(env: Env, request: Request, url: URL): Promise<Response> {
  const production = env.APP_ENV === 'production';
  const origin = appOrigin(env, request);
  const text = (body: string, type: string) => new Response(body, { headers: { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'public, max-age=3600' } });
  if (url.pathname === '/robots.txt') return text(robotsTxt(origin, production), 'text/plain');
  if (url.pathname === '/sitemap.xml') return production ? text(sitemapXml(origin), 'application/xml') : new Response('Not found', { status: 404 });
  const res = await env.ASSETS!.fetch(request);
  if ((url.pathname !== '/' && url.pathname !== '/index.html') || request.method !== 'GET' || !res.ok || !res.headers.get('content-type')?.includes('text/html')) return res;
  try {
    const [source, metadata] = await Promise.all([res.text(), loadSeo(env)]);
    const html = injectSeo(source, metadata, origin, production);
    const h = new Headers(res.headers); h.delete('content-length'); h.delete('etag'); h.set('cache-control', 'no-cache');
    return new Response(html, { status: res.status, headers: h });
  } catch (e) {
    console.error('seo', (e as Error)?.message);
    return env.ASSETS!.fetch(request);
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (env.MAINTENANCE_MODE === '1') {
      const headers = { 'Retry-After': '300', 'Cache-Control': 'no-store' };
      if (url.pathname.startsWith('/api/')) return secured(json({ error: 'MAINTENANCE' }, 503, headers), true);
      return secured(noindex(env, new Response('Clube do Rolê em manutenção. Tente novamente em alguns minutos.', { status: 503, headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' } })), false, env);
    }
    if (url.pathname.startsWith('/api/')) return secured(await handleApi(env, request, ctx), true);
    if (!env.ASSETS) return secured(json({ error: 'NOT_FOUND' }, 404), true);
    return secured(noindex(env, await serveAsset(env, request, url)), false, env);
  },
  async scheduled(_c: ScheduledController, env: Env, ctx: ExecutionContext) {
    if (env.MAINTENANCE_MODE === '1') return;
    const step = (name: string, f: () => Promise<unknown>) => f().catch(e => console.error('cron', name, (e as Error)?.message));
    ctx.waitUntil((async () => {
      await step('inbox', () => drainAsaasInbox(env, 50));
      await step('reconcile', () => reconcile(env, 30));
      await step('expiry', () => queueExpiryNotices(env));
      // Uso da Cloudflare e avisos (DEC-062): no máximo uma leitura por hora; antes da fila para o aviso sair na mesma rodada.
      await step('infra', () => runInfra(env));
      await step('automacoes', () => runAutomations(env));
      await step('outbox', () => drainOutbox(env, 50));
      await step('push', () => drainPush(env, 40));
      await step('cleanup', () => cleanup(env));
    })());
  },
} satisfies ExportedHandler<Env>;

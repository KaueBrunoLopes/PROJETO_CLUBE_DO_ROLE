import { z } from 'zod';
import type { Env } from '../lib/env';
import { body, json } from '../lib/http';
import type { Auth } from '../lib/auth';
import { auditStmt } from '../lib/audit';
import { rateLimit } from '../lib/ratelimit';
import { now } from '../lib/util';
import { LIMITS, infraSettings, runInfra, type Snapshot } from '../lib/infra';

/** Painel "Uso e limites" (DEC-062): métricas da Cloudflare contra o plano, avisos e configuração. */
type Ctx = { env: Env; request: Request; auth: Auth; url: URL };

export async function getInfra({ env }: Ctx) {
  const [settings, snaps, alerts] = await Promise.all([
    infraSettings(env),
    env.DB.prepare('SELECT data_json FROM infra_snapshots ORDER BY taken_at DESC LIMIT 1').all<{ data_json: string }>(),
    env.DB.prepare('SELECT id,metric,level,message,created_at,seen_at FROM infra_alerts ORDER BY created_at DESC LIMIT 50').all(),
  ]);
  const snapshot = snaps.results[0] ? (JSON.parse(snaps.results[0].data_json) as Snapshot) : null;
  return json({
    settings,
    configured: { token: !!env.CF_ANALYTICS_TOKEN, account: !!env.CF_ACCOUNT_ID },
    env: env.APP_ENV,
    snapshot,
    alerts: alerts.results,
    limits: LIMITS,
  });
}

/** Leitura na hora (botão "Atualizar agora"); limitada para não virar fonte de consumo. */
export async function refreshInfra({ env, auth }: Ctx) {
  await rateLimit(env.DB, `infra:${auth.user.id}`, 4, 5 * 60000);
  const snapshot = await runInfra(env, { force: true });
  return json({ snapshot });
}

/** Contagem leve para a faixa de aviso no topo do painel. */
export async function openInfraAlerts({ env }: Ctx) {
  const r = await env.DB.prepare("SELECT COUNT(*) n,SUM(level='CRIT') crit,MAX(created_at) last FROM infra_alerts WHERE seen_at IS NULL AND created_at>?")
    .bind(now() - 7 * 86400000).first<{ n: number; crit: number | null; last: number | null }>();
  const top = r?.n ? await env.DB.prepare('SELECT message,level FROM infra_alerts WHERE seen_at IS NULL ORDER BY level=\'CRIT\' DESC, created_at DESC LIMIT 1').first<{ message: string; level: string }>() : null;
  return json({ open: r?.n ?? 0, crit: r?.crit ?? 0, top });
}

export async function markInfraSeen({ env, auth }: Ctx) {
  await env.DB.batch([
    env.DB.prepare('UPDATE infra_alerts SET seen_at=?,seen_by=? WHERE seen_at IS NULL').bind(now(), auth.user.id),
    auditStmt(env.DB, auth.user.id, 'INFRA_ALERTS_SEEN', 'settings', 'infra', {}),
  ]);
  return json({ ok: true });
}

const Input = z.object({
  plan: z.enum(['free', 'paid']),
  warnPct: z.number().int().min(10).max(99),
  critPct: z.number().int().min(20).max(100),
  notifyEmail: z.boolean(), notifyPush: z.boolean(),
  cycleDay: z.number().int().min(1).max(28),
  emailDayLimit: z.number().int().min(1).max(1_000_000),
  emailMonthLimit: z.number().int().min(1).max(10_000_000),
}).refine(v => v.critPct > v.warnPct, { message: 'O nível crítico precisa ser maior que o de atenção', path: ['critPct'] });

export async function setInfraSettings({ env, request, auth }: Ctx) {
  const i = await body(request, Input);
  const t = now();
  const kv: Array<[string, string]> = [
    ['infra_plan', i.plan], ['infra_warn_pct', String(i.warnPct)], ['infra_crit_pct', String(i.critPct)],
    ['infra_notify_email', i.notifyEmail ? '1' : '0'], ['infra_notify_push', i.notifyPush ? '1' : '0'], ['infra_cycle_day', String(i.cycleDay)],
    ['infra_email_day_limit', String(i.emailDayLimit)], ['infra_email_month_limit', String(i.emailMonthLimit)],
  ];
  await env.DB.batch([
    ...kv.map(([k, v]) => env.DB.prepare('INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at').bind(k, v, t)),
    auditStmt(env.DB, auth.user.id, 'INFRA_SETTINGS', 'settings', 'infra', i),
  ]);
  return json({ ok: true });
}

export function adminInfraRoute(ctx: Ctx, m: string, r0?: string, r1?: string): Promise<Response> | null {
  if (r0 === 'infra') {
    if (m === 'GET' && !r1) return getInfra(ctx);
    if (m === 'POST' && r1 === 'refresh') return refreshInfra(ctx);
    if (m === 'GET' && r1 === 'open') return openInfraAlerts(ctx);
    if (m === 'POST' && r1 === 'seen') return markInfraSeen(ctx);
  }
  if (r0 === 'settings' && r1 === 'infra' && m === 'POST') return setInfraSettings(ctx);
  return null;
}

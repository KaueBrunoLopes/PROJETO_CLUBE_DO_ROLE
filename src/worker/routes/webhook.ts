import { z } from 'zod';
import { secretMatches, readBoundedJson } from '../../core/security';
import type { Env } from '../lib/env';
import { json } from '../lib/http';
import { now } from '../lib/util';

const Event = z.object({
  id: z.string().min(1).max(200),
  event: z.string().regex(/^(PAYMENT|CHECKOUT)_[A-Z_]+$/).max(100),
  payment: z.object({ id: z.string().regex(/^pay_[A-Za-z0-9_-]{1,120}$/) }).passthrough().optional(),
  checkout: z.object({ id: z.string().min(1).max(128) }).passthrough().optional(),
}).passthrough();

/** Recebe, autentica, deduplica e grava antes de responder. Não concede nada: o processamento reconsulta o Asaas. */
export async function asaasWebhook(env: Env, request: Request, ctx?: ExecutionContext, process?: () => Promise<unknown>): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'METHOD' }, 405);
  if (!(await secretMatches(env.ASAAS_WEBHOOK_TOKEN, request.headers.get('asaas-access-token')))) return json({ error: 'UNAUTHORIZED' }, 401);
  let raw: unknown;
  try { raw = await readBoundedJson(request, 131072); } catch { return json({ error: 'INVALID_BODY' }, 400); }
  const r = Event.safeParse(raw);
  if (!r.success) return json({ error: 'INVALID_EVENT' }, 400);
  const ev = r.data;
  const objectId = ev.event.startsWith('PAYMENT_') ? ev.payment?.id : ev.checkout?.id;
  if (!objectId) return json({ error: 'INVALID_EVENT' }, 400);
  await env.DB.prepare('INSERT INTO asaas_events(event_id,event_type,object_id,environment,received_at) VALUES(?,?,?,?,?) ON CONFLICT(event_id) DO NOTHING')
    .bind(ev.id, ev.event, objectId, env.APP_ENV, now()).run();
  const stored = await env.DB.prepare('SELECT event_type,object_id FROM asaas_events WHERE event_id=?').bind(ev.id).first<{ event_type: string; object_id: string }>();
  if (!stored || stored.event_type !== ev.event || stored.object_id !== objectId) return json({ error: 'EVENT_CONFLICT' }, 409);
  if (process) { const p = process().catch(() => undefined); if (ctx) ctx.waitUntil(p); else await p; }
  return json({ received: true });
}

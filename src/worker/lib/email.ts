import type { Env } from './env';
import { newId, now } from './util';
export type Email = { to: string; subject: string; text: string; html?: string; headers?: Record<string, string> };

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export function layout(title: string, paragraphs: string[]): { text: string; html: string } {
  const text = [title, '', ...paragraphs, '', 'Clube do Rolê'].join('\n');
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#140d0a"><h2 style="color:#e5481c">${esc(title)}</h2>${paragraphs.map(p => `<p>${esc(p)}</p>`).join('')}<p style="color:#6a5d55;font-size:12px">Clube do Rolê · mensagem automática</p></div>`;
  return { text, html };
}

/** Tolera sobra de pontuação ao colar o remetente (ex.: "Nome <a@b.com>." vira "Nome <a@b.com>"). */
export function cleanFrom(v: string): string {
  return v.trim().replace(/^["']|["']$/g, '').replace(/(>|[a-z0-9])[\s.,;]+$/i, '$1');
}

/** Contador próprio de e-mails enviados por dia UTC (cota do provedor; painel Uso e limites, DEC-062). */
export function countEmailStmt(db: D1Database, t = now()) {
  return db.prepare("INSERT INTO infra_counters(day,key,n) VALUES(?,'email',1) ON CONFLICT(day,key) DO UPDATE SET n=n+1").bind(new Date(t).toISOString().slice(0, 10));
}

/** Envio direto. Provedores: "dev" (só local, guarda na outbox para inspeção) e "resend" (HTTP). */
export async function sendEmail(env: Env, msg: Email): Promise<void> {
  const provider = env.EMAIL_PROVIDER ?? (env.APP_ENV === 'local' ? 'dev' : undefined);
  if (provider === 'dev') {
    if (env.APP_ENV !== 'local') throw new Error('EMAIL_DEV_PROVIDER_NOT_ALLOWED');
    await env.DB.prepare('INSERT INTO outbox(id,kind,payload_json,status,next_attempt_at,created_at,sent_at) VALUES(?,?,?,?,?,?,?)')
      .bind(newId('dev'), 'DEV_MAIL', JSON.stringify(msg), 'SENT', now(), now(), now()).run();
    return;
  }
  if (provider === 'resend') {
    if (!env.EMAIL_API_KEY || !env.EMAIL_FROM) throw new Error('EMAIL_NOT_CONFIGURED');
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.EMAIL_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: cleanFrom(env.EMAIL_FROM), to: [msg.to], subject: msg.subject, text: msg.text, html: msg.html, ...(msg.headers ? { headers: msg.headers } : {}) }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) {
      // Motivo do provedor nos logs do Worker (sem o destinatário nem o conteúdo).
      const detail = (await r.text().catch(() => '')).slice(0, 300);
      console.error('email_send_failed', r.status, detail);
      throw new Error(`EMAIL_SEND_FAILED_${r.status}`);
    }
    // Conta para a cota do provedor (painel Uso e limites); falha aqui não desfaz o envio.
    await countEmailStmt(env.DB).run().catch(() => undefined);
    return;
  }
  throw new Error('EMAIL_NOT_CONFIGURED');
}

/** Enfileira e-mail não sensível (recibos, avisos). Código de login nunca passa pela outbox. */
export function enqueueEmailStmt(db: D1Database, kind: string, dedupeKey: string | null, msg: Email) {
  return db.prepare('INSERT INTO outbox(id,kind,dedupe_key,payload_json,next_attempt_at,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(dedupe_key) DO NOTHING')
    .bind(newId('out'), kind, dedupeKey, JSON.stringify(msg), now(), now());
}

/** E-mails de novidades/lembretes (campanhas) respeitam o limite diário do painel; os necessários (recibo, vencimento) saem sempre e primeiro. */
export const CAMPAIGN_KIND = 'CAMPAIGN_EMAIL';
export async function emailsSentToday(env: Env, t = now()): Promise<number> {
  const day = t - (t % 86400000); // dia UTC, como a cota do provedor
  const r = await env.DB.prepare("SELECT COUNT(*) n FROM outbox WHERE kind NOT IN ('PUSH','DEV_MAIL') AND status='SENT' AND sent_at>=?").bind(day).first<{ n: number }>();
  return r?.n ?? 0;
}
export async function emailDailyLimit(env: Env): Promise<number> {
  const r = await env.DB.prepare("SELECT value FROM settings WHERE key='email_daily_limit'").first<{ value: string }>();
  const n = Number(r?.value ?? 80);
  return Number.isFinite(n) && n >= 0 ? n : 80;
}

export async function drainOutbox(env: Env, max = 20): Promise<number> {
  const room = Math.max(0, (await emailDailyLimit(env)) - (await emailsSentToday(env)));
  const rows = await env.DB.prepare(
    `SELECT id,kind,payload_json,attempts FROM outbox WHERE kind<>'PUSH' AND status='PENDING' AND next_attempt_at<=? AND (kind<>'${CAMPAIGN_KIND}' OR ?>0)
     ORDER BY CASE WHEN kind='${CAMPAIGN_KIND}' THEN 1 ELSE 0 END,next_attempt_at LIMIT ?`)
    .bind(now(), room, max).all<{ id: string; kind: string; payload_json: string; attempts: number }>();
  let sent = 0, budget = room;
  for (const row of rows.results) {
    if (row.kind === CAMPAIGN_KIND && budget <= 0) break;
    try {
      await sendEmail(env, JSON.parse(row.payload_json) as Email);
      await env.DB.prepare("UPDATE outbox SET status='SENT',sent_at=?,attempts=attempts+1 WHERE id=?").bind(now(), row.id).run();
      sent++; budget--;
    } catch (e) {
      const attempts = row.attempts + 1;
      const status = attempts >= 8 ? 'FAILED' : 'PENDING';
      await env.DB.prepare('UPDATE outbox SET status=?,attempts=?,next_attempt_at=?,last_error=? WHERE id=?')
        .bind(status, attempts, now() + Math.min(2 ** attempts * 60000, 6 * 3600000), String((e as Error).message).slice(0, 200), row.id).run();
    }
  }
  return sent;
}

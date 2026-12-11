import type { Env } from './env';
import { newId, now } from './util';
export type Email = { to: string; subject: string; text: string; html?: string };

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
      body: JSON.stringify({ from: cleanFrom(env.EMAIL_FROM), to: [msg.to], subject: msg.subject, text: msg.text, html: msg.html }),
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

export async function drainOutbox(env: Env, max = 20): Promise<number> {
  const rows = await env.DB.prepare("SELECT id,payload_json,attempts FROM outbox WHERE kind<>'PUSH' AND status='PENDING' AND next_attempt_at<=? ORDER BY next_attempt_at LIMIT ?")
    .bind(now(), max).all<{ id: string; payload_json: string; attempts: number }>();
  let sent = 0;
  for (const row of rows.results) {
    try {
      await sendEmail(env, JSON.parse(row.payload_json) as Email);
      await env.DB.prepare("UPDATE outbox SET status='SENT',sent_at=?,attempts=attempts+1 WHERE id=?").bind(now(), row.id).run();
      sent++;
    } catch (e) {
      const attempts = row.attempts + 1;
      const status = attempts >= 8 ? 'FAILED' : 'PENDING';
      await env.DB.prepare('UPDATE outbox SET status=?,attempts=?,next_attempt_at=?,last_error=? WHERE id=?')
        .bind(status, attempts, now() + Math.min(2 ** attempts * 60000, 6 * 3600000), String((e as Error).message).slice(0, 200), row.id).run();
    }
  }
  return sent;
}

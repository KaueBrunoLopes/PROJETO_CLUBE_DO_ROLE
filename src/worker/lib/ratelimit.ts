import { fail } from './http';
/** Janela fixa simples no D1. Suficiente para o volume de uma cidade; falha fechada ao estourar. */
export async function rateLimit(db: D1Database, key: string, max: number, windowMs: number, nowMs = Date.now()) {
  const start = nowMs - (nowMs % windowMs);
  const row = await db.prepare(
    `INSERT INTO rate_limits(key,window_start,count) VALUES(?,?,1)
     ON CONFLICT(key) DO UPDATE SET count=CASE WHEN window_start=excluded.window_start THEN count+1 ELSE 1 END, window_start=excluded.window_start
     RETURNING count`).bind(key, start).first<{ count: number }>();
  if ((row?.count ?? 0) > max) fail(429, 'RATE_LIMITED');
}

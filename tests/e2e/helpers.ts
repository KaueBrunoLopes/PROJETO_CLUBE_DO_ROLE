import { expect, type Page } from '@playwright/test';
import { createHmac } from 'node:crypto';

/** Entra pelo código de e-mail; em ambiente local o "e-mail" fica em /api/dev/mail. */
export async function login(page: Page, email: string, start = '/#/conta') {
  await page.goto(start);
  await page.getByLabel('Seu e-mail').fill(email);
  await page.getByRole('button', { name: 'Receber código' }).click();
  await expect(page.getByLabel('Código')).toBeVisible();
  const mails = (await (await page.request.get('/api/dev/mail')).json()) as { mails: Array<{ to: string; subject: string }> };
  const code = /(\d{6})/.exec(mails.mails.find(m => m.to === email)!.subject)![1]!;
  await page.getByLabel('Código').fill(code);
  await page.getByRole('button', { name: 'Entrar' }).click();
  // O login revalida a sessão no próprio app: espera o formulário sumir antes de seguir.
  await expect(page.getByLabel('Seu e-mail')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Entrar' })).toHaveCount(0);
}

export function totp(secret: string, at = Date.now()) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret) bits += A.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(Array.from({ length: Math.floor(bits.length / 8) }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2)));
  const step = Math.floor(at / 30000);
  const msg = Buffer.alloc(8);
  msg.writeUInt32BE(Math.floor(step / 2 ** 32), 0);
  msg.writeUInt32BE(step >>> 0, 4);
  const h = createHmac('sha1', key).update(msg).digest();
  const o = h[h.length - 1]! & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}

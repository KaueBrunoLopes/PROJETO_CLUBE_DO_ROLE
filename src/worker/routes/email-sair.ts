import { z } from 'zod';
import type { Env } from '../lib/env';
import { body, json } from '../lib/http';
import { type Auth, requireUser } from '../lib/auth';
import { auditStmt } from '../lib/audit';
import { now } from '../lib/util';
import { checkUnsubscribeToken } from '../lib/clientes';

/**
 * Descadastro de e-mails de novidades e lembretes (link em toda mensagem, sem login) e chave na conta do cliente.
 * Os e-mails necessários (código de login, recibo, aviso de vencimento) continuam.
 */
const page = (title: string, text: string, form = '') => new Response(
  `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head>`
  + `<body style="font-family:Arial,sans-serif;max-width:480px;margin:48px auto;padding:0 20px;color:#140d0a"><h1 style="color:#e5481c;font-size:22px">${title}</h1><p>${text}</p>${form}<p style="margin-top:32px"><a href="/" style="color:#e5481c">Voltar ao Clube do Rolê</a></p></body></html>`,
  { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });

function params(request: Request) {
  const u = new URL(request.url);
  return { userId: (u.searchParams.get('u') ?? '').slice(0, 64), token: (u.searchParams.get('s') ?? '').slice(0, 64) };
}

/** GET só mostra o botão: leitores de e-mail que abrem links sozinhos não descadastram ninguém. */
export async function unsubscribePage(env: Env, request: Request) {
  const { userId, token } = params(request);
  if (!userId || !(await checkUnsubscribeToken(env, userId, token))) return page('Link inválido', 'Este link de descadastro não é válido. Você também pode desligar os e-mails em Minha conta.');
  const esc = (s: string) => s.replace(/[&<>"']/g, '');
  return page('Parar de receber novidades por e-mail?', 'Você deixa de receber novidades e lembretes do Clube do Rolê por e-mail. Mensagens necessárias, como o código de acesso e recibos, continuam.',
    `<form method="post" action="/api/email/sair?u=${encodeURIComponent(esc(userId))}&s=${encodeURIComponent(esc(token))}"><button style="background:#e5481c;color:#fff;border:0;border-radius:999px;padding:12px 20px;font-weight:bold;font-size:16px">Sim, parar de receber</button></form>`);
}

/** POST do botão acima e do descadastro em um clique dos provedores de e-mail (List-Unsubscribe-Post). */
export async function unsubscribeDo(env: Env, request: Request) {
  const { userId, token } = params(request);
  if (!userId || !(await checkUnsubscribeToken(env, userId, token))) return page('Link inválido', 'Este link de descadastro não é válido.');
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET email_opt_out_at=COALESCE(email_opt_out_at,?) WHERE id=?').bind(now(), userId),
    auditStmt(env.DB, userId, 'EMAIL_OPT_OUT', 'user', userId, { via: 'link' }),
  ]);
  return page('Pronto', 'Você não vai mais receber novidades e lembretes por e-mail. Se mudar de ideia, é só ligar de novo em Minha conta.');
}

export async function getEmailPref(env: Env, auth: Auth | null) {
  const a = requireUser(auth);
  const r = await env.DB.prepare('SELECT email_opt_out_at FROM users WHERE id=?').bind(a.user.id).first<{ email_opt_out_at: number | null }>();
  return json({ marketing: !r?.email_opt_out_at });
}
export async function setEmailPref(env: Env, request: Request, auth: Auth | null) {
  const a = requireUser(auth);
  const i = await body(request, z.object({ marketing: z.boolean() }));
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET email_opt_out_at=? WHERE id=?').bind(i.marketing ? null : now(), a.user.id),
    auditStmt(env.DB, a.user.id, i.marketing ? 'EMAIL_OPT_IN' : 'EMAIL_OPT_OUT', 'user', a.user.id, { via: 'conta' }),
  ]);
  return json({ marketing: i.marketing });
}

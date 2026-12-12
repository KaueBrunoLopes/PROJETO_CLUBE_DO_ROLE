import { describe, expect, it } from 'vitest';
import { DAY, world, type World } from '../helpers/fixtures';
import { adminRoute } from '../../src/worker/routes/admin';
import { confirmRedemption, issueChallenge } from '../../src/worker/lib/redeem';
import {
  checkUnsubscribeToken, filterSubscribers, loadCheckouts, loadNoPurchase, loadSubscribers, renderText, runAutomations, sendCampaign, unsubscribeToken, type Person,
} from '../../src/worker/lib/clientes';
import { drainOutbox } from '../../src/worker/lib/email';
import { unsubscribeDo, unsubscribePage, setEmailPref } from '../../src/worker/routes/email-sair';
import { handleApi } from '../../src/worker/index';
import { localDateToEpoch } from '../../src/shared/schedule';
import { ApiError } from '../../src/worker/lib/http';
import type { Auth } from '../../src/worker/lib/auth';

const adm: Auth = { user: { id: 'usr_adm', email: 'adm@example.com', name: 'Admin', blocked_at: null }, session: { token_hash: 'x', user_id: 'usr_adm', expires_at: Date.now() + 1e9, mfa_at: Date.now() }, roles: [{ role: 'ADMIN', location_id: null }] } as Auth;
const req = (method: string, path: string, data?: unknown) =>
  new Request(`https://app.test${path}`, { method, headers: { 'content-type': 'application/json', origin: 'https://app.test' }, body: data === undefined ? undefined : JSON.stringify(data) });
async function admin(w: World, method: string, path: string, data?: unknown) {
  try { const r = (await adminRoute(w.env, req(method, `/api/admin/${path}`, data), adm, `/api/admin/${path.split('?')[0]}`))!; return { status: r.status, body: (await r.json()) as Record<string, any> }; } // eslint-disable-line @typescript-eslint/no-explicit-any
  catch (e) { if (e instanceof ApiError) return { status: e.status, body: { error: e.code } as Record<string, any> }; throw e; } // eslint-disable-line @typescript-eslint/no-explicit-any
}
async function use(w: World, user = 'usr_ana') {
  const ch = await issueChallenge(w.env, user, 'off_1');
  await confirmRedemption(w.env, 'usr_op', ['loc_a'], { challengeId: ch.challengeId, locationId: 'loc_a', idempotencyKey: `idem-${user}-${Math.random().toString(36).slice(2, 12)}` });
}
/** Carla: assinante que nunca usou, com notificação ligada. */
async function carla(w: World) {
  await w.run('INSERT INTO users(id,email,name,created_at) VALUES(?,?,?,?)', 'usr_carla', 'carla@example.com', 'Carla Lima', w.t);
  await w.run(`INSERT INTO entitlements(id,user_id,edition_id,city_id,source,status,valid_from,valid_until,created_at,updated_at) VALUES('ent_carla','usr_carla','edi_1','cty_tl','COURTESY','ACTIVE',?,?,?,?)`, w.t - DAY, w.t + 60 * DAY, w.t - DAY, w.t);
  await w.run(`INSERT INTO push_subscriptions(id,user_id,endpoint,p256dh,auth,origin,created_at) VALUES('sub_c','usr_carla','https://fcm.googleapis.com/fcm/send/carla-000000000000',?,?,'https://app.test',?)`, 'B'.repeat(87), 'A'.repeat(22), w.t);
}
async function purchase(w: World, id: string, user: string, status: string, at: number, kind = 'SELF') {
  await w.run(`INSERT INTO purchases(id,user_id,edition_id,kind,original_cents,amount_cents,max_installments,status,external_reference,created_at,updated_at) VALUES(?,?,'edi_1',?,12000,12000,3,?,?,?,?)`, id, user, kind, status, `ref_${id}`, at, at);
}

describe('quem não está usando', () => {
  it('separa nunca usaram, sem uso há X dias e acesso acabando com cupons sobrando', async () => {
    const w = await world();
    await carla(w);
    await use(w, 'usr_ana');
    const subs = await loadSubscribers(w.env, null, w.t);
    const ana = subs.find(p => p.userId === 'usr_ana')!, c = subs.find(p => p.userId === 'usr_carla')!;
    expect(ana.uses).toBe(1);
    expect(ana.available).toBe(0); // a única oferta já foi usada (limite 1)
    expect(c.available).toBe(1);
    expect(c.devices).toBe(1);
    expect(filterSubscribers(subs, 'nunca_usaram', 0, w.t).map(p => p.userId)).toEqual(['usr_carla']);
    expect(filterSubscribers(subs, 'inativos', 30, w.t)).toHaveLength(0);
    const later = w.t + 31 * DAY;
    expect(filterSubscribers(await loadSubscribers(w.env, null, later), 'inativos', 30, later).map(p => p.userId)).toEqual(['usr_ana']);
    // Acesso acaba em 60 dias: entra em "acabando (61 dias)" só quem ainda tem cupom.
    expect(filterSubscribers(subs, 'vencendo', 61, w.t).map(p => p.userId)).toEqual(['usr_carla']);
  });

  it('favoritos que valem hoje contam só ofertas ainda disponíveis', async () => {
    const w = await world();
    await carla(w);
    await w.run("INSERT INTO favorites(user_id,offer_id,created_at) VALUES('usr_carla','off_1',?),('usr_ana','off_1',?)", w.t, w.t);
    await use(w, 'usr_ana');
    const subs = await loadSubscribers(w.env, null, w.t);
    expect(subs.find(p => p.userId === 'usr_carla')!.favToday).toBe(1);
    expect(subs.find(p => p.userId === 'usr_ana')!.favToday).toBe(0);
  });
});

describe('pagamentos não finalizados (só de quem tem conta)', () => {
  it('mostra a tentativa mais recente e some quando a pessoa compra', async () => {
    const w = await world();
    await purchase(w, 'pur_1', 'usr_bob', 'EXPIRED', w.t - 3 * DAY);
    await purchase(w, 'pur_2', 'usr_bob', 'CREATED', w.t - 2 * DAY);
    await purchase(w, 'pur_new', 'usr_op2', 'CREATED', w.t - 5 * 60000); // menos de 30 min: ainda pode estar pagando
    let list = await loadCheckouts(w.env, null, 30, w.t);
    expect(list.map(p => [p.userId, p.purchaseId, p.attempts])).toEqual([['usr_bob', 'pur_2', 2]]);
    await purchase(w, 'pur_3', 'usr_bob', 'CONFIRMED', w.t - DAY);
    list = await loadCheckouts(w.env, null, 30, w.t);
    expect(list).toHaveLength(0);
  });

  it('cadastrou e não comprou: exclui assinantes, atendentes e admins', async () => {
    const w = await world();
    await w.run('INSERT INTO users(id,email,name,created_at) VALUES(?,?,?,?)', 'usr_dani', 'dani@example.com', null, w.t);
    const ids = (await loadNoPurchase(w.env, 30, w.t)).map(p => p.userId).sort();
    expect(ids).toEqual(['usr_bob', 'usr_dani']);
  });
});

describe('mensagem personalizada', () => {
  const base: Person = { userId: 'u', email: 'x@y.com', name: 'Carla Lima', optOut: false, devices: 0, cityId: 'c', city: 'Três Lagoas', timezone: 'America/Campo_Grande', uses: 0, lastUse: null, saved: 4590, available: 7, favs: 0, favToday: 2, validUntil: Date.now() + 10 * DAY + 1000 };
  it('troca as variáveis', () => {
    expect(renderText('{nome}, você tem {cupons} cupons em {cidade} e economizou {economia}. Faltam {dias} dias.', base, 'https://x').replace(/\s/g, ' ')).toBe('Carla, você tem 7 cupons em Três Lagoas e economizou R$ 45,90. Faltam 11 dias.');
  });
  it('sem nome, "{nome}" some sem deixar vírgula solta', () => {
    const p = { ...base, name: null };
    expect(renderText('{nome}, seu cupom espera', p, 'https://x')).toBe('Seu cupom espera');
    expect(renderText('Oi, {nome}! Bora?', p, 'https://x')).toBe('Oi! Bora?');
  });
  it('link do pagamento não concluído leva de volta à compra da edição', () => {
    expect(renderText('{link}', { ...base, purchaseId: 'pur', editionId: 'edi_1', kind: 'SELF' }, 'https://x')).toBe('https://x/#/comprar/edi_1');
  });
});

describe('envio', () => {
  it('notificação só para quem tem aparelho; e-mail respeita quem saiu; registra campanha e contato', async () => {
    const w = await world();
    await carla(w);
    await w.run("UPDATE users SET email_opt_out_at=? WHERE id='usr_ana'", w.t);
    const r = await admin(w, 'POST', 'clientes/enviar', { segment: 'ativos', channel: 'BOTH', title: 'Oi {nome}', body: 'Você tem {cupons} cupons', confirm: true });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ recipients: 1, push: 1, email: 1, skippedOptOut: 1, unreachable: 1 });
    expect(await w.count("SELECT COUNT(*) n FROM outbox WHERE kind='PUSH' AND json_extract(payload_json,'$.title')='Oi Carla'")).toBe(1);
    const mail = await w.db.prepare("SELECT payload_json FROM outbox WHERE kind='CAMPAIGN_EMAIL'").first<{ payload_json: string }>();
    const m = JSON.parse(mail!.payload_json);
    expect(m.to).toBe('carla@example.com');
    expect(m.text).toContain('Você tem 1 cupons');
    expect(m.headers['List-Unsubscribe']).toMatch(/\/api\/email\/sair\?u=usr_carla&s=/);
    expect(await w.count('SELECT COUNT(*) n FROM contact_log')).toBe(1);
    expect(await w.count("SELECT COUNT(*) n FROM audit_events WHERE action='CAMPAIGN_SENT'")).toBe(1);
    const h = await admin(w, 'GET', 'clientes/historico');
    expect(h.body.campaigns[0]).toMatchObject({ recipients: 1, used7: 0 });
  });

  it('pede confirmação e recusa público vazio', async () => {
    const w = await world();
    expect((await admin(w, 'POST', 'clientes/enviar', { segment: 'ativos', channel: 'EMAIL', title: 'Oi', body: 'Texto' })).status).toBe(422);
    expect((await admin(w, 'POST', 'clientes/enviar', { segment: 'checkout', channel: 'EMAIL', title: 'Olá', body: 'Texto', confirm: true })).body.error).toBe('NO_RECIPIENTS');
  });

  it('prévia mostra quantos recebem e a mensagem da primeira pessoa', async () => {
    const w = await world();
    await carla(w);
    const r = await admin(w, 'POST', 'clientes/previa', { segment: 'nunca_usaram', channel: 'PUSH', title: '{nome}, bora?', body: '{cupons} cupons' });
    expect(r.body).toMatchObject({ people: 2, reach: 1, push: 1 }); // Ana não ligou notificação
    expect(r.body.sample.title).toMatch(/, bora\?$/);
  });

  it('e-mails de campanha esperam o limite diário; recibos e avisos saem antes', async () => {
    const w = await world();
    await carla(w);
    await w.run("UPDATE settings SET value='1' WHERE key='email_daily_limit'");
    await sendCampaign(w.env, { source: 'MANUAL', segment: 'ativos', cityId: null, channel: 'EMAIL', title: 'Oi', body: 'Texto', people: await loadSubscribers(w.env, null), createdBy: 'usr_adm', origin: 'https://app.test' });
    await w.run("INSERT INTO outbox(id,kind,payload_json,next_attempt_at,created_at) VALUES('out_tx','EXPIRY_NOTICE',?,?,?)", JSON.stringify({ to: 'a@b.c', subject: 's', text: 't' }), w.t, w.t);
    expect(await drainOutbox(w.env, 50)).toBe(1); // o aviso obrigatório usa o único envio do dia
    expect(await w.count("SELECT COUNT(*) n FROM outbox WHERE id='out_tx' AND status='SENT'")).toBe(1);
    expect(await w.count("SELECT COUNT(*) n FROM outbox WHERE kind='CAMPAIGN_EMAIL' AND status='PENDING'")).toBe(2);
    await w.run("UPDATE settings SET value='10' WHERE key='email_daily_limit'");
    expect(await drainOutbox(w.env, 50)).toBe(2);
  });
});

describe('descadastro de e-mail', () => {
  it('link assinado: GET só confirma, POST descadastra; token alterado é recusado', async () => {
    const w = await world();
    const s = await unsubscribeToken(w.env, 'usr_ana');
    expect(await checkUnsubscribeToken(w.env, 'usr_ana', s)).toBe(true);
    expect(await checkUnsubscribeToken(w.env, 'usr_bob', s)).toBe(false);
    const url = `https://app.test/api/email/sair?u=usr_ana&s=${s}`;
    expect(await (await unsubscribePage(w.env, new Request(url))).text()).toContain('Sim, parar de receber');
    expect(await w.count("SELECT COUNT(*) n FROM users WHERE id='usr_ana' AND email_opt_out_at IS NOT NULL")).toBe(0);
    await unsubscribeDo(w.env, new Request(url, { method: 'POST' }));
    expect(await w.count("SELECT COUNT(*) n FROM users WHERE id='usr_ana' AND email_opt_out_at IS NOT NULL")).toBe(1);
    expect(await (await unsubscribeDo(w.env, new Request(`https://app.test/api/email/sair?u=usr_bob&s=${s}`, { method: 'POST' }))).text()).toContain('inválido');
    expect(await w.count("SELECT COUNT(*) n FROM users WHERE id='usr_bob' AND email_opt_out_at IS NOT NULL")).toBe(0);
  });
  it('descadastro em um clique do provedor passa sem Origin', async () => {
    const w = await world();
    const s = await unsubscribeToken(w.env, 'usr_ana');
    const r = await handleApi(w.env, new Request(`https://app.test/api/email/sair?u=usr_ana&s=${s}`, { method: 'POST', body: 'List-Unsubscribe=One-Click' }), {} as ExecutionContext);
    expect(r.status).toBe(200);
    expect(await w.count("SELECT COUNT(*) n FROM users WHERE id='usr_ana' AND email_opt_out_at IS NOT NULL")).toBe(1);
  });
  it('cliente liga e desliga na conta', async () => {
    const w = await world();
    const ana = { ...adm, user: { ...adm.user, id: 'usr_ana' }, roles: [] } as Auth;
    await setEmailPref(w.env, req('POST', '/api/me/email', { marketing: false }), ana);
    expect(await w.count("SELECT COUNT(*) n FROM users WHERE id='usr_ana' AND email_opt_out_at IS NOT NULL")).toBe(1);
    await setEmailPref(w.env, req('POST', '/api/me/email', { marketing: true }), ana);
    expect(await w.count("SELECT COUNT(*) n FROM users WHERE id='usr_ana' AND email_opt_out_at IS NOT NULL")).toBe(0);
  });
});

describe('lembretes automáticos', () => {
  const at18 = (w: World) => localDateToEpoch(new Date(w.t).toISOString().slice(0, 10), 'America/Campo_Grande')! + 18 * 3600000 + 60000;
  const cfg = (items: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    hour: 18, minDays: 3, emailDailyLimit: 80,
    items: {
      primeiro: { on: false, param: 1, channel: 'BOTH', templateId: 'tpl_primeiro' }, saudade: { on: false, param: 30, channel: 'BOTH', templateId: 'tpl_saudade' },
      favoritos: { on: false, param: 4, channel: 'PUSH', templateId: 'tpl_favoritos' }, fim: { on: false, param: 30, channel: 'BOTH', templateId: 'tpl_fim' },
      economia: { on: false, param: 1, channel: 'PUSH', templateId: 'tpl_economia' }, checkout: { on: false, param: 24, channel: 'EMAIL', templateId: 'tpl_checkout' }, ...items,
    }, ...extra,
  });

  it('começam desligados: nada sai', async () => {
    const w = await world();
    expect(await runAutomations(w.env, at18(w), true)).toBe(0);
    expect(await w.count('SELECT COUNT(*) n FROM campaigns')).toBe(0);
  });

  it('primeiro uso: sai uma vez, no horário, e não repete', async () => {
    const w = await world();
    expect((await admin(w, 'POST', 'automacoes', cfg({ primeiro: { on: true, param: 1, channel: 'EMAIL', templateId: 'tpl_primeiro' } }))).status).toBe(200);
    const t = at18(w) + 2 * DAY;
    expect(await runAutomations(w.env, t - 3 * 3600000)).toBe(0); // 15h: fora do horário
    expect(await runAutomations(w.env, t)).toBe(1); // Ana (acesso há 3 dias, nunca usou)
    expect(await runAutomations(w.env, t + 5 * 60000)).toBe(0); // mesma rodada do dia
    expect(await runAutomations(w.env, t + DAY)).toBe(0); // dia seguinte: chave já usada
    expect(await w.count("SELECT COUNT(*) n FROM automation_sent WHERE key='primeiro:ent_ana'")).toBe(1);
    const mail = JSON.parse((await w.db.prepare("SELECT payload_json FROM outbox WHERE kind='CAMPAIGN_EMAIL'").first<{ payload_json: string }>())!.payload_json);
    expect(mail.subject).toBe('Ana, seu primeiro cupom está esperando');
  });

  it('intervalo mínimo: quem recebeu mensagem manual há pouco não recebe lembrete', async () => {
    const w = await world();
    await admin(w, 'POST', 'automacoes', cfg({ primeiro: { on: true, param: 1, channel: 'EMAIL', templateId: 'tpl_primeiro' } }));
    const t = at18(w) + 2 * DAY;
    await sendCampaign(w.env, { source: 'MANUAL', segment: 'ativos', cityId: null, channel: 'EMAIL', title: 'Oi', body: 'Texto', people: await loadSubscribers(w.env, null), createdBy: 'usr_adm', origin: 'https://app.test' }, t - DAY);
    expect(await runAutomations(w.env, t)).toBe(0);
  });

  it('pagamento não concluído: e-mail com link de volta à compra', async () => {
    const w = await world();
    await purchase(w, 'pur_b', 'usr_bob', 'CREATED', at18(w) - 30 * 3600000);
    await admin(w, 'POST', 'automacoes', cfg({ checkout: { on: true, param: 24, channel: 'EMAIL', templateId: 'tpl_checkout' } }));
    expect(await runAutomations(w.env, at18(w))).toBe(1);
    const mail = JSON.parse((await w.db.prepare("SELECT payload_json FROM outbox WHERE kind='CAMPAIGN_EMAIL'").first<{ payload_json: string }>())!.payload_json);
    expect(mail.to).toBe('bob@example.com');
    expect(mail.text).toContain('/#/comprar/edi_1');
  });

  it('valida números e modelos; modelo em uso não pode ser excluído', async () => {
    const w = await world();
    expect((await admin(w, 'POST', 'automacoes', cfg({ saudade: { on: true, param: 2, channel: 'BOTH', templateId: 'tpl_saudade' } }))).body.error).toBe('PARAM_INVALID');
    expect((await admin(w, 'POST', 'automacoes', cfg({ saudade: { on: true, param: 30, channel: 'BOTH', templateId: 'tpl_x' } }))).body.error).toBe('TEMPLATE_NOT_FOUND');
    expect((await admin(w, 'DELETE', 'modelos/tpl_saudade')).body.error).toBe('TEMPLATE_IN_USE');
    const n = await admin(w, 'POST', 'modelos', { name: 'Feriado', title: 'Feriado com rolê', body: '{nome}, veja quem abre amanhã.' });
    expect((await admin(w, 'DELETE', `modelos/${n.body.id}`)).status).toBe(200);
  });

  it('painel: resumo e lista respondem', async () => {
    const w = await world();
    await carla(w);
    const r = await admin(w, 'GET', 'clientes/resumo');
    expect(r.body.subscribers).toMatchObject({ total: 2, neverUsed: 2, withPush: 1 });
    const l = await admin(w, 'GET', 'clientes?segment=nunca_usaram');
    expect(l.body.total).toBe(2);
    expect((await admin(w, 'GET', 'automacoes')).body.preview.primeiro).toBe(0); // acesso começou há 1 dia; regra pede 7
  });

  it('segue o filtro do topo (cidade e campanha)', async () => {
    const w = await world();
    await carla(w);
    await w.run(`INSERT INTO editions(id,city_id,name,sale_starts_at,sale_ends_at,valid_from,valid_until,price_cents,max_installments,status,created_at,updated_at)
      VALUES('edi_2','cty_tl','Edição 2028',?,?,?,?,12000,3,'DRAFT',?,?)`, w.t + 300 * DAY, w.t + 330 * DAY, w.t + 300 * DAY, w.t + 600 * DAY, w.t, w.t);
    expect((await admin(w, 'GET', 'clientes?segment=nunca_usaram&edition=edi_1')).body.total).toBe(2);
    expect((await admin(w, 'GET', 'clientes?segment=nunca_usaram&edition=edi_2')).body.total).toBe(0);
    expect((await admin(w, 'GET', 'clientes/resumo?edition=edi_2')).body.subscribers.total).toBe(0);
    const p = await admin(w, 'POST', 'clientes/previa', { segment: 'ativos', channel: 'EMAIL', title: 'Olá', body: 'Texto', cityId: 'cty_tl', editionId: 'edi_2' });
    expect(p.body.people).toBe(0);
  });
});

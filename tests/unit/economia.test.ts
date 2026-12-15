import { describe, expect, it } from 'vitest';
import { DAY, world, type World } from '../helpers/fixtures';
import { adminRoute } from '../../src/worker/routes/admin';
import { challengeStatus } from '../../src/worker/routes/app';
import { myEconomy, saveFeedback } from '../../src/worker/routes/economia';
import { confirmRedemption, issueChallenge } from '../../src/worker/lib/redeem';
import { badgesFor, levelFor, parseLevels, parseLevelsStrict, formatLevels } from '../../src/shared/economia';
import { ApiError } from '../../src/worker/lib/http';
import type { Auth } from '../../src/worker/lib/auth';

const user = (id: string, roles: Auth['roles'] = []): Auth => ({
  user: { id, email: `${id}@example.com`, name: id, blocked_at: null },
  session: { token_hash: 'x', user_id: id, expires_at: Date.now() + 1e9, mfa_at: Date.now() },
  roles,
});
const ana = user('usr_ana'), bob = user('usr_bob'), adm = user('usr_adm', [{ role: 'ADMIN', location_id: null }]);
const req = (method: string, path: string, data?: unknown) =>
  new Request(`https://app.test${path}`, { method, headers: { 'content-type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) });
async function out(p: Promise<Response | null>) {
  try { const r = (await p)!; return { status: r.status, body: (await r.json()) as Record<string, any> }; } // eslint-disable-line @typescript-eslint/no-explicit-any
  catch (e) { if (e instanceof ApiError) return { status: e.status, body: { error: e.code } as Record<string, any> }; throw e; } // eslint-disable-line @typescript-eslint/no-explicit-any
}
const admin = (w: World, method: string, path: string, data?: unknown, auth: Auth = adm) => out(adminRoute(w.env, req(method, `/api/admin/${path}`, data), auth, `/api/admin/${path.split('?')[0]}`));
const feedback = (w: World, id: string, data: unknown, a: Auth = ana) => out(saveFeedback(w.env, req('POST', `/api/redemptions/${id}/feedback`, data), a, id));

/** Ana usa a oferta com valor de referência; devolve o id do resgate e do desafio. */
async function usar(w: World, refCents: number | null, idem = 'idem-econ-0000001') {
  // Versões de oferta são imutáveis: cada valor de referência vira uma versão nova.
  const v = `ofv_${idem.slice(-3)}`;
  const n = await w.count("SELECT COALESCE(MAX(version),0) n FROM offer_versions WHERE offer_id='off_1'");
  await w.run(`INSERT INTO offer_versions(id,offer_id,version,title,type,value,days_mask,usage_limit,ref_value_cents,created_at)
    SELECT ?,offer_id,?,title,type,value,days_mask,usage_limit,?,? FROM offer_versions WHERE id='ofv_1'`, v, n + 1, refCents, Date.now());
  await w.run("UPDATE offers SET current_version_id=? WHERE id='off_1'", v);
  const ch = await issueChallenge(w.env, 'usr_ana', 'off_1');
  const r = await confirmRedemption(w.env, 'usr_op', ['loc_a'], { challengeId: ch.challengeId, locationId: 'loc_a', idempotencyKey: idem });
  return { redemptionId: r.redemptionId, challengeId: ch.challengeId };
}

describe('níveis e conquistas da tela de economia', () => {
  it('lê níveis do painel, ordena, força o primeiro em 0 e cai no padrão se inválido', () => {
    expect(parseLevels('B:100;A:10;C:250,5')).toEqual([{ name: 'A', minCents: 0 }, { name: 'B', minCents: 10000 }, { name: 'C', minCents: 25050 }]);
    expect(parseLevels('lixo')[0]!.name).toBe('Estreante');
    expect(parseLevelsStrict('só um:0')).toBeNull();
    expect(parseLevelsStrict('A:0;B:-5')).toBeNull();
    expect(formatLevels(parseLevels('A:0;B:12,5'))).toBe('A:0;B:12,50');
  });
  it('calcula nível atual, quanto falta e progresso', () => {
    const L = parseLevels('A:0;B:50;C:150');
    expect(levelFor(L, 0)).toMatchObject({ index: 0, missingCents: 5000, progress: 0 });
    expect(levelFor(L, 10000)).toMatchObject({ index: 1, missingCents: 5000, progress: 0.5 });
    expect(levelFor(L, 99999)).toMatchObject({ index: 2, next: null, progress: 1 });
  });
  it('conquistas dependem do uso real', () => {
    const b = badgesFor({ count: 5, partners: 2, categories: 3, months: 1, paidBack: false });
    expect(b.find(x => x.id === 'cinco')!.done).toBe(true);
    expect(b.find(x => x.id === 'explorador')!.done).toBe(true);
    expect(b.find(x => x.id === 'se-pagou')!.done).toBe(false);
    expect(b.find(x => x.id === 'dez')).toMatchObject({ have: 5, goal: 10, done: false });
  });
});

describe('tela de economia do assinante', () => {
  it('soma o valor de referência dos resgates, ignora estornados e diz se o clube já se pagou', async () => {
    const w = await world({ usageLimit: 3 });
    const vazio = (await out(myEconomy(w.env, ana))).body;
    expect(vazio).toMatchObject({ totalCents: 0, count: 0, community: null, edition: { name: 'Edição 2027', savedCents: 0, clubCents: 12000, paidBack: false } });

    await usar(w, 8000, 'idem-econ-0000001');
    const segundo = await usar(w, 5000, 'idem-econ-0000002');
    const e = (await out(myEconomy(w.env, ana))).body;
    expect(e).toMatchObject({ totalCents: 13000, count: 2, bestCents: 8000, edition: { savedCents: 13000, paidBack: true } });
    expect(e.byCategory[0]).toMatchObject({ cents: 13000, count: 2 });
    expect(e.community).toMatchObject({ cents: 13000, members: 1, city: 'Três Lagoas' });
    expect(e.badges.find((b: { id: string }) => b.id === 'se-pagou').done).toBe(true);

    // Estorno sai da conta.
    await w.run('UPDATE redemptions SET reversed_at=?,reversed_by=?,reversal_reason=? WHERE id=?', Date.now(), 'usr_adm', 'teste', segundo.redemptionId);
    expect((await out(myEconomy(w.env, ana))).body).toMatchObject({ totalCents: 8000, count: 1, edition: { paidBack: false } });

    // Painel desliga o card da cidade.
    await admin(w, 'POST', 'settings/satisfacao', { surveyEnabled: true, levels: 'A:0;B:50', showCommunity: false });
    const sem = (await out(myEconomy(w.env, ana))).body;
    expect(sem.community).toBeNull();
    expect(sem.levels).toEqual([{ name: 'A', minCents: 0 }, { name: 'B', minCents: 5000 }]);
  });

  it('quem comprou compara com o valor pago', async () => {
    const w = await world();
    const t = Date.now();
    await w.run(`INSERT INTO purchases(id,user_id,edition_id,kind,original_cents,discount_cents,amount_cents,max_installments,status,external_reference,created_at,updated_at)
      VALUES('pur_1','usr_ana','edi_1','SELF',12000,2000,10000,1,'CONFIRMED','ext-1',?,?)`, t, t);
    await w.run("UPDATE entitlements SET source='PURCHASE',purchase_id='pur_1' WHERE id='ent_ana'");
    expect((await out(myEconomy(w.env, ana))).body.edition.clubCents).toBe(10000);
  });
});

describe('pesquisa rápida pós-resgate', () => {
  it('aparece depois do uso, grava a nota, filtra marcas e some depois de respondida', async () => {
    const w = await world();
    const { redemptionId, challengeId } = await usar(w, 3000);
    expect((await out(challengeStatus(w.env, ana, challengeId))).body).toMatchObject({ status: 'USED', survey: true });

    const r = await feedback(w, redemptionId, { rating: 2, tags: ['Demora', 'Ambiente', 'inventada'] });
    expect(r).toMatchObject({ status: 200, body: { rating: 2, tags: ['Demora'] } });
    // Ajuste da mesma resposta não duplica.
    await feedback(w, redemptionId, { rating: 5, tags: ['Ambiente'], comment: 'Atendimento top' });
    expect(await w.count('SELECT COUNT(*) n FROM redemption_feedback')).toBe(1);
    const row = await w.db.prepare('SELECT rating,tags,comment,partner_id,city_id FROM redemption_feedback').first();
    expect(row).toMatchObject({ rating: 5, tags: 'Ambiente', comment: 'Atendimento top', partner_id: 'par_1', city_id: 'cty_tl' });
    expect((await out(challengeStatus(w.env, ana, challengeId))).body.survey).toBe(false);
  });

  it('recusa resgate de outra pessoa, nota fora de 1 a 5, estornado, fora do prazo e pesquisa desligada', async () => {
    const w = await world();
    const { redemptionId, challengeId } = await usar(w, 3000);
    expect((await feedback(w, redemptionId, { rating: 4 }, bob)).status).toBe(404);
    expect((await feedback(w, 'red_naoexiste', { rating: 4 })).status).toBe(404);
    expect((await feedback(w, redemptionId, { rating: 6 })).status).toBe(422);
    expect((await feedback(w, redemptionId, { rating: 0 })).status).toBe(422);
    expect((await feedback(w, redemptionId, { rating: 3, comment: 'x'.repeat(281) })).status).toBe(422);

    await admin(w, 'POST', 'settings/satisfacao', { surveyEnabled: false, levels: 'A:0;B:50', showCommunity: true });
    expect((await feedback(w, redemptionId, { rating: 4 })).body.error).toBe('SURVEY_DISABLED');
    expect((await out(challengeStatus(w.env, ana, challengeId))).body.survey).toBe(false);
    await admin(w, 'POST', 'settings/satisfacao', { surveyEnabled: true, levels: 'A:0;B:50', showCommunity: true });

    const real = Date.now;
    try {
      Date.now = () => real() + 8 * DAY;
      expect((await feedback(w, redemptionId, { rating: 4 })).body.error).toBe('SURVEY_CLOSED');
    } finally { Date.now = real; }
    await w.run('UPDATE redemptions SET reversed_at=?,reversed_by=?,reversal_reason=? WHERE id=?', Date.now(), 'usr_adm', 'x', redemptionId);
    expect((await feedback(w, redemptionId, { rating: 4 })).body.error).toBe('REDEMPTION_REVERSED');
  });
});

describe('painel Satisfação', () => {
  it('mostra média, distribuição, taxa de resposta, por parceiro e comentários sem identificar quem escreveu', async () => {
    const w = await world({ usageLimit: 2 });
    const a = await usar(w, 3000, 'idem-econ-0000001');
    await usar(w, 3000, 'idem-econ-0000002');
    await feedback(w, a.redemptionId, { rating: 4, tags: ['Rapidez'], comment: 'Chopp gelado' });
    const r = await admin(w, 'GET', 'satisfacao?days=30');
    expect(r.status).toBe(200);
    expect(r.body.totals).toMatchObject({ responses: 1, redemptions: 2, avg: 4, good: 1, bad: 0 });
    expect(r.body.distribution.find((d: { rating: number }) => d.rating === 4).n).toBe(1);
    expect(r.body.partners[0]).toMatchObject({ name: 'Bar do Zé', n: 1, redemptions: 2 });
    expect(r.body.tags.good).toEqual([{ tag: 'Rapidez', n: 1 }]);
    expect(r.body.comments[0]).toMatchObject({ comment: 'Chopp gelado', partner: 'Bar do Zé' });
    expect(JSON.stringify(r.body)).not.toContain('usr_ana');
    expect(JSON.stringify(r.body)).not.toContain('example.com');
    // Filtro de cidade inexistente não traz nada.
    expect((await admin(w, 'GET', 'satisfacao?city=cty_outra')).body.totals.responses).toBe(0);
  });

  it('salva parâmetros com auditoria, recusa níveis inválidos e não deixa quem não é admin', async () => {
    const w = await world();
    expect((await admin(w, 'POST', 'settings/satisfacao', { surveyEnabled: true, levels: 'só um', showCommunity: true })).body.error).toBe('LEVELS_INVALID');
    const ok = await admin(w, 'POST', 'settings/satisfacao', { surveyEnabled: false, levels: 'Novato:0;Veterano:80', showCommunity: false });
    expect(ok.body.settings).toEqual({ surveyEnabled: false, levels: 'Novato:0;Veterano:80', showCommunity: false });
    expect(await w.count("SELECT COUNT(*) n FROM audit_events WHERE action='SATISFACTION_SETTINGS'")).toBe(1);
    expect((await admin(w, 'GET', 'satisfacao', undefined, ana)).status).toBe(403);
  });
});

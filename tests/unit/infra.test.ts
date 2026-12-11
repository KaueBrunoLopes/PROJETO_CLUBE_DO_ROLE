import { describe, expect, it } from 'vitest';
import { world } from '../helpers/fixtures';
import { adminRoute } from '../../src/worker/routes/admin';
import { collectSnapshot, cycleBounds, evaluate, infraSettings, project, runInfra, type InfraSettings } from '../../src/worker/lib/infra';
import { countEmailStmt } from '../../src/worker/lib/email';
import { ApiError } from '../../src/worker/lib/http';
import type { Auth } from '../../src/worker/lib/auth';

const admin: Auth = {
  user: { id: 'usr_adm', email: 'adm@example.com', name: 'Admin', blocked_at: null },
  session: { token_hash: 'x', user_id: 'usr_adm', expires_at: Date.now() + 1e9, mfa_at: Date.now() },
  roles: [{ role: 'ADMIN', location_id: null }],
};
// 11/12/2026 12:00 UTC: metade do dia UTC.
const T = Date.UTC(2026, 11, 11, 12, 0, 0);
const TODAY = '2026-12-11';

/** Respostas falsas da GraphQL da Cloudflare (mesmo formato da API real). */
function cfFetch(opts: { requests?: number; rowsRead?: number; rowsWritten?: number; exceeded?: number; lastHour?: [number, number]; fail?: boolean } = {}) {
  const calls: string[] = [];
  const f = (async (_url: string, init: RequestInit) => {
    const q = JSON.parse(String(init.body)) as { query: string };
    calls.push(q.query.includes('UsoR2') ? 'r2' : 'core');
    if (opts.fail) return new Response(JSON.stringify({ data: null, errors: [{ message: 'not authorized' }] }), { status: 200 });
    if (q.query.includes('UsoR2')) return Response.json({ data: { viewer: { accounts: [{ ops: [], storage: [] }] } }, errors: null });
    const w = (date: string, script: string, status: string, n: number, p99 = 4000) => ({ sum: { requests: n, errors: status === 'success' ? 0 : n, subrequests: 0, cpuTimeUs: n * 2000 }, quantiles: { cpuTimeP50: 1500, cpuTimeP99: p99 }, dimensions: { date, scriptName: script, status } });
    return Response.json({ data: { viewer: { accounts: [{
      workers: [
        w(TODAY, 'clube-role-homolog', 'success', opts.requests ?? 1000),
        w(TODAY, 'clube-role-homolog', 'exceededResources', opts.exceeded ?? 0, 12000),
        w('2026-12-10', 'clube-role-homolog', 'success', 500),
      ],
      lastHour: [{ sum: { requests: opts.lastHour?.[0] ?? 40, errors: opts.lastHour?.[1] ?? 0 }, dimensions: { scriptName: 'clube-role-homolog' } }],
      d1: [{ sum: { rowsRead: opts.rowsRead ?? 20000, rowsWritten: opts.rowsWritten ?? 300, readQueries: 1, writeQueries: 1 }, dimensions: { date: TODAY, databaseId: 'db1' } }],
      d1Size: [{ max: { databaseSizeBytes: 5 * 1024 * 1024 }, dimensions: { date: TODAY, databaseId: 'db1' } }],
    }] } }, errors: null });
  }) as unknown as typeof fetch;
  return { f, calls };
}
const S: InfraSettings = { plan: 'free', warnPct: 70, critPct: 90, notifyEmail: true, notifyPush: true, cycleDay: 1, emailDayLimit: 100, emailMonthLimit: 3000 };

describe('uso da Cloudflare (DEC-062)', () => {
  it('ciclo mensal e projeção', () => {
    expect(cycleBounds(Date.UTC(2026, 11, 3), 5)).toEqual({ start: Date.UTC(2026, 10, 5), end: Date.UTC(2026, 11, 5) });
    expect(cycleBounds(Date.UTC(2027, 0, 1), 1)).toEqual({ start: Date.UTC(2027, 0, 1), end: Date.UTC(2027, 1, 1) });
    expect(project(50, 0, 100, 50)).toBe(100);
    expect(project(50, 0, 100, 10)).toBeNull(); // pouca base: sem projeção
  });

  it('sem token: mostra só e-mails e tamanho do banco, sem chamar a Cloudflare', async () => {
    const w = await world();
    await countEmailStmt(w.env.DB, T).run(); await countEmailStmt(w.env.DB, T).run();
    const { f, calls } = cfFetch();
    const s = await collectSnapshot(w.env, S, T, f);
    expect(calls).toEqual([]);
    expect(s.cloudflare).toBe('off');
    expect(s.usage.find(u => u.key === 'emailDay')).toMatchObject({ used: 2, limit: 100 });
    expect(s.usage.find(u => u.key === 'requests')).toBeUndefined();
  });

  it('plano grátis: soma o dia UTC da conta e compara com os limites diários', async () => {
    const w = await world();
    Object.assign(w.env, { CF_ANALYTICS_TOKEN: 'tok', CF_ACCOUNT_ID: 'acc' });
    const { f, calls } = cfFetch({ requests: 75000, exceeded: 3 });
    const s = await collectSnapshot(w.env, S, T, f);
    expect(calls).toEqual(['core', 'r2']);
    expect(s.cloudflare).toBe('ok');
    const req = s.usage.find(u => u.key === 'requests')!;
    expect(req).toMatchObject({ used: 75003, limit: 100000, period: 'day' });
    expect(req.projected).toBe(150006); // metade do dia
    expect(s.usage.find(u => u.key === 'dbSize')).toMatchObject({ used: 5 * 1024 * 1024, limit: 500 * 1024 * 1024 });
    expect(s.workers.exceededCpu).toBe(3);
    expect(s.workers.cpuP99Ms).toBe(12);
    expect(s.history.at(-1)).toMatchObject({ date: TODAY, requests: 75003 });
    expect(s.history.find(h => h.date === '2026-12-10')?.requests).toBe(500);

    const alerts = evaluate(s, S);
    expect(alerts.map(a => a.key)).toEqual(expect.arrayContaining([`requests:WARN:${TODAY}`, `cpuExceeded:WARN:${TODAY}`]));
    expect(alerts.find(a => a.metric === 'cpu')).toBeUndefined(); // oscilação de CPU não vira aviso sozinha
  });

  it('projeção acima do limite avisa mesmo abaixo do percentual; erros da última hora também', async () => {
    const w = await world();
    Object.assign(w.env, { CF_ANALYTICS_TOKEN: 'tok', CF_ACCOUNT_ID: 'acc' });
    const s = await collectSnapshot(w.env, S, T, cfFetch({ rowsWritten: 60000, lastHour: [200, 50] }).f);
    const a = evaluate(s, S);
    expect(a.find(x => x.metric === 'rowsWritten')).toMatchObject({ level: 'WARN', key: `rowsWritten:PROJ:${TODAY}` });
    expect(a.find(x => x.metric === 'errors')).toMatchObject({ level: 'CRIT' });
  });

  it('plano pago: limites mensais no ciclo da assinatura e mensagem de cobrança', async () => {
    const w = await world();
    Object.assign(w.env, { CF_ANALYTICS_TOKEN: 'tok', CF_ACCOUNT_ID: 'acc' });
    const paid = { ...S, plan: 'paid' as const, cycleDay: 10 };
    const s = await collectSnapshot(w.env, paid, T, cfFetch({ requests: 9_500_000 }).f);
    expect(s.cycleStart).toBe(Date.UTC(2026, 11, 10));
    const req = s.usage.find(u => u.key === 'requests')!;
    expect(req).toMatchObject({ limit: 10_000_000, period: 'month' });
    expect(req.used).toBe(9_500_000 + 500 + 0); // 10/12 já está no ciclo
    const a = evaluate(s, paid).find(x => x.metric === 'requests')!;
    expect(a.level).toBe('CRIT');
    expect(a.message).toContain('cobrança extra');
    expect(evaluate(s, paid).find(x => x.metric === 'cpuExceeded')).toBeUndefined();
  });

  it('rodada: grava, avisa admins uma vez por período e respeita o intervalo de 1 hora', async () => {
    const w = await world();
    Object.assign(w.env, { CF_ANALYTICS_TOKEN: 'tok', CF_ACCOUNT_ID: 'acc' });
    const { f } = cfFetch({ requests: 95000 });
    expect(await runInfra(w.env, { t: T, fetch: f })).not.toBeNull();
    expect(await w.count("SELECT COUNT(*) n FROM infra_alerts WHERE dedupe_key=?", `requests:CRIT:${TODAY}`)).toBe(1);
    expect(await w.count("SELECT COUNT(*) n FROM outbox WHERE kind='INFRA_ALERT' AND json_extract(payload_json,'$.to')='adm@example.com'")).toBe(1);
    // 10 min depois a rotina não lê de novo; forçado lê, mas não repete o aviso nem o e-mail.
    expect(await runInfra(w.env, { t: T + 600000, fetch: f })).toBeNull();
    expect(await runInfra(w.env, { t: T + 600000, fetch: f, force: true })).not.toBeNull();
    expect(await w.count('SELECT COUNT(*) n FROM infra_alerts')).toBe(1);
    expect(await w.count("SELECT COUNT(*) n FROM outbox WHERE kind='INFRA_ALERT'")).toBe(1);
  });

  it('falha de leitura 3 vezes seguidas vira aviso; avisos desligados não enviam nada', async () => {
    const w = await world();
    Object.assign(w.env, { CF_ANALYTICS_TOKEN: 'tok', CF_ACCOUNT_ID: 'acc' });
    await w.run("UPDATE settings SET value='0' WHERE key IN ('infra_notify_email','infra_notify_push')");
    const { f } = cfFetch({ fail: true });
    for (let i = 0; i < 3; i++) await runInfra(w.env, { t: T + i * 3600000, fetch: f });
    expect(await w.count("SELECT COUNT(*) n FROM infra_alerts WHERE metric='collect'")).toBe(1);
    expect(await w.count("SELECT COUNT(*) n FROM outbox WHERE kind='INFRA_ALERT'")).toBe(0);
  });

  it('rotas do painel: configuração validada, faixa de avisos e marcar como visto', async () => {
    const w = await world();
    const call = async (method: string, path: string, body?: unknown) => {
      const req = new Request(`https://app.test${path}`, { method, headers: { 'content-type': 'application/json', origin: 'https://app.test' }, body: body ? JSON.stringify(body) : undefined });
      try { const r = await adminRoute(w.env, req, admin, path); return { status: r!.status, body: await r!.json() as Record<string, any> }; } // eslint-disable-line @typescript-eslint/no-explicit-any
      catch (e) { if (e instanceof ApiError) return { status: e.status, body: { error: e.code } as Record<string, any> }; throw e; } // eslint-disable-line @typescript-eslint/no-explicit-any
    };
    const ok = { plan: 'paid', warnPct: 60, critPct: 85, notifyEmail: true, notifyPush: false, cycleDay: 15, emailDayLimit: 100, emailMonthLimit: 3000 };
    expect((await call('POST', '/api/admin/settings/infra', { ...ok, critPct: 50 })).status).toBe(422);
    expect((await call('POST', '/api/admin/settings/infra', ok)).status).toBe(200);
    expect(await infraSettings(w.env)).toMatchObject({ plan: 'paid', warnPct: 60, critPct: 85, notifyPush: false, cycleDay: 15 });

    const g = await call('GET', '/api/admin/infra');
    expect(g.body.configured).toEqual({ token: false, account: false });
    expect(g.body.snapshot).toBeNull();

    await w.run("INSERT INTO infra_alerts(id,dedupe_key,metric,level,message,created_at) VALUES('inf_1','k1','requests','CRIT','Acessos perto do limite',?)", Date.now());
    expect((await call('GET', '/api/admin/infra/open')).body).toMatchObject({ open: 1, crit: 1, top: { message: 'Acessos perto do limite' } });
    await call('POST', '/api/admin/infra/seen');
    expect((await call('GET', '/api/admin/infra/open')).body.open).toBe(0);
  });

  it('só administrador com verificação em duas etapas acessa', async () => {
    const w = await world();
    const req = new Request('https://app.test/api/admin/infra');
    const op: Auth = { ...admin, user: { ...admin.user, id: 'usr_op' }, roles: [{ role: 'OPERATOR', location_id: 'loc_a' }] };
    await expect(adminRoute(w.env, req, op, '/api/admin/infra')).rejects.toMatchObject({ status: 403 });
    await expect(adminRoute(w.env, req, { ...admin, session: { ...admin.session, mfa_at: null } } as unknown as Auth, '/api/admin/infra')).rejects.toMatchObject({ status: 403 });
  });
});

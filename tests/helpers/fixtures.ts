import { migratedDb, type FakeD1 } from './d1';
import type { Env } from '../../src/worker/lib/env';

export const DAY = 24 * 3600 * 1000;
export type World = Awaited<ReturnType<typeof world>>;

/** Cenário mínimo: uma cidade, uma edição vigente e à venda, assinante ativo, parceiro com 2 unidades, oferta publicada e operador. */
export async function world(opts: { usageLimit?: number } = {}) {
  const db: FakeD1 = migratedDb();
  const env = { DB: db as unknown as D1Database, APP_ENV: 'local', ASAAS_API_KEY: 'test', ASAAS_WEBHOOK_TOKEN: 'whsec-test-0123456789abcdef0123456789' } as Env;
  const t = Date.now();
  const run = (sql: string, ...args: unknown[]) => db.prepare(sql).bind(...args).run();
  await run("INSERT INTO cities(id,slug,name,uf,timezone,created_at) VALUES('cty_tl','tres-lagoas','Três Lagoas','MS','America/Campo_Grande',?)", t);
  await run(`INSERT INTO editions(id,city_id,name,sale_starts_at,sale_ends_at,valid_from,valid_until,price_cents,max_installments,status,created_at,updated_at)
    VALUES('edi_1','cty_tl','Edição 2027',?,?,?,?,12000,3,'PUBLISHED',?,?)`, t - DAY, t + 30 * DAY, t - DAY, t + 60 * DAY, t, t);
  for (const [id, email, name] of [['usr_ana', 'ana@example.com', 'Ana Souza'], ['usr_bob', 'bob@example.com', 'Bob'], ['usr_op', 'op@example.com', 'Operador'], ['usr_op2', 'op2@example.com', 'Outro'], ['usr_adm', 'adm@example.com', 'Admin']])
    await run('INSERT INTO users(id,email,name,created_at) VALUES(?,?,?,?)', id, email, name, t);
  await run(`INSERT INTO entitlements(id,user_id,edition_id,city_id,source,status,valid_from,valid_until,created_at,updated_at)
    VALUES('ent_ana','usr_ana','edi_1','cty_tl','COURTESY','ACTIVE',?,?,?,?)`, t - DAY, t + 60 * DAY, t, t);
  await run("INSERT INTO partners(id,name,category_id,created_at,updated_at) VALUES('par_1','Bar do Zé','cat_bares',?,?)", t, t);
  await run("INSERT INTO locations(id,partner_id,city_id,name,address,created_at,updated_at) VALUES('loc_a','par_1','cty_tl','Centro','Rua A, 1',?,?)", t, t);
  await run("INSERT INTO locations(id,partner_id,city_id,name,address,created_at,updated_at) VALUES('loc_b','par_1','cty_tl','Lagoa','Rua B, 2',?,?)", t, t);
  await run("INSERT INTO offers(id,partner_id,city_id,status,created_at,updated_at) VALUES('off_1','par_1','cty_tl','PUBLISHED',?,?)", t, t);
  await run(`INSERT INTO offer_versions(id,offer_id,version,title,type,value,days_mask,usage_limit,created_at) VALUES('ofv_1','off_1',1,'Chopp em dobro','2POR1',NULL,127,?,?)`, opts.usageLimit ?? 1, t);
  await run("UPDATE offers SET current_version_id='ofv_1' WHERE id='off_1'");
  await run("INSERT INTO offer_locations(offer_id,location_id) VALUES('off_1','loc_a')");
  await run("INSERT INTO user_roles(id,user_id,role,location_id,granted_at) VALUES('rol_1','usr_op','OPERATOR','loc_a',?)", t);
  await run("INSERT INTO user_roles(id,user_id,role,location_id,granted_at) VALUES('rol_2','usr_op2','OPERATOR','loc_b',?)", t);
  await run("INSERT INTO user_roles(id,user_id,role,granted_at) VALUES('rol_3','usr_adm','ADMIN',?)", t);
  const count = async (sql: string, ...args: unknown[]) => Number((await db.prepare(sql).bind(...args).first<{ n: number }>())?.n ?? 0);
  return { db, env, t, run, count };
}

/** fetch falso do Asaas: responde por rota e guarda as chamadas. */
export function asaasMock(routes: Record<string, (init: RequestInit | undefined, url: URL) => unknown>) {
  const calls: Array<{ method: string; path: string; body: unknown }> = [];
  const fn = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = init?.method ?? 'GET';
    // O runtime do Workers recusa redirect 'error' (sem flag de compatibilidade): falha aqui como falharia lá.
    if (init?.redirect && !['follow', 'manual'].includes(init.redirect)) throw new TypeError(`Invalid redirect value: ${init.redirect}`);
    const path = url.pathname.replace(/^\/v3/, '');
    calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const key = Object.keys(routes).find(k => { const [m, p] = k.split(' '); return m === method && new RegExp(`^${p}$`).test(path); });
    if (!key) return new Response('{"errors":[{"code":"not_found"}]}', { status: 404 });
    const out = routes[key]!(init, url);
    return out instanceof Response ? out : new Response(JSON.stringify(out), { status: 200 });
  };
  return { fn: fn as typeof fetch, calls };
}

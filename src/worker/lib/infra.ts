import type { Env } from './env';
import { enqueueEmailStmt, layout } from './email';
import { enqueueUserPushStmt } from './push';
import { newId, now } from './util';
import { AI_FREE_NEURONS_DAY, aiSettings, aiUsageToday } from './ia';

/**
 * Uso da Cloudflare contra os limites do plano (DEC-062).
 * Fonte: GraphQL Analytics API da Cloudflare (token só de leitura, permissão Account Analytics: Read) para Workers, D1 e R2;
 * contador próprio para e-mails enviados (cota do provedor) e tamanho do banco lido do próprio D1 (funciona sem token).
 * Os limites são da conta inteira: homologação e produção, na mesma conta, somam no mesmo limite.
 * Limites conferidos em 11/12/2026: developers.cloudflare.com/workers/platform/limits, /workers/platform/pricing,
 * /d1/platform/pricing, /d1/platform/limits. Free: contadores diários zeram 00:00 UTC; Paid: mensais, no dia da assinatura.
 */
export type Plan = 'free' | 'paid';
export type InfraSettings = {
  plan: Plan; warnPct: number; critPct: number; notifyEmail: boolean; notifyPush: boolean; cycleDay: number;
  emailDayLimit: number; emailMonthLimit: number;
};
export type Period = 'day' | 'month' | 'now';
export type Usage = {
  key: string; label: string; group: 'site' | 'banco' | 'arquivos' | 'email' | 'ia';
  used: number; limit: number; unit: 'count' | 'bytes' | 'ms'; period: Period;
  projected: number | null; source: 'cloudflare' | 'sistema'; help: string;
};
export type DayRow = { date: string; requests: number; errors: number; rowsRead: number; rowsWritten: number; emails: number };
export type Snapshot = {
  takenAt: number; plan: Plan; dayStart: number; cycleStart: number; cycleEnd: number;
  cloudflare: 'ok' | 'off' | 'error'; errors: string[];
  usage: Usage[];
  workers: { byScript: Array<{ name: string; requests: number; errors: number }>; cpuP50Ms: number | null; cpuP99Ms: number | null; exceededCpu: number; lastHour: { requests: number; errors: number } };
  databases: Array<{ id: string; sizeBytes: number; rowsRead: number; rowsWritten: number }>;
  r2: { used: boolean; storageBytes: number; classA: number; classB: number };
  history: DayRow[];
};

const MB = 1024 * 1024, GB = 1024 * MB;
export const LIMITS = {
  free: { requestsDay: 100_000, cpuMsPerRequest: 10, rowsReadDay: 5_000_000, rowsWrittenDay: 100_000, dbSize: 500 * MB },
  paid: { requestsMonth: 10_000_000, cpuMsMonth: 30_000_000, rowsReadMonth: 25_000_000_000, rowsWrittenMonth: 50_000_000, dbSize: 10 * GB },
  d1StorageAccount: 5 * GB,
  r2: { storage: 10 * GB, classAMonth: 1_000_000, classBMonth: 10_000_000 },
} as const;

const SETTING_KEYS = ['infra_plan', 'infra_warn_pct', 'infra_crit_pct', 'infra_notify_email', 'infra_notify_push', 'infra_cycle_day', 'infra_email_day_limit', 'infra_email_month_limit'] as const;
export async function infraSettings(env: Env): Promise<InfraSettings> {
  const rows = await env.DB.prepare(`SELECT key,value FROM settings WHERE key IN (${SETTING_KEYS.map(() => '?').join(',')})`).bind(...SETTING_KEYS).all<{ key: string; value: string }>();
  const v = Object.fromEntries(rows.results.map(r => [r.key, r.value]));
  const n = (k: string, d: number) => { const x = Number(v[k]); return Number.isFinite(x) && x > 0 ? x : d; };
  return {
    plan: v.infra_plan === 'paid' ? 'paid' : 'free',
    warnPct: n('infra_warn_pct', 70), critPct: n('infra_crit_pct', 90),
    notifyEmail: (v.infra_notify_email ?? '1') === '1', notifyPush: (v.infra_notify_push ?? '1') === '1',
    cycleDay: Math.min(28, Math.max(1, Math.round(n('infra_cycle_day', 1)))),
    emailDayLimit: n('infra_email_day_limit', 100), emailMonthLimit: n('infra_email_month_limit', 3000),
  };
}

const DAY_MS = 86400000;
export const utcDay = (t: number) => new Date(t).toISOString().slice(0, 10);
export const dayStartOf = (t: number) => t - (t % DAY_MS);
/** Início do ciclo mensal: no Paid, o dia da assinatura (0h UTC); e-mail e R2 usam o mês do calendário no Free. */
export function cycleBounds(t: number, cycleDay: number): { start: number; end: number } {
  const d = new Date(t);
  let y = d.getUTCFullYear(), m = d.getUTCMonth();
  if (d.getUTCDate() < cycleDay) { m -= 1; if (m < 0) { m = 11; y -= 1; } }
  const start = Date.UTC(y, m, cycleDay);
  const end = Date.UTC(m === 11 ? y + 1 : y, (m + 1) % 12, cycleDay);
  return { start, end };
}
/** Projeção linear até o fim do período; só depois de 15% do período, para não alarmar com pouca base. */
export function project(used: number, start: number, end: number, t: number): number | null {
  const f = (t - start) / (end - start);
  return f >= 0.15 && f < 1 ? Math.round(used / f) : null;
}

// ---------- Cloudflare GraphQL ----------
const GQL = 'https://api.cloudflare.com/client/v4/graphql';
type Fetch = typeof fetch;
async function gql<T>(env: Env, query: string, variables: Record<string, unknown>, f: Fetch): Promise<T> {
  const r = await f(GQL, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.CF_ANALYTICS_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(15000),
  });
  const j = await r.json().catch(() => null) as { data?: { viewer?: { accounts?: T[] } }; errors?: Array<{ message: string }> | null } | null;
  if (!r.ok || !j) throw new Error(`HTTP ${r.status}`);
  if (j.errors?.length) throw new Error(j.errors.map(e => e.message).join('; ').slice(0, 300));
  const acc = j.data?.viewer?.accounts?.[0];
  if (!acc) throw new Error('conta não encontrada (confira CF_ACCOUNT_ID e a permissão do token)');
  return acc;
}

const CORE_QUERY = `query Uso($account: string!, $from: Time!, $to: Time!, $hour: Time!, $dFrom: Date!, $dTo: Date!, $sFrom: Date!) {
  viewer { accounts(filter: { accountTag: $account }) {
    workers: workersInvocationsAdaptive(limit: 10000, filter: { datetime_geq: $from, datetime_leq: $to }) {
      sum { requests errors subrequests cpuTimeUs }
      quantiles { cpuTimeP50 cpuTimeP99 }
      dimensions { date scriptName status }
    }
    lastHour: workersInvocationsAdaptive(limit: 1000, filter: { datetime_geq: $hour, datetime_leq: $to }) {
      sum { requests errors }
      dimensions { scriptName }
    }
    d1: d1AnalyticsAdaptiveGroups(limit: 10000, filter: { date_geq: $dFrom, date_leq: $dTo }) {
      sum { rowsRead rowsWritten readQueries writeQueries }
      dimensions { date databaseId }
    }
    d1Size: d1StorageAdaptiveGroups(limit: 1000, filter: { date_geq: $sFrom, date_leq: $dTo }) {
      max { databaseSizeBytes }
      dimensions { date databaseId }
    }
  } }
}`;
const R2_QUERY = `query UsoR2($account: string!, $from: Time!, $to: Time!, $sFrom: Time!) {
  viewer { accounts(filter: { accountTag: $account }) {
    ops: r2OperationsAdaptiveGroups(limit: 10000, filter: { datetime_geq: $from, datetime_leq: $to }) {
      sum { requests }
      dimensions { actionType }
    }
    storage: r2StorageAdaptiveGroups(limit: 1000, filter: { datetime_geq: $sFrom, datetime_leq: $to }) {
      max { payloadSize metadataSize objectCount }
      dimensions { bucketName }
    }
  } }
}`;
type CoreResult = {
  workers: Array<{ sum: { requests: number; errors: number; subrequests: number; cpuTimeUs: number }; quantiles: { cpuTimeP50: number; cpuTimeP99: number }; dimensions: { date: string; scriptName: string; status: string } }>;
  lastHour: Array<{ sum: { requests: number; errors: number }; dimensions: { scriptName: string } }>;
  d1: Array<{ sum: { rowsRead: number; rowsWritten: number }; dimensions: { date: string; databaseId: string } }>;
  d1Size: Array<{ max: { databaseSizeBytes: number }; dimensions: { date: string; databaseId: string } }>;
};
type R2Result = {
  ops: Array<{ sum: { requests: number }; dimensions: { actionType: string } }>;
  storage: Array<{ max: { payloadSize: number; metadataSize: number; objectCount: number }; dimensions: { bucketName: string } }>;
};
// Leituras (Class B); exclusões são gratuitas; o resto conta como Class A (r2/pricing).
const R2_CLASS_B = new Set(['GetObject', 'HeadObject', 'HeadBucket', 'UsageSummary', 'GetBucketEncryption', 'GetBucketLocation', 'GetBucketCors', 'GetBucketLifecycleConfiguration']);
const R2_FREE = new Set(['DeleteObject', 'DeleteBucket', 'AbortMultipartUpload', 'DeleteObjects']);

/** Lê as métricas e monta a fotografia. Nunca lança: falha da Cloudflare vira `errors` e o resto continua. */
export async function collectSnapshot(env: Env, s: InfraSettings, t = now(), f: Fetch = fetch): Promise<Snapshot> {
  const dayStart = dayStartOf(t);
  const cyc = cycleBounds(t, s.plan === 'paid' ? s.cycleDay : 1);
  const cycleStart = s.plan === 'paid' ? cyc.start : dayStart;
  const cycleEnd = s.plan === 'paid' ? cyc.end : dayStart + DAY_MS;
  const histStart = Math.max(Math.min(cycleStart, dayStart - 6 * DAY_MS), t - 31 * DAY_MS + 60000);
  const errors: string[] = [];
  const today = utcDay(t);
  const hist = new Map<string, DayRow>();
  for (let d = dayStartOf(histStart); d <= dayStart; d += DAY_MS) hist.set(utcDay(d), { date: utcDay(d), requests: 0, errors: 0, rowsRead: 0, rowsWritten: 0, emails: 0 });

  // E-mails: contador próprio (sempre disponível).
  const monthStart = cycleBounds(t, 1).start;
  const em = await env.DB.prepare("SELECT day,n FROM infra_counters WHERE key='email' AND day>=?").bind(utcDay(Math.min(monthStart, histStart))).all<{ day: string; n: number }>();
  let emailDay = 0, emailMonth = 0;
  for (const r of em.results) {
    if (r.day === today) emailDay += r.n;
    if (r.day >= utcDay(monthStart)) emailMonth += r.n;
    const h = hist.get(r.day); if (h) h.emails += r.n;
  }
  // Tamanho deste banco, direto do D1 (sem token).
  let ownDbSize = 0;
  try { const r = await env.DB.prepare('SELECT 1').run(); ownDbSize = Number((r.meta as { size_after?: number }).size_after ?? 0); } catch { /* sem dado */ }

  const snap: Snapshot = {
    takenAt: t, plan: s.plan, dayStart, cycleStart, cycleEnd, cloudflare: 'off', errors, usage: [],
    workers: { byScript: [], cpuP50Ms: null, cpuP99Ms: null, exceededCpu: 0, lastHour: { requests: 0, errors: 0 } },
    databases: [], r2: { used: false, storageBytes: 0, classA: 0, classB: 0 }, history: [],
  };
  let reqDay = 0, reqCycle = 0, cpuCycleMs = 0, readDay = 0, writeDay = 0, readCycle = 0, writeCycle = 0;
  const dbs = new Map<string, { id: string; sizeBytes: number; rowsRead: number; rowsWritten: number }>();

  if (env.CF_ANALYTICS_TOKEN && env.CF_ACCOUNT_ID) {
    const iso = (x: number) => new Date(x).toISOString();
    try {
      const c = await gql<CoreResult>(env, CORE_QUERY, {
        account: env.CF_ACCOUNT_ID, from: iso(histStart), to: iso(t), hour: iso(t - 3600000),
        dFrom: utcDay(histStart), dTo: today, sFrom: utcDay(t - 2 * DAY_MS),
      }, f);
      snap.cloudflare = 'ok';
      const scripts = new Map<string, { name: string; requests: number; errors: number }>();
      let p50 = 0, p99 = 0, wSum = 0;
      for (const w of c.workers ?? []) {
        const d = w.dimensions.date, n = w.sum.requests;
        const h = hist.get(d); if (h) { h.requests += n; h.errors += w.sum.errors; }
        if (d === today) {
          reqDay += n;
          const sc = scripts.get(w.dimensions.scriptName) ?? { name: w.dimensions.scriptName, requests: 0, errors: 0 };
          sc.requests += n; sc.errors += w.sum.errors; scripts.set(sc.name, sc);
          if (w.dimensions.status === 'exceededResources') snap.workers.exceededCpu += n;
          // Média ponderada das medianas e pior p99 do dia (µs → ms).
          p50 += w.quantiles.cpuTimeP50 * n; wSum += n; p99 = Math.max(p99, w.quantiles.cpuTimeP99);
        }
        if (Date.parse(`${d}T00:00:00Z`) >= cycleStart) { reqCycle += n; cpuCycleMs += w.sum.cpuTimeUs / 1000; }
      }
      snap.workers.byScript = [...scripts.values()].sort((a, b) => b.requests - a.requests);
      snap.workers.cpuP50Ms = wSum ? Math.round(p50 / wSum / 10) / 100 : null;
      snap.workers.cpuP99Ms = wSum ? Math.round(p99 / 10) / 100 : null;
      for (const h of c.lastHour ?? []) { snap.workers.lastHour.requests += h.sum.requests; snap.workers.lastHour.errors += h.sum.errors; }
      for (const r of c.d1 ?? []) {
        const d = r.dimensions.date;
        const h = hist.get(d); if (h) { h.rowsRead += r.sum.rowsRead; h.rowsWritten += r.sum.rowsWritten; }
        const db = dbs.get(r.dimensions.databaseId) ?? { id: r.dimensions.databaseId, sizeBytes: 0, rowsRead: 0, rowsWritten: 0 };
        if (d === today) { readDay += r.sum.rowsRead; writeDay += r.sum.rowsWritten; db.rowsRead += r.sum.rowsRead; db.rowsWritten += r.sum.rowsWritten; }
        if (d >= utcDay(cycleStart)) { readCycle += r.sum.rowsRead; writeCycle += r.sum.rowsWritten; }
        dbs.set(db.id, db);
      }
      const lastSize = new Map<string, { date: string; v: number }>();
      for (const r of c.d1Size ?? []) {
        const prev = lastSize.get(r.dimensions.databaseId);
        if (!prev || r.dimensions.date >= prev.date) lastSize.set(r.dimensions.databaseId, { date: r.dimensions.date, v: r.max.databaseSizeBytes });
      }
      for (const [id, v] of lastSize) { const db = dbs.get(id) ?? { id, sizeBytes: 0, rowsRead: 0, rowsWritten: 0 }; db.sizeBytes = v.v; dbs.set(id, db); }
    } catch (e) {
      snap.cloudflare = 'error';
      errors.push(`Workers/D1: ${(e as Error).message}`);
    }
    try {
      const r2From = s.plan === 'paid' ? cycleStart : monthStart;
      const r = await gql<R2Result>(env, R2_QUERY, { account: env.CF_ACCOUNT_ID, from: iso(r2From), to: iso(t), sFrom: iso(t - DAY_MS) }, f);
      for (const o of r.ops ?? []) {
        const a = o.dimensions.actionType;
        if (R2_FREE.has(a)) continue;
        if (R2_CLASS_B.has(a)) snap.r2.classB += o.sum.requests; else snap.r2.classA += o.sum.requests;
      }
      const buckets = new Map<string, number>();
      for (const b of r.storage ?? []) buckets.set(b.dimensions.bucketName, Math.max(buckets.get(b.dimensions.bucketName) ?? 0, b.max.payloadSize + b.max.metadataSize));
      snap.r2.storageBytes = [...buckets.values()].reduce((a, b) => a + b, 0);
      snap.r2.used = buckets.size > 0 || snap.r2.classA + snap.r2.classB > 0;
    } catch (e) {
      errors.push(`R2: ${(e as Error).message}`);
    }
  }
  snap.databases = [...dbs.values()];
  if (!snap.databases.length && ownDbSize) snap.databases = [{ id: 'este', sizeBytes: ownDbSize, rowsRead: 0, rowsWritten: 0 }];
  snap.history = [...hist.values()];

  const cf = snap.cloudflare === 'ok';
  const u = (x: Omit<Usage, 'projected'> & { projected?: number | null }): Usage => ({ projected: null, ...x });
  const dayProj = (v: number) => project(v, dayStart, dayStart + DAY_MS, t);
  const cycProj = (v: number) => project(v, cycleStart, cycleEnd, t);
  if (cf && s.plan === 'free') {
    snap.usage.push(
      u({ key: 'requests', label: 'Acessos ao site hoje', group: 'site', used: reqDay, limit: LIMITS.free.requestsDay, unit: 'count', period: 'day', projected: dayProj(reqDay), source: 'cloudflare', help: 'Toda abertura de página, chamada do app e rotina automática conta. Passou do limite, o site para até 20h (horário de MS).' }),
      u({ key: 'cpu', label: 'Processamento por acesso (pior caso)', group: 'site', used: snap.workers.cpuP99Ms ?? 0, limit: LIMITS.free.cpuMsPerRequest, unit: 'ms', period: 'day', source: 'cloudflare', help: 'No plano grátis cada acesso pode usar até 10 ms de processamento. Acima disso, aquele acesso falha.' }),
      u({ key: 'rowsRead', label: 'Leituras no banco hoje', group: 'banco', used: readDay, limit: LIMITS.free.rowsReadDay, unit: 'count', period: 'day', projected: dayProj(readDay), source: 'cloudflare', help: 'Linhas lidas pelo sistema. Passou do limite, o banco recusa consultas até 20h (MS).' }),
      u({ key: 'rowsWritten', label: 'Gravações no banco hoje', group: 'banco', used: writeDay, limit: LIMITS.free.rowsWrittenDay, unit: 'count', period: 'day', projected: dayProj(writeDay), source: 'cloudflare', help: 'Linhas gravadas (compras, cupons, acessos). Passou do limite, o banco recusa gravações até 20h (MS).' }),
    );
  }
  if (cf && s.plan === 'paid') {
    snap.usage.push(
      u({ key: 'requests', label: 'Acessos ao site no mês', group: 'site', used: reqCycle, limit: LIMITS.paid.requestsMonth, unit: 'count', period: 'month', projected: cycProj(reqCycle), source: 'cloudflare', help: 'Incluídos no plano pago. Acima disso o site continua no ar e a Cloudflare cobra US$ 0,30 por milhão.' }),
      u({ key: 'cpuMonth', label: 'Processamento no mês', group: 'site', used: Math.round(cpuCycleMs), limit: LIMITS.paid.cpuMsMonth, unit: 'ms', period: 'month', projected: cycProj(cpuCycleMs), source: 'cloudflare', help: 'Incluído no plano pago. Acima disso a Cloudflare cobra US$ 0,02 por milhão de ms.' }),
      u({ key: 'rowsRead', label: 'Leituras no banco no mês', group: 'banco', used: readCycle, limit: LIMITS.paid.rowsReadMonth, unit: 'count', period: 'month', projected: cycProj(readCycle), source: 'cloudflare', help: 'Incluídas no plano pago. Acima disso há cobrança por milhão de linhas.' }),
      u({ key: 'rowsWritten', label: 'Gravações no banco no mês', group: 'banco', used: writeCycle, limit: LIMITS.paid.rowsWrittenMonth, unit: 'count', period: 'month', projected: cycProj(writeCycle), source: 'cloudflare', help: 'Incluídas no plano pago. Acima disso a Cloudflare cobra US$ 1 por milhão de linhas.' }),
    );
  }
  const biggest = Math.max(0, ...snap.databases.map(d => d.sizeBytes));
  const totalDb = snap.databases.reduce((a, d) => a + d.sizeBytes, 0);
  if (biggest) {
    snap.usage.push(u({ key: 'dbSize', label: 'Tamanho do banco', group: 'banco', used: biggest, limit: LIMITS[s.plan].dbSize, unit: 'bytes', period: 'now', source: cf ? 'cloudflare' : 'sistema', help: s.plan === 'free' ? 'No plano grátis cada banco pode ter até 500 MB. Cheio, não aceita gravações novas.' : 'No plano pago cada banco pode ter até 10 GB.' }));
    if (cf) snap.usage.push(u({ key: 'dbTotal', label: 'Bancos somados na conta', group: 'banco', used: totalDb, limit: LIMITS.d1StorageAccount, unit: 'bytes', period: 'now', source: 'cloudflare', help: s.plan === 'free' ? 'Somando homologação e produção, até 5 GB no plano grátis.' : '5 GB incluídos; acima disso há cobrança de US$ 0,75 por GB ao mês.' }));
  }
  if (cf && snap.r2.used) {
    snap.usage.push(
      u({ key: 'r2Storage', label: 'Arquivos guardados (R2)', group: 'arquivos', used: snap.r2.storageBytes, limit: LIMITS.r2.storage, unit: 'bytes', period: 'now', source: 'cloudflare', help: '10 GB gratuitos; acima disso há cobrança mensal por GB.' }),
      u({ key: 'r2A', label: 'Gravações de arquivos no mês', group: 'arquivos', used: snap.r2.classA, limit: LIMITS.r2.classAMonth, unit: 'count', period: 'month', source: 'cloudflare', help: '1 milhão grátis por mês (operações Class A).' }),
      u({ key: 'r2B', label: 'Leituras de arquivos no mês', group: 'arquivos', used: snap.r2.classB, limit: LIMITS.r2.classBMonth, unit: 'count', period: 'month', source: 'cloudflare', help: '10 milhões grátis por mês (operações Class B).' }),
    );
  }
  snap.usage.push(
    u({ key: 'emailDay', label: 'E-mails enviados hoje', group: 'email', used: emailDay, limit: s.emailDayLimit, unit: 'count', period: 'day', projected: dayProj(emailDay), source: 'sistema', help: 'Cota diária do provedor de e-mail (Resend grátis: 100 por dia). Passou, os e-mails, inclusive códigos de login, falham até o dia seguinte.' }),
    u({ key: 'emailMonth', label: 'E-mails enviados no mês', group: 'email', used: emailMonth, limit: s.emailMonthLimit, unit: 'count', period: 'month', projected: project(emailMonth, monthStart, cycleBounds(t, 1).end, t), source: 'sistema', help: 'Cota mensal do provedor de e-mail (Resend grátis: 3.000 por mês).' }),
  );
  // IA dos roteiros (DEC-068): contador próprio contra o orçamento diário do painel (que fica abaixo da cota grátis da conta).
  const [ai, aiCfg] = await Promise.all([aiUsageToday(env, t), aiSettings(env)]);
  if (env.AI || ai.neurons > 0) {
    snap.usage.push(u({ key: 'aiDay', label: 'IA usada hoje (sugestões de roteiro)', group: 'ia', used: ai.neurons, limit: aiCfg.budget, unit: 'count', period: 'day', source: 'sistema',
      help: `Orçamento diário deste ambiente em "neurons" da Cloudflare (${ai.calls} pedido(s) hoje). A conta tem ${AI_FREE_NEURONS_DAY.toLocaleString('pt-BR')} grátis por dia, somando homologação e produção; o sistema recusa novos pedidos antes de passar do orçamento. Zera às 20h (horário de MS).` }));
  }
  return snap;
}

// ---------- Avisos ----------
export type AlertDraft = { key: string; metric: string; level: 'WARN' | 'CRIT'; message: string; value: number | null; limit: number | null };
const fmt = (v: number, unit: Usage['unit']) => unit === 'bytes' ? `${(v / MB).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB` : unit === 'ms' ? `${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} ms` : Math.round(v).toLocaleString('pt-BR');
const pct = (v: number) => `${Math.round(v * 100)}%`;

/** Regras dos avisos. Cada chave inclui o período, então o mesmo aviso não se repete dentro dele. */
export function evaluate(snap: Snapshot, s: InfraSettings, previous: Array<{ cloudflare: Snapshot['cloudflare'] }> = []): AlertDraft[] {
  const out: AlertDraft[] = [];
  const day = utcDay(snap.takenAt);
  const periodKey = (p: Period) => p === 'day' ? day : p === 'month' ? utcDay(snap.plan === 'paid' ? snap.cycleStart : cycleBounds(snap.takenAt, 1).start) : day.slice(0, 7);
  const paidCost = snap.plan === 'paid';
  for (const u of snap.usage) {
    // CPU por acesso oscila muito; o aviso vem só quando acessos falham de fato (cpuExceeded, abaixo).
    if (!u.limit || u.key === 'cpu') continue;
    const ratio = u.used / u.limit;
    const level = ratio * 100 >= s.critPct ? 'CRIT' : ratio * 100 >= s.warnPct ? 'WARN' : null;
    const consequence = u.group === 'email' ? 'e-mails podem deixar de sair' : u.group === 'ia' ? 'novas sugestões por IA ficam bloqueadas até 20h (MS), sem custo; a sugestão automática continua' : paidCost && u.key !== 'dbSize' ? 'passa a ter cobrança extra' : 'o sistema pode parar até o limite zerar';
    if (level) {
      out.push({ key: `${u.key}:${level}:${periodKey(u.period)}`, metric: u.key, level, value: u.used, limit: u.limit,
        message: `${u.label}: ${fmt(u.used, u.unit)} de ${fmt(u.limit, u.unit)} (${pct(ratio)}). Se chegar a 100%, ${consequence}.` });
    } else if (u.projected !== null && u.projected >= u.limit) {
      out.push({ key: `${u.key}:PROJ:${periodKey(u.period)}`, metric: u.key, level: 'WARN', value: u.projected, limit: u.limit,
        message: `${u.label}: no ritmo atual chega a ${fmt(u.projected, u.unit)} até o fim do ${u.period === 'day' ? 'dia' : 'mês'}, acima do limite de ${fmt(u.limit, u.unit)}.` });
    }
  }
  if (snap.workers.exceededCpu > 0 && snap.plan === 'free') {
    out.push({ key: `cpuExceeded:WARN:${day}`, metric: 'cpuExceeded', level: 'WARN', value: snap.workers.exceededCpu, limit: 0,
      message: `${snap.workers.exceededCpu.toLocaleString('pt-BR')} acesso(s) hoje passaram do limite de processamento do plano grátis e falharam. Vale ativar o plano pago.` });
  }
  const lh = snap.workers.lastHour;
  if (lh.requests >= 50 && lh.errors / lh.requests >= 0.05) {
    const hour = new Date(snap.takenAt).toISOString().slice(0, 13);
    const crit = lh.errors / lh.requests >= 0.2;
    out.push({ key: `errors:${crit ? 'CRIT' : 'WARN'}:${hour}`, metric: 'errors', level: crit ? 'CRIT' : 'WARN', value: lh.errors, limit: lh.requests,
      message: `Na última hora, ${lh.errors.toLocaleString('pt-BR')} de ${lh.requests.toLocaleString('pt-BR')} acessos deram erro (${pct(lh.errors / lh.requests)}).` });
  }
  if (snap.cloudflare === 'error' && previous.length >= 2 && previous.slice(0, 2).every(p => p.cloudflare === 'error')) {
    out.push({ key: `collect:WARN:${day}`, metric: 'collect', level: 'WARN', value: null, limit: null,
      message: `Não consegui ler as métricas da Cloudflare nas últimas 3 tentativas (${snap.errors[0] ?? 'erro desconhecido'}). Confira o token de leitura.` });
  }
  return out;
}

/** Grava os avisos novos e avisa os administradores por e-mail e notificação (se ligados). Devolve os avisos novos. */
export async function raiseAlerts(env: Env, drafts: AlertDraft[], s: InfraSettings, t = now()): Promise<AlertDraft[]> {
  const fresh: AlertDraft[] = [];
  for (const a of drafts) {
    const r = await env.DB.prepare('INSERT INTO infra_alerts(id,dedupe_key,metric,level,message,value,limit_value,created_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(dedupe_key) DO NOTHING')
      .bind(newId('inf'), a.key, a.metric, a.level, a.message, a.value, a.limit, t).run();
    if (r.meta.changes) fresh.push(a);
  }
  if (!fresh.length || (!s.notifyEmail && !s.notifyPush)) return fresh;
  const admins = await env.DB.prepare("SELECT DISTINCT u.id,u.email FROM users u JOIN user_roles r ON r.user_id=u.id AND r.role='ADMIN' AND r.revoked_at IS NULL WHERE u.blocked_at IS NULL")
    .all<{ id: string; email: string }>();
  const crit = fresh.some(a => a.level === 'CRIT');
  const title = `${crit ? 'URGENTE: ' : ''}uso da Cloudflare perto do limite`;
  const stmts: D1PreparedStatement[] = [];
  for (const adm of admins.results) {
    const tag = `${fresh.map(a => a.key).join('|').slice(0, 150)}:${adm.id}`;
    if (s.notifyEmail) {
      const m = layout(`Painel Tooru: ${title}`, [...fresh.map(a => `${a.level === 'CRIT' ? '[Crítico]' : '[Atenção]'} ${a.message}`), 'Detalhes no painel: Uso e limites.']);
      stmts.push(enqueueEmailStmt(env.DB, 'INFRA_ALERT', `infra:${tag}`, { to: adm.email, subject: `Painel Tooru: ${title}`, ...m }));
    }
    if (s.notifyPush) stmts.push(enqueueUserPushStmt(env.DB, adm.id, `infrap:${tag}`, { title: `Tooru: ${title}`, body: fresh[0]!.message.slice(0, 160), url: '/#/admin/sistema', tag: 'infra' }, t));
  }
  if (stmts.length) await env.DB.batch(stmts);
  return fresh;
}

/** Uma rodada: lê, guarda a fotografia (retenção de 40 dias) e avalia os avisos. */
export async function runInfra(env: Env, opts: { force?: boolean; t?: number; fetch?: Fetch } = {}): Promise<Snapshot | null> {
  const t = opts.t ?? now();
  const last = await env.DB.prepare('SELECT data_json,taken_at FROM infra_snapshots ORDER BY taken_at DESC LIMIT 3').all<{ data_json: string; taken_at: number }>();
  // Rotina automática: no máximo 1 leitura a cada ~hora (a rotina roda a cada 5 min).
  if (!opts.force && last.results[0] && t - last.results[0].taken_at < 55 * 60000) return null;
  const s = await infraSettings(env);
  const snap = await collectSnapshot(env, s, t, opts.fetch);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO infra_snapshots(id,taken_at,ok,data_json) VALUES(?,?,?,?)').bind(newId('snp'), t, snap.cloudflare === 'error' ? 0 : 1, JSON.stringify(snap)),
    env.DB.prepare('DELETE FROM infra_snapshots WHERE taken_at<?').bind(t - 40 * DAY_MS),
    env.DB.prepare('DELETE FROM infra_counters WHERE day<?').bind(utcDay(t - 70 * DAY_MS)),
  ]);
  const previous = last.results.map(r => JSON.parse(r.data_json) as Snapshot);
  await raiseAlerts(env, evaluate(snap, s, previous), s, t);
  return snap;
}

import type { Env } from './env';
import { fail } from './http';
import { now } from './util';

/**
 * IA da Cloudflare (Workers AI) dentro da cota gratuita (DEC-068).
 * A conta tem 10.000 "neurons" grátis por dia (Free e Paid), zerando 00:00 UTC; no plano grátis, acima disso a chamada
 * falha; no pago, a Cloudflare cobra o excedente. Por isso o sistema tem um orçamento diário PRÓPRIO (painel, padrão 3.000,
 * máximo 4.500 por ambiente: homologação + produção somam no máximo 9.000) e recusa a chamada ANTES de passar dele.
 * Conferido em 11/12/2026: developers.cloudflare.com/workers-ai/platform/pricing.
 */
export const AI_FREE_NEURONS_DAY = 10_000;
export const AI_BUDGET_MAX = 4_500;
/** Modelo e custo em neurons por milhão de tokens (tabela da página de preços). */
export const AI_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const RATES: Record<string, { input: number; output: number }> = {
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast': { input: 26_668, output: 204_805 },
  '@cf/meta/llama-3.1-8b-instruct-fp8-fast': { input: 4_119, output: 34_868 },
};
const rate = (model: string) => RATES[model] ?? { input: 31_876, output: 204_805 };

export type AiSettings = { enabled: boolean; budget: number };
export async function aiSettings(env: Env): Promise<AiSettings> {
  const rows = await env.DB.prepare("SELECT key,value FROM settings WHERE key IN ('ai_enabled','ai_neurons_day_budget')").all<{ key: string; value: string }>();
  const v = Object.fromEntries(rows.results.map(r => [r.key, r.value]));
  const b = Number(v.ai_neurons_day_budget);
  return { enabled: (v.ai_enabled ?? '1') === '1', budget: Number.isFinite(b) && b > 0 ? Math.min(AI_BUDGET_MAX, Math.round(b)) : 3000 };
}

const day = (t: number) => new Date(t).toISOString().slice(0, 10);
export async function aiUsageToday(env: Env, t = now()): Promise<{ neurons: number; calls: number }> {
  const r = await env.DB.prepare("SELECT key,n FROM infra_counters WHERE day=? AND key IN ('ai_neurons','ai_calls')").bind(day(t)).all<{ key: string; n: number }>();
  const m = Object.fromEntries(r.results.map(x => [x.key, x.n]));
  return { neurons: m.ai_neurons ?? 0, calls: m.ai_calls ?? 0 };
}

/** Tokens estimados por caracteres (≈ 3,5 caracteres por token em português; arredonda para cima, a favor da cota). */
export const estimateTokens = (chars: number) => Math.ceil(chars / 3.5);
export function neuronsFor(model: string, inputTokens: number, outputTokens: number): number {
  const r = rate(model);
  return Math.ceil((inputTokens * r.input + outputTokens * r.output) / 1_000_000);
}

export type AiStatus = { available: boolean; reason: 'ok' | 'sem_binding' | 'desligada' | 'cota'; model: string; budget: number; used: number; calls: number; freeAccount: number; perCallMax: number };
/** Situação para o painel: se dá para pedir agora e quanto da cota do dia já foi usado. */
export async function aiStatus(env: Env, perCallMax: number, t = now()): Promise<AiStatus> {
  const [s, u] = await Promise.all([aiSettings(env), aiUsageToday(env, t)]);
  const reason = !env.AI ? 'sem_binding' : !s.enabled ? 'desligada' : u.neurons + perCallMax > s.budget ? 'cota' : 'ok';
  return { available: reason === 'ok', reason, model: AI_MODEL, budget: s.budget, used: u.neurons, calls: u.calls, freeAccount: AI_FREE_NEURONS_DAY, perCallMax };
}

type Message = { role: 'system' | 'user'; content: string };
/**
 * Uma chamada ao modelo, com a cota conferida antes (pelo pior caso: entrada estimada + todo o máximo de saída) e o consumo
 * real gravado depois (pelos tokens que a Cloudflare devolve; sem eles, fica o pior caso). Recusa com 429 AI_QUOTA.
 */
export async function runAi(env: Env, messages: Message[], opts: { maxTokens: number; jsonSchema?: Record<string, unknown>; jsonObject?: boolean; t?: number }): Promise<string> {
  const t = opts.t ?? now();
  if (!env.AI) fail(503, 'AI_UNAVAILABLE');
  const s = await aiSettings(env);
  if (!s.enabled) fail(503, 'AI_DISABLED');
  const inTok = estimateTokens(messages.reduce((a, m) => a + m.content.length, 0) + 200);
  const worst = neuronsFor(AI_MODEL, inTok, opts.maxTokens);
  // Reserva o pior caso de forma atômica: se outra chamada passou na frente e estourou o orçamento, esta não sai.
  const d = day(t);
  const reserved = await env.DB.prepare(
    `INSERT INTO infra_counters(day,key,n) SELECT ?, 'ai_neurons', ? WHERE ? <= ?
     ON CONFLICT(day,key) DO UPDATE SET n=n+excluded.n WHERE infra_counters.n + excluded.n <= ?`,
  ).bind(d, worst, worst, s.budget, s.budget).run();
  if (!reserved.meta.changes) fail(429, 'AI_QUOTA', { used: (await aiUsageToday(env, t)).neurons, budget: s.budget, need: worst });
  let out: unknown;
  try {
    out = await env.AI!.run(AI_MODEL, {
      messages, max_tokens: opts.maxTokens, temperature: opts.jsonObject ? 0.2 : 0.4,
      ...(opts.jsonSchema ? { response_format: { type: 'json_schema', json_schema: opts.jsonSchema } } : opts.jsonObject ? { response_format: { type: 'json_object' } } : {}),
    });
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    const quota = /quota|neuron|429|4006/i.test(msg);
    // Só devolve a reserva se a cota do provedor recusou a execução. Em falha incerta,
    // mantém o pior caso para não arriscar cobrança; não expõe texto do provedor.
    if (quota) await env.DB.prepare("UPDATE infra_counters SET n=MAX(0,n-?) WHERE day=? AND key='ai_neurons'").bind(worst, d).run();
    else await env.DB.prepare("INSERT INTO infra_counters(day,key,n) VALUES(?,'ai_calls',1) ON CONFLICT(day,key) DO UPDATE SET n=n+1").bind(d).run();
    if (!quota && /json mode|json schema|response_format|structured output/i.test(msg)) fail(502, 'AI_FORMAT');
    fail(quota ? 429 : 502, quota ? 'AI_QUOTA_CLOUDFLARE' : 'AI_FAILED');
  }
  const o = (out ?? {}) as { response?: unknown; result?: { response?: unknown; usage?: { prompt_tokens?: number; completion_tokens?: number } }; choices?: Array<{ message?: { content?: unknown } }>; roteiros?: unknown; usage?: { prompt_tokens?: number; completion_tokens?: number } };
  const payload = typeof out === 'string' || Array.isArray(out) ? out : o.response ?? o.result?.response ?? o.choices?.[0]?.message?.content ?? (Array.isArray(o.roteiros) ? { roteiros: o.roteiros } : undefined);
  const text = typeof payload === 'string' ? payload : payload != null ? JSON.stringify(payload) : '';
  const usage = o.usage ?? o.result?.usage;
  const real = typeof usage?.prompt_tokens === 'number' && typeof usage?.completion_tokens === 'number' && Number.isFinite(usage.prompt_tokens) && Number.isFinite(usage.completion_tokens) && usage.prompt_tokens >= 0 && usage.completion_tokens >= 0
    ? neuronsFor(AI_MODEL, usage.prompt_tokens, usage.completion_tokens)
    : worst;
  await env.DB.batch([
    // Acerta a reserva para o consumo real (nunca abaixo de zero) e conta a chamada.
    env.DB.prepare("UPDATE infra_counters SET n=MAX(0,n-?+?) WHERE day=? AND key='ai_neurons'").bind(worst, real, d),
    env.DB.prepare("INSERT INTO infra_counters(day,key,n) VALUES(?,'ai_calls',1) ON CONFLICT(day,key) DO UPDATE SET n=n+1").bind(d),
  ]);
  return text;
}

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
export async function runAi(env: Env, messages: Message[], opts: { maxTokens: number; jsonSchema?: Record<string, unknown>; t?: number }): Promise<string> {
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
      messages, max_tokens: opts.maxTokens, temperature: 0.6,
      ...(opts.jsonSchema ? { response_format: { type: 'json_schema', json_schema: opts.jsonSchema } } : {}),
    });
  } catch (e) {
    // Falhou na Cloudflare: devolve a reserva (a chamada não foi cobrada) e informa o motivo.
    await env.DB.prepare("UPDATE infra_counters SET n=MAX(0,n-?) WHERE day=? AND key='ai_neurons'").bind(worst, d).run();
    const msg = String((e as Error)?.message ?? e);
    fail(502, /limit|quota|neuron|429|4006/i.test(msg) ? 'AI_QUOTA_CLOUDFLARE' : 'AI_FAILED', msg.slice(0, 200));
  }
  const o = out as { response?: unknown; usage?: { prompt_tokens?: number; completion_tokens?: number } };
  const text = typeof o.response === 'string' ? o.response : o.response !== undefined ? JSON.stringify(o.response) : '';
  const real = o.usage?.prompt_tokens !== undefined && o.usage.completion_tokens !== undefined
    ? neuronsFor(AI_MODEL, o.usage.prompt_tokens, o.usage.completion_tokens)
    : neuronsFor(AI_MODEL, inTok, estimateTokens(text.length));
  await env.DB.batch([
    // Acerta a reserva para o consumo real (nunca abaixo de zero) e conta a chamada.
    env.DB.prepare("UPDATE infra_counters SET n=MAX(0,n-?+?) WHERE day=? AND key='ai_neurons'").bind(worst, Math.min(real, worst * 2), d),
    env.DB.prepare("INSERT INTO infra_counters(day,key,n) VALUES(?,'ai_calls',1) ON CONFLICT(day,key) DO UPDATE SET n=n+1").bind(d),
  ]);
  return text;
}

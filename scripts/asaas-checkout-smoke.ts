// Teste manual contra o Asaas SANDBOX: cria um checkout igual ao do sistema e mostra a resposta.
// Uso (na automação de diagnóstico): ASAAS_API_KEY=... node dist-scripts/asaas-checkout-smoke.mjs
import { createCheckout, AsaasError } from '../src/worker/lib/asaas';
import type { Env } from '../src/worker/lib/env';

const env = { APP_ENV: 'homolog', ASAAS_API_KEY: process.env.ASAAS_API_KEY } as unknown as Env;
// ONLY_CARD=1 tira o Pix do pedido (só para isolar problemas de configuração da conta).
if (process.env.ONLY_CARD) {
  const orig = globalThis.fetch;
  globalThis.fetch = (async (u: RequestInfo | URL, init?: RequestInit) => {
    if (init?.body) { const b = JSON.parse(String(init.body)); b.billingTypes = ['CREDIT_CARD']; init = { ...init, body: JSON.stringify(b) }; }
    return orig(u, init);
  }) as typeof fetch;
}
const t0 = Date.now();
const installments = Number(process.env.MAX_INSTALLMENTS ?? '10');
try {
  const r = await createCheckout(env, {
    externalReference: `CDR-SMOKE-${Date.now()}`, amountCents: 9990, maxInstallments: installments,
    itemName: 'Clube do Rolê', itemDescription: 'Teste de diagnóstico', returnUrl: 'https://clube-role-homolog.kbl-empresas.workers.dev/#/compra/teste',
    minutesToExpire: 30, customerEmail: 'teste@exemplo.com', customerName: 'Teste',
  });
  console.log('OK checkout', r.id, r.link, `${Date.now() - t0}ms`);
} catch (e) {
  console.log('FALHOU', `${Date.now() - t0}ms`, e instanceof AsaasError ? `${e.status} ${e.body}` : String(e));
  process.exitCode = 1;
}

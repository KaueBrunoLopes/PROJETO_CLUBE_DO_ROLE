// Teste manual contra o Asaas SANDBOX: cria um checkout igual ao do sistema e mostra a resposta.
// Uso (na automação de diagnóstico): ASAAS_API_KEY=... node dist-scripts/asaas-checkout-smoke.mjs
import { createCheckout, AsaasError } from '../src/worker/lib/asaas';
import type { Env } from '../src/worker/lib/env';

const env = { APP_ENV: 'homolog', ASAAS_API_KEY: process.env.ASAAS_API_KEY } as unknown as Env;
const installments = Number(process.env.MAX_INSTALLMENTS ?? '10');
try {
  const r = await createCheckout(env, {
    externalReference: `CDR-SMOKE-${Date.now()}`, amountCents: 9990, maxInstallments: installments,
    itemName: 'Clube do Rolê', itemDescription: 'Teste de diagnóstico', returnUrl: 'https://clube-role-homolog.kbl-empresas.workers.dev/#/compra/teste',
    minutesToExpire: 30, customerEmail: 'teste@exemplo.com', customerName: 'Teste',
  });
  console.log('OK checkout', r.id, r.link);
} catch (e) {
  console.log('FALHOU', e instanceof AsaasError ? `${e.status} ${e.body}` : String(e));
  process.exitCode = 1;
}

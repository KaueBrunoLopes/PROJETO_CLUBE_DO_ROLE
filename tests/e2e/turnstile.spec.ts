import { expect, test } from '@playwright/test';
import { login } from './helpers';

// Regressão (homologação 10/12): com Turnstile ligado, o widget não montava na tela de compra
// porque ela mostra "Carregando…" antes, e o botão "Ir para o pagamento" ficava travado.
test('botão de pagamento libera quando o anti-robô responde', async ({ page }) => {
  await login(page, `turnstile${Date.now()}@exemplo.test`, '/#/conta');
  await expect(page.getByRole('button', { name: 'Continuar' }).or(page.getByRole('navigation', { name: 'Navegação' }))).toBeVisible();
  await page.route('**/api/public/config', async route => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), turnstileSiteKey: '1x00000000000000000000AA' } });
  });
  await page.route('https://challenges.cloudflare.com/**', route => route.fulfill({
    contentType: 'application/javascript',
    body: 'window.turnstile={render:(el,o)=>{el.textContent="verificado";setTimeout(()=>o.callback("tok"),300);return "w1"},reset:()=>{},remove:()=>{}};',
  }));
  await page.goto('/#/comprar/edi_demo');
  const terms = page.getByText('Declaro que tenho 18 anos ou mais.');
  const pay = page.getByRole('button', { name: 'Ir para o pagamento' });
  await expect(terms.or(pay)).toBeVisible();
  if (await terms.isVisible()) {
    await page.getByRole('checkbox', { name: /18 anos/ }).check();
    await page.getByRole('checkbox', { name: /Li e aceito/ }).check();
    await page.getByRole('button', { name: 'Continuar' }).click();
  }
  await expect(page.getByText('verificado')).toBeVisible();
  await expect(pay).toBeEnabled();
});

test('compra: edição do cupom invalida preço, remover retorna à cotação sem desconto', async ({ page }) => {
  await login(page, `uxquote${Date.now()}@exemplo.test`, '/#/comprar/edi_demo');
  const terms = page.getByRole('checkbox', { name: /18 anos/ });
  const pay = page.getByRole('button', { name: 'Ir para o pagamento' });
  await expect(terms.or(pay)).toBeVisible();
  if (await terms.isVisible()) {
    await terms.check();
    await page.getByRole('checkbox', { name: /Li e aceito/ }).check();
    await page.getByRole('button', { name: 'Continuar' }).click();
  }
  await expect(pay).toBeEnabled();
  await page.route('**/api/purchases/quote', async route => {
    const code = route.request().postDataJSON().promoCode;
    if (code && code !== 'TESTE') await route.fulfill({ status: 409, json: { error: 'PROMO_INVALID' } });
    else await route.fulfill({ json: { originalCents: 9900, discountCents: code ? 900 : 0, amountCents: code ? 9000 : 9900, maxInstallments: 3 } });
  });
  const promo = page.getByLabel('Cupom de desconto');
  await promo.fill('TESTE');
  await expect(pay).toBeDisabled();
  await page.getByRole('button', { name: 'Aplicar' }).click();
  await expect(pay).toBeEnabled();
  await expect(page.locator('.cr-price .v')).toContainText('90,00');
  await promo.fill('OUTRO');
  await expect(pay).toBeDisabled();
  await page.getByRole('button', { name: 'Aplicar' }).click();
  await expect(page.getByRole('alert')).toContainText('Cupom inválido');
  await expect(pay).toBeDisabled();
  await page.getByRole('button', { name: 'Remover cupom' }).click();
  await expect(pay).toBeEnabled();
  await expect(page.locator('.cr-price .v')).toContainText('99,00');
});

test('retorno de pagamento retenta consulta temporariamente indisponível sem criar cobrança', async ({ page }) => {
  await login(page, `uxstatus${Date.now()}@exemplo.test`, '/#/conta');
  // O helper pode retornar quando "Entrar" muda para "Entrando", antes
  // do reload do login. A tela de termos confirma que a sessão já carregou.
  await expect(page.getByRole('heading', { name: 'Antes de começar' })).toBeVisible();
  let attempts = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let created = 0;
  await page.route('**/api/purchases', async route => {
    if (route.request().method() === 'POST') {
      created++;
      await route.abort();
    } else await route.continue();
  });
  await page.route('**/api/purchases/ux-status-fixture', async route => {
    attempts++;
    if (attempts === 1) await route.fulfill({ status: 503, json: { error: 'INTERNAL' } });
    else {
      // Não deixar a resposta seguinte apagar o erro antes da asserção.
      await gate;
      await route.fulfill({ json: { status: 'CONFIRMED', kind: 'SELF' } });
    }
  });
  try {
    await page.goto('/#/compra/ux-status-fixture');
    await expect(page.getByText(/Vamos tentar novamente/)).toBeVisible();
    // Exigir nova consulta automática, sem clicar em "Consultar novamente".
    await expect.poll(() => attempts, { timeout: 12000 }).toBeGreaterThanOrEqual(2);
    release();
    await expect(page.getByText('Pagamento confirmado', { exact: true })).toBeVisible({ timeout: 12000 });
    expect(created).toBe(0);
  } finally { release(); }
});

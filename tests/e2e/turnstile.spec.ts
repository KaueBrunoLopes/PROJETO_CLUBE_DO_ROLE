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

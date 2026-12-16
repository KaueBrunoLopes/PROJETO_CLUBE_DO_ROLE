import { devices, expect, type Browser, type Page } from '@playwright/test';
import { login } from './helpers';

const SHOTS = process.env.SHOTS_DIR;

/**
 * Roteiros de economia (DEC-068): sugestão vira rascunho, admin publica e o assinante vê no Início.
 * Roda dentro do teste do admin.spec (precisa da sessão do admin já com MFA, que só é configurável uma vez na base do E2E).
 */
export async function roteirosEconomia(page: Page, browser: Browser) {
  await page.getByRole('link', { name: 'Roteiros de economia' }).click();
  await expect(page.getByRole('heading', { name: 'Roteiros de economia' })).toBeVisible();
  // Local não tem a IA da Cloudflare: o botão explica e a sugestão automática (sem custo) funciona.
  await expect(page.getByRole('button', { name: 'Sugerir com IA' })).toBeDisabled();
  await expect(page.getByText(/só funciona na homologação e na produção/)).toBeVisible();
  await page.getByRole('button', { name: 'Sugestão automática (sem IA)' }).click();
  await expect(page.getByText(/rascunho\(s\) criado\(s\)/)).toBeVisible();
  const card = page.locator('.rot-card', { hasText: 'Noite a dois' });
  await expect(card).toContainText('Sugestão automática');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/roteiros-01-painel-rascunhos.png`, fullPage: true });
  await card.getByRole('button', { name: 'Publicar' }).click();
  await expect(page.getByRole('heading', { name: /Publicados/ })).toContainText('(1)');

  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const ana = await ctx.newPage();
  await login(ana, 'ana@exemplo.test');
  const terms = ana.getByLabel('Declaro que tenho 18 anos ou mais.');
  await expect(ana.getByRole('heading', { name: /Antes de começar|Bora pro rolê/ })).toBeVisible();
  if (await terms.isVisible()) {
    await terms.check();
    await ana.getByRole('checkbox', { name: /Li e aceito/ }).check();
    await ana.getByRole('button', { name: 'Continuar' }).click();
  }
  await expect(ana.getByRole('heading', { name: /Bora pro rolê/ })).toBeVisible();
  const rots = ana.getByRole('region', { name: 'Roteiros prontos de economia' });
  await expect(rots.getByRole('heading', { name: 'Roteiros prontos' })).toBeVisible();
  await expect(rots.locator('.cr-rot')).toContainText('Noite a dois');
  if (SHOTS) await ana.screenshot({ path: `${SHOTS}/roteiros-02-inicio-roteiros.png` });
  await rots.locator('.cr-rot').first().click();
  const folha = ana.getByRole('dialog', { name: 'Noite a dois' });
  await expect(folha).toContainText('Economia de até');
  if (SHOTS) await ana.screenshot({ path: `${SHOTS}/roteiros-03-roteiro-aberto.png` });
  // Outra spec pode ter usado um dos cupons (parada desativada): abre a primeira disponível.
  await folha.locator('.parada:not([disabled])').first().click();
  await expect(ana.getByRole('button', { name: /Usar agora no balcão|Gerar código/ }).first()).toBeVisible();
  await ana.getByRole('button', { name: 'Voltar' }).click();
  // Em "Usar cupom" os roteiros não aparecem: as duas telas ficam diferentes.
  await ana.evaluate(() => { location.hash = '#/conta/cupons'; });
  await expect(ana.getByRole('heading', { name: 'Usar cupom' })).toBeVisible();
  await expect(ana.getByRole('region', { name: 'Roteiros prontos de economia' })).toHaveCount(0);
  await ctx.close();

  // Tira do ar de novo para não interferir em outras specs.
  await page.locator('.rot-card', { hasText: 'Noite a dois' }).getByRole('button', { name: 'Tirar do ar' }).click();
  await expect(page.getByRole('heading', { name: /Publicados/ })).toContainText('(0)');
}

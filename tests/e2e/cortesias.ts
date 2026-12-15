import { devices, expect, type Browser, type Page } from '@playwright/test';
import { login } from './helpers';

const shot = (name: string) => (process.env.SHOTS_DIR ? `${process.env.SHOTS_DIR}/${name}.png` : undefined);

/**
 * Cortesias (DEC-065): admin dá cortesia só de cupons escolhidos, com prazo, e abre o WhatsApp; quem recebe vê só esses cupons.
 * Roda dentro do teste do admin (admin.spec.ts), que já passou pelo MFA: o segredo do MFA só aparece no primeiro acesso.
 */
export async function cortesiasNoPainel(page: Page, browser: Browser) {
  await page.getByRole('link', { name: 'Assinantes' }).click();
  // Prints de página inteira: o topo fixo não aparece no meio da imagem.
  if (process.env.SHOTS_DIR) await page.addStyleTag({ content: 'header{position:static!important}' });

  const form = page.locator('form', { has: page.getByRole('heading', { name: 'Dar cortesia' }) });
  await page.getByLabel('E-mail de quem recebe').fill('maria@exemplo.test');
  await form.getByRole('combobox', { name: 'Campanha', exact: true }).selectOption({ label: 'Três Lagoas · Edição Demo' });
  await page.getByLabel('Motivo (fica na auditoria)').fill('Influenciadora local');
  await page.getByText('Só cupons escolhidos').click();
  await page.getByRole('checkbox', { name: /Cantina Exemplo/ }).check();
  await page.getByRole('checkbox', { name: /Bar da Lagoa/ }).check();
  await page.getByText('Escolher prazo').click();
  await page.getByRole('button', { name: '15 dias' }).click();
  await form.scrollIntoViewIfNeeded();
  if (shot('01-dar-cortesia')) await page.screenshot({ path: shot('01-dar-cortesia'), fullPage: true });
  await page.getByRole('button', { name: 'Liberar cortesia' }).click();

  await expect(page.getByText(/Cortesia liberada para/)).toBeVisible();
  await page.getByLabel('Celular (opcional)').fill('(67) 99999-1234');
  const link = page.getByRole('link', { name: 'Abrir WhatsApp' });
  await expect(link).toHaveAttribute('href', /^https:\/\/wa\.me\/5567999991234\?text=/);
  const msg = await page.getByLabel('Mensagem').inputValue();
  expect(msg).toContain('• Cantina Exemplo (fictício): Segundo prato grátis');
  expect(msg).toContain('maria@exemplo.test');
  const done = page.locator('section.card', { has: page.getByText(/Cortesia liberada para/) });
  if (shot('02-enviar-whatsapp')) await done.screenshot({ path: shot('02-enviar-whatsapp') });

  // Lista de assinantes: a cortesia mostra os cupons e reabre o envio pelo WhatsApp.
  await page.getByPlaceholder('Buscar por e-mail').fill('maria@exemplo');
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page.getByText(/cortesia \(2 cupons · prazo próprio\)/)).toBeVisible();
  await page.getByRole('button', { name: 'WhatsApp' }).click();
  await expect(page.getByRole('link', { name: 'Abrir WhatsApp' }).first()).toBeVisible();
  const card = page.locator('article', { hasText: 'maria@exemplo.test' });
  if (shot('03-lista-assinantes')) await card.screenshot({ path: shot('03-lista-assinantes') });

  // Quem recebeu: vê só os dois cupons liberados e o aviso da cortesia.
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const maria = await ctx.newPage();
  await login(maria, 'maria@exemplo.test');
  await maria.getByLabel('Declaro que tenho 18 anos ou mais.').check();
  await maria.getByRole('checkbox', { name: /Li e aceito/ }).check();
  await maria.getByRole('button', { name: 'Continuar' }).click();
  await expect(maria.getByText(/Sua cortesia libera 2 cupons até/)).toBeVisible();
  await expect(maria.getByRole('button', { name: /Cantina Exemplo/ })).toBeVisible();
  await expect(maria.getByRole('button', { name: /Bar da Lagoa/ })).toBeVisible();
  await expect(maria.getByRole('button', { name: /Studio Bem-Estar/ })).toHaveCount(0);
  if (shot('04-cliente-cortesia')) await maria.screenshot({ path: shot('04-cliente-cortesia'), fullPage: true });
  await ctx.close();
}

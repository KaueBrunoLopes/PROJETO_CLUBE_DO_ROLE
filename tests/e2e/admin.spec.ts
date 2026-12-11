import { expect, test } from '@playwright/test';
import { login, totp } from './helpers';

test('admin passa pelo MFA, cria edição com datas locais e vê indicadores', async ({ page }) => {
  await login(page, 'admin@exemplo.test', '/#/admin');
  const secret = (await page.locator('p.code.small').innerText()).trim();
  await page.getByLabel('Código').fill(totp(secret));
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByRole('heading', { name: 'Indicadores' })).toBeVisible();
  await page.getByRole('tab', { name: 'Parceiros e ofertas' }).click();
  await expect(page.getByRole('heading', { name: 'Parceiros', exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Cidades e edições' }).click();
  await page.getByRole('button', { name: 'Nova edição' }).click();
  await page.getByLabel('Nome', { exact: true }).fill('Edição 2027');
  await page.getByLabel('Início das vendas').fill('2026-12-15');
  await page.getByLabel('Fim das vendas').fill('2027-11-30');
  await page.getByLabel('Válida a partir de').fill('2027-01-05');
  await page.getByLabel('Válida até').fill('2027-11-30');
  await page.getByLabel('Preço (R$)').fill('120,00');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByRole('cell', { name: /Edição 2027/ })).toBeVisible();
  await expect(page.getByRole('cell', { name: '05/01/2027 a 30/11/2027' })).toBeVisible();

  // Notificações e sugestões (DEC-044, 045, 047): parâmetros e aviso manual.
  await page.getByRole('link', { name: 'Notificações e sugestões' }).click();
  await expect(page.getByLabel('Selo "Nova" por quantos dias')).toHaveValue('15');
  await page.getByLabel('Selo "Nova" por quantos dias').fill('10');
  await page.getByRole('button', { name: 'Salvar parâmetros' }).click();
  await expect(page.getByText(/aparelhos? inscritos?/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enviar aviso' })).toBeDisabled();
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/06-admin-notificacoes.png`, fullPage: true });

  // Uso e limites (DEC-062): sem token da Cloudflare a tela explica o que falta e já mostra e-mails e tamanho do banco.
  await page.getByRole('link', { name: 'Uso e limites' }).click();
  await expect(page.getByRole('heading', { name: 'Uso e limites' })).toBeVisible();
  await expect(page.getByText('Métricas da Cloudflare ainda não ligadas.')).toBeVisible();
  await page.getByRole('button', { name: 'Atualizar agora' }).click();
  await expect(page.getByText('E-mails enviados hoje')).toBeVisible();
  await expect(page.getByText('Tamanho do banco')).toBeVisible();
  await page.getByLabel('Aviso de atenção a partir de (%)').fill('60');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.reload();
  await expect(page.getByLabel('Aviso de atenção a partir de (%)')).toHaveValue('60');
});

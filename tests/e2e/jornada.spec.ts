import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('visitante vê a vitrine sem regras completas e sem rolagem lateral', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Clube do Rolê/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Quero ser do Clube' })).toBeVisible();
  await expect(page.getByText('Segundo prato grátis')).toBeVisible();
  await expect(page.getByText('Não cumulativo')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('assinante gera cupom, atendente valida pelo código curto e o cupom não vale de novo', async ({ browser }) => {
  const ana = await (await browser.newContext()).newPage();
  await login(ana, 'ana@exemplo.test');
  await ana.getByLabel('Declaro que tenho 18 anos ou mais.').check();
  await ana.getByRole('checkbox', { name: /Li e aceito/ }).check();
  await ana.getByRole('button', { name: 'Continuar' }).click();
  await ana.getByRole('button', { name: /Cantina Exemplo/ }).click();
  await ana.getByRole('button', { name: 'Usar agora no balcão' }).click();
  // Jornada 2.3: confirma que está no local antes de gerar o código.
  const sheet = ana.getByRole('dialog');
  await expect(sheet.getByRole('button', { name: 'Estou aqui, gerar código' })).toBeFocused();
  let statusAttempts = 0;
  let releaseStatus!: () => void;
  const statusGate = new Promise<void>(resolve => { releaseStatus = resolve; });
  await ana.route('**/api/challenges/*', async route => {
    statusAttempts++;
    if (statusAttempts === 1) await route.fulfill({ status: 503, json: { error: 'INTERNAL' } });
    else { await statusGate; await route.continue(); }
  });
  let issueAttempts = 0;
  await ana.route('**/api/offers/*/challenge', async route => {
    issueAttempts++;
    if (issueAttempts === 1) await route.fulfill({ status: 503, json: { error: 'INTERNAL' } });
    else await route.continue();
  });
  await sheet.getByRole('button', { name: 'Estou aqui, gerar código' }).click();
  await expect(sheet.getByRole('alert')).toBeVisible();
  await sheet.getByRole('button', { name: 'Estou aqui, gerar código' }).click();
  await expect(ana.getByLabel('QR code do cupom')).toBeVisible();
  expect(issueAttempts).toBe(2);
  try {
    await expect(ana.getByText('Sem confirmação do servidor.', { exact: false })).toBeVisible();
    await expect(ana.getByLabel('Código do cupom')).toBeVisible();
  } finally { releaseStatus(); }
  await expect(ana.getByText('Sem confirmação do servidor.', { exact: false })).toHaveCount(0, { timeout: 12000 });
  const code = (await ana.getByLabel('Código do cupom').innerText()).replace(/\s/g, '');

  const op = await (await browser.newContext()).newPage();
  await login(op, 'atendente@exemplo.test', '/#/parceiro');
  await expect(op.getByRole('heading', { name: 'Validar cupom' })).toBeVisible();
  await op.locator('input.code-input').fill(code);
  await op.getByRole('button', { name: 'Conferir código' }).click();
  await expect(op.getByText('Cliente: Ana')).toBeVisible();
  await op.getByRole('button', { name: 'Confirmar uso' }).click();
  await expect(op.getByText('Resgate confirmado')).toBeVisible();

  await expect(ana.getByText('Cupom utilizado')).toBeVisible({ timeout: 10_000 });
  // Pesquisa rápida: um toque na nota já grava; marca e envio são opcionais.
  await ana.getByRole('radio', { name: 'Excelente' }).click();
  await ana.getByRole('button', { name: 'Atendimento' }).click();
  await ana.getByRole('button', { name: 'Enviar' }).click();
  await expect(ana.getByText(/Valeu! Sua opinião/)).toBeVisible();
  await ana.getByRole('button', { name: 'Concluir' }).click();
  await expect(ana.getByRole('button', { name: /Cantina Exemplo/ })).toBeDisabled();

  // Economia no lugar de Compras: o resgate já conta.
  await ana.getByRole('link', { name: 'Economia' }).click();
  await expect(ana.getByText('Você já economizou')).toBeVisible();
  await expect(ana.getByText('Primeiro rolê')).toBeVisible();

  // Mesmo código de novo: recusado.
  await op.getByRole('button', { name: 'Validar outro' }).click();
  await op.locator('input.code-input').fill(code);
  await op.getByRole('button', { name: 'Conferir código' }).click();
  await expect(op.getByRole('alert')).toContainText(/não encontrado|já foi utilizado/);
});

test('quem não pagou não vê cupons nem o painel do parceiro', async ({ page }) => {
  await login(page, 'curioso@exemplo.test');
  await page.getByLabel('Declaro que tenho 18 anos ou mais.').check();
  await page.getByRole('checkbox', { name: /Li e aceito/ }).check();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page.getByText('Sem acesso ativo')).toBeVisible();
  await page.goto('/#/parceiro');
  await expect(page.getByText('não está liberado como atendente')).toBeVisible();
});

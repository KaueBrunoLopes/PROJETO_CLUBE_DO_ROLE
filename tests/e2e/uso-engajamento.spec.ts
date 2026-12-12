import { expect, test } from '@playwright/test';
import { login } from './helpers';

const SHOTS = process.env.SHOTS_DIR;

test('assinante: Novidades, Vale hoje, favoritos e Sugira um lugar (DEC-043, 044, 046, 047)', async ({ page }) => {
  // Celular novo: permissão de notificação ainda não perguntada. O Chromium "headless shell" do CI
  // responde sempre 'denied' (e aí o convite some, como deve), então simulamos o estado inicial real.
  await page.addInitScript(() => Object.defineProperty(Notification, 'permission', { get: () => 'default' }));
  await login(page, 'ana@exemplo.test');
  // Primeiro acesso da Ana nesta base: aceita os termos (outras specs podem já ter aceitado).
  const termos = page.getByRole('button', { name: 'Continuar' });
  await expect(page.getByRole('heading', { name: /Antes de começar|Bora pro rolê/ })).toBeVisible();
  if (await termos.isVisible()) {
    await page.getByLabel('Declaro que tenho 18 anos ou mais.').check();
    await page.getByLabel(/Li e aceito os/).check();
    await termos.click();
  }
  await expect(page.getByRole('region', { name: 'Primeiro rolê' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Adicionar à tela inicial' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Dispensar guia' }).click();
  // Convite ao entrar: primeiro adicionar à tela inicial; dispensado, vem o das notificações; não volta depois.
  const instalar = page.getByRole('region', { name: 'Adicionar à tela inicial' });
  await expect(instalar).toContainText('Coloque o clube na tela inicial');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/00-convite-tela-inicial.png` });
  await instalar.getByRole('button', { name: /Entendi|Agora não/ }).click();
  await expect(instalar).toHaveCount(0);
  const notif = page.getByRole('region', { name: 'Notificações' });
  await expect(notif).toContainText('Fique sabendo das novidades');
  await notif.getByRole('button', { name: 'Agora não' }).click();
  await expect(notif).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: /Bora pro rolê/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Adicionar à tela inicial' })).toHaveCount(0);
  // Selo "Nova": a oferta publicada há 1 hora (seed) aparece em Novidades.
  await expect(page.getByRole('heading', { name: 'Novidades' })).toBeVisible();
  await expect(page.locator('.cr-ocard', { hasText: 'Studio Bem-Estar' }).locator('.cr-nova')).toHaveText('Nova');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/01-inicio-novidades.png`, fullPage: true });

  // "Vale hoje": as ofertas do seed valem todos os dias.
  await page.getByRole('button', { name: 'Vale hoje' }).click();
  await expect(page.getByRole('heading', { name: 'Valem hoje' })).toBeVisible();
  // Só os que ainda têm uso (outra spec pode ter usado o da Cantina).
  await expect(page.locator('.cr-orow', { hasText: 'Bar da Lagoa' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Vale hoje' }).click();

  // Favoritar no detalhe da oferta; o filtro "Favoritos" aparece e mostra só ela.
  await expect(page.getByRole('button', { name: 'Favoritos' })).toHaveCount(0);
  await page.locator('.cr-ocard, .cr-orow', { hasText: 'Bar da Lagoa' }).first().click();
  const heart = page.getByRole('button', { name: /Favoritar Bar da Lagoa/ });
  await heart.click();
  await expect(page.getByRole('button', { name: /Tirar Bar da Lagoa.* dos favoritos/ })).toHaveAttribute('aria-pressed', 'true');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/02-oferta-favorita.png` });
  await page.getByRole('button', { name: 'Voltar' }).click();
  await page.getByRole('button', { name: 'Favoritos' }).click();
  await expect(page.getByRole('heading', { name: 'Seus favoritos' })).toBeVisible();
  await expect(page.locator('.cr-orow')).toHaveCount(1);
  await expect(page.locator('.cr-orow').first()).toContainText('Bar da Lagoa');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/03-filtro-favoritos.png` });
  // Continua favorito depois de recarregar (fica na conta, não no aparelho).
  await page.reload();
  await expect(page.getByRole('button', { name: 'Favoritos' })).toBeVisible();

  // Sugira um lugar.
  await page.getByRole('button', { name: 'Sugerir um lugar' }).click();
  await page.getByLabel('Nome do lugar').fill('Pastelaria da Praça');
  await page.getByLabel('Por que ele? (opcional)').fill('Melhor pastel da cidade');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/04-sugerir-lugar.png` });
  await page.getByRole('button', { name: 'Enviar sugestão' }).click();
  await expect(page.getByRole('heading', { name: 'Valeu pela dica!' })).toBeVisible();
  await page.getByRole('button', { name: 'Fechar' }).click();

  // Conta: linha de notificações (o envio real depende do serviço de push do navegador, testado na unidade).
  await page.evaluate(() => { location.hash = '#/conta/perfil'; });
  await expect(page.getByText('Notificações', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sugerir um lugar para o clube' })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/05-conta-notificacoes.png`, fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

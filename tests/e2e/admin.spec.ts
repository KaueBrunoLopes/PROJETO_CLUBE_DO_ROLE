import { expect, test } from '@playwright/test';
import { login, totp } from './helpers';
import { cortesiasNoPainel } from './cortesias';
import { roteirosEconomia } from './roteiros-passos';

test('admin passa pelo MFA, cria edição com datas locais e vê indicadores', async ({ page, browser }) => {
  await login(page, 'admin@exemplo.test', '/#/admin');
  const secret = (await page.locator('p.code.small').innerText()).trim();
  await page.getByLabel('Código').fill(totp(secret));
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByRole('heading', { name: 'Indicadores' })).toBeVisible();
  const menu = page.getByRole('navigation', { name: 'Seções do painel' });
  await expect(menu.getByRole('link')).toHaveCount(19);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(menu.getByRole('link')).toHaveCount(0);
  await menu.getByRole('button', { name: /Menu/ }).click();
  await expect(menu.getByRole('link')).toHaveCount(19);
  await page.setViewportSize({ width: 1280, height: 900 });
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

  // Filtro global por cidade e campanha: vale em todas as telas e continua ao recarregar.
  await page.getByRole('link', { name: 'Cidades e edições' }).click();
  const bar = page.getByRole('group', { name: 'Filtro do painel por cidade e campanha' });
  await expect(bar).toBeVisible();
  // Segunda cidade, ainda sem parceiros.
  await page.getByRole('button', { name: 'Nova cidade' }).click();
  await page.getByLabel('Nome', { exact: true }).fill('Campo Grande');
  await page.getByLabel('Endereço na URL').fill('campo-grande');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByRole('cell', { name: 'Campo Grande-MS' })).toBeVisible();

  await page.getByRole('link', { name: 'Parceiros e ofertas' }).click();
  await expect(page.getByText('3 parceiros')).toBeVisible();
  await bar.getByLabel('Cidade').selectOption({ label: 'Três Lagoas-MS' });
  await expect(page.getByText('3 parceiros · 3 ofertas publicadas em Três Lagoas')).toBeVisible();
  await bar.getByLabel('Campanha').selectOption({ label: 'Edição Demo' });
  await expect(bar).toContainText('Mostrando só Três Lagoas · Edição Demo');
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/01-parceiros-tres-lagoas.png`, fullPage: true });

  await bar.getByLabel('Cidade').selectOption({ label: 'Campo Grande-MS' });
  await expect(bar.getByLabel('Campanha')).toHaveValue('');
  await expect(page.getByText('0 parceiros · 0 ofertas publicadas em Campo Grande')).toBeVisible();
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/02-parceiros-campo-grande.png`, fullPage: true });

  // Volta para Três Lagoas + campanha e confere que o filtro segue nas outras telas e após recarregar.
  await bar.getByLabel('Cidade').selectOption({ label: 'Três Lagoas-MS' });
  await bar.getByLabel('Campanha').selectOption({ label: 'Edição Demo' });
  await page.getByRole('link', { name: 'Assinantes' }).click();
  await expect(page.getByText('ana@exemplo.test')).toBeVisible();
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/03-assinantes-campanha.png`, fullPage: true });
  await page.reload();
  await expect(page.getByRole('group', { name: 'Filtro do painel por cidade e campanha' }).getByLabel('Campanha')).toHaveValue('edi_demo');
  await page.getByRole('link', { name: 'Indicadores' }).click();
  await expect(page.getByRole('heading', { name: 'Indicadores' })).toBeVisible();
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/04-indicadores-campanha.png`, fullPage: true });
  await page.getByRole('link', { name: 'Compras' }).click();
  await expect(page.getByRole('columnheader', { name: 'Campanha' })).toBeVisible();
  await page.getByRole('link', { name: 'Importar planilha' }).click();
  await expect(page.getByText('Esta tela vale para todas as cidades')).toBeVisible();
  await page.getByRole('button', { name: 'Limpar filtro' }).click();
  await expect(bar.getByLabel('Cidade')).toHaveValue('');

  // Cortesias com cupons escolhidos, prazo e WhatsApp (DEC-065).
  await cortesiasNoPainel(page, browser);

  // Roteiros de economia (DEC-068).
  await roteirosEconomia(page, browser);
});

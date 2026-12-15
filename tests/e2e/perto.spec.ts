import { expect, test } from '@playwright/test';
import { login } from './helpers';

// Perto da unidade "Lagoa Maior" (pontos fictícios do seed-local).
const NA_LAGOA = { latitude: -20.7936, longitude: -51.7118 };

test('visitante: Perto de mim ordena por distância e filtra por raio', async ({ browser }) => {
  const ctx = await browser.newContext({ geolocation: NA_LAGOA, permissions: ['geolocation'] });
  const page = await ctx.newPage();
  await page.goto('/');
  // Vitrine da venda no layout de ticket: um item por benefício.
  const rows = page.getByRole('list', { name: 'Benefícios dos parceiros' }).getByRole('listitem');
  await expect(rows.first()).toContainText('Cantina Exemplo');
  await page.getByRole('button', { name: 'Perto de mim' }).click();
  await expect(page.getByText('Sua localização fica só neste aparelho.')).toBeVisible();
  await expect(rows.first()).toContainText('Bar da Lagoa');
  await expect(rows.first()).toContainText(/a \d+ m/);
  await expect(rows.nth(1)).toContainText(/Cantina Exemplo.*|a 1,\d km/);
  await expect(rows.last()).toContainText('Studio Bem-Estar'); // sem ponto: vai para o fim
  await page.getByRole('button', { name: 'Até 2 km' }).click();
  await expect(rows).toHaveCount(2);
  await page.getByRole('button', { name: 'Ver mapa' }).click();
  await expect(page.getByRole('region', { name: 'Mapa dos parceiros' })).toBeVisible();
  await expect(page.locator('.cr-mapa-pin')).toHaveCount(2);
  await expect(page.locator('.cr-mapa-eu')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await ctx.close();
});

test('sem permissão de localização, o filtro por bairro resolve', async ({ browser }) => {
  const ctx = await browser.newContext({ permissions: [] });
  const page = await ctx.newPage();
  await page.goto('/');
  await page.getByRole('button', { name: 'Perto de mim' }).click();
  await expect(page.getByText(/Localização não liberada|Não deu para achar/)).toBeVisible();
  await page.getByLabel('Filtrar por bairro').selectOption('Jardim');
  const rows = page.getByRole('list', { name: 'Benefícios dos parceiros' }).getByRole('listitem');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Studio Bem-Estar');
  await ctx.close();
});

test('assinante: distância na lista e Como chegar na oferta', async ({ browser }) => {
  const ctx = await browser.newContext({ geolocation: NA_LAGOA, permissions: ['geolocation'] });
  const page = await ctx.newPage();
  await login(page, 'ana@exemplo.test');
  const terms = page.getByLabel('Declaro que tenho 18 anos ou mais.');
  if (await terms.isVisible().catch(() => false)) {
    await terms.check();
    await page.getByRole('checkbox', { name: /Li e aceito/ }).check();
    await page.getByRole('button', { name: 'Continuar' }).click();
  }
  await page.getByRole('button', { name: 'Perto de mim' }).click();
  await expect(page.getByRole('heading', { name: 'Mais perto de você' })).toBeVisible();
  await expect(page.locator('.cr-orow').first()).toContainText('Bar da Lagoa');
  const search = page.getByRole('searchbox', { name: 'Buscar parceiro ou benefício' });
  await search.focus();
  expect(await search.evaluate(el => getComputedStyle(el).outlineStyle)).toBe('none');
  expect(await page.locator('.cr-search').evaluate(el => getComputedStyle(el).outlineStyle)).toBe('solid');
  await search.blur();
  await page.locator('.cr-orow').first().scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await page.locator('.cr-orow').first().click();
  await expect(page.getByRole('heading', { name: 'Bar da Lagoa' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.getByRole('button', { name: 'Voltar' })).toBeInViewport();
  const go = page.getByRole('link', { name: 'Como chegar' }).first();
  await expect(go).toHaveAttribute('href', /destination=-20\.7935%2C-51\.712/);
  await expect(page.getByRole('link', { name: 'Waze' }).first()).toHaveAttribute('href', /waze\.com\/ul\?ll=-20\.7935%2C-51\.712/);
  await page.getByRole('button', { name: 'Voltar' }).click();
  const nav = page.getByRole('navigation', { name: 'Navegação' });
  await expect(nav).toBeVisible();
  expect(await nav.evaluate(el => getComputedStyle(el).position)).toBe('fixed');
  await expect(page.getByRole('button', { name: 'Perto de mim' })).toHaveAttribute('aria-pressed', 'true');
  await search.fill('LÁGOA');
  await expect(page.locator('.cr-orow')).toHaveCount(1);
  await page.locator('.cr-orow').first().click();
  await page.getByRole('button', { name: 'Voltar' }).click();
  await expect(search).toHaveValue('LÁGOA');
  await expect(page.locator('.cr-orow')).toHaveCount(1);
  await page.getByRole('button', { name: 'Limpar filtros' }).click();
  await expect(search).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Perto de mim' })).toHaveAttribute('aria-pressed', 'false');
  // O retorno à tela mantém o catálogo já obtido, mesmo com a nova consulta suspensa.
  await expect(page.locator('.cr-orow').first()).toBeVisible();
  await nav.getByRole('link', { name: 'Economia' }).click();
  await expect(page.getByRole('heading', { name: 'Minha economia' })).toBeVisible();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let started = 0;
  await page.route('**/api/offers?*', async route => {
    started++;
    await gate;
    await route.fulfill({ status: 403, json: { error: 'NO_ACTIVE_ACCESS' } });
  });
  try {
    await nav.getByRole('link', { name: 'Início' }).click();
    await expect.poll(() => started).toBeGreaterThan(0);
    await expect(page.locator('.cr-orow').first()).toBeVisible();
    await expect(page.locator('.cdr-loading-mark')).toHaveCount(0);
    release();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.locator('.cr-orow')).toHaveCount(0);
  } finally { release(); }
  await ctx.close();
});

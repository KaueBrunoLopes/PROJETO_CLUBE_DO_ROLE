import { expect, test } from '@playwright/test';

test('desktop: venda e login sem overflow; carregamento visual centralizado', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // O teste administrativo cria uma segunda cidade sem campanha. Isolar a
  // cidade da fixture neste teste de layout, sem mudar a regra comercial da venda.
  await page.route('**/api/public/landing', async route => {
    const data = await (await page.request.get('/api/public/cities')).json() as { cities: Array<{ slug: string }> };
    const city = data.cities.find(c => c.slug === 'tres-lagoas');
    const catalog = await (await page.request.get('/api/public/catalog?city=tres-lagoas')).json();
    await route.fulfill({ json: { city, catalog } });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Seu rolê com desconto/ })).toBeVisible();
  await expect(page.locator('.cr-price')).toBeVisible();
  // O shell não recebe transform/translate, nem durante uma entrada.
  expect(await page.locator('.venda').evaluate(el => getComputedStyle(el).transform)).toBe('none');
  const portrait = page.getByRole('img', { name: 'Apresentador do Clube do Rolê' });
  await expect(portrait).toBeVisible();
  await expect.poll(() => portrait.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(720);
  const imageBox = await portrait.boundingBox();
  const titleBox = await page.locator('.vd-titulo').boundingBox();
  expect(imageBox!.x).toBeGreaterThanOrEqual(titleBox!.x + titleBox!.width - 1);
  expect(imageBox!.x + imageBox!.width).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
  const priceBox = await page.locator('.cr-price').boundingBox();
  expect(priceBox!.y).toBeGreaterThanOrEqual(imageBox!.y + imageBox!.height);
  expect(await page.locator('.venda').evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThan(900);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // Segurar a consulta de sessão em uma navegação nova: o status fica centralizado e o texto não é visível.
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/me', async route => { await gate; await route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"UNAUTHENTICATED"}' }); });
  try {
    await page.goto('/#/conta');
    await page.reload({ waitUntil: 'domcontentloaded' });
    const loader = page.locator('.cdr-loading-mark').first();
    await expect(loader).toBeVisible();
    const rect = await loader.boundingBox();
    expect(Math.abs(rect!.x + rect!.width / 2 - 720)).toBeLessThan(12);
    expect(Math.abs(rect!.y + rect!.height / 2 - 450)).toBeLessThan(12);
    expect(await page.locator('.cdr-loading .sr-only').first().evaluate(el => el.getBoundingClientRect().width)).toBeLessThanOrEqual(1);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await loader.evaluate(el => getComputedStyle(el, '::before').animationName)).toBe('none');
    release();
    await expect(page.getByLabel('Seu e-mail')).toBeVisible();
    expect(await page.locator('.cr-head').evaluate(el => el.getAnimations().length)).toBe(0);
    expect(await page.locator('.cr-scroll').evaluate(el => el.getAnimations().length)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally { release(); }
});

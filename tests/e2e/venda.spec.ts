import { expect, test } from '@playwright/test';

// Página de vendas (DEC-049..053): dados fictícios do seed local.
test('venda: prova ao vivo, parcelas, sem bloco de retorno por uso, economia estimada, motivos, presente e barra fixa', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('3 parceiros · 3 benefícios').first()).toBeVisible();
  const portrait = page.getByRole('img', { name: 'Apresentador do Clube do Rolê' });
  await expect(portrait).toBeVisible();
  await expect.poll(() => portrait.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(720);
  const imageBox = await portrait.boundingBox();
  const titleBox = await page.locator('.vd-titulo').boundingBox();
  expect(imageBox!.x).toBeGreaterThanOrEqual(titleBox!.x + titleBox!.width - 1);
  expect(imageBox!.x + imageBox!.width).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
  // Card de preço: parcelas e frase do painel, sem promessa de retorno por número de usos.
  await expect(page.getByText(/ou 3x de R\$\s33,00/).first()).toBeVisible();
  await expect(page.getByText('(menos que um café por mês)')).toBeVisible();
  await expect(page.locator('.cr-price')).toContainText('Compra única, sem renovação automática.');
  await expect(page.getByRole('button', { name: 'Conheça os parceiros e benefícios' })).toBeVisible();
  await expect(page.locator('.vd-payback')).toHaveCount(0);
  await expect(page.getByText(/Se paga em \d+ usos?/i)).toHaveCount(0);
  // DEC-058: faixa de destaques com os parceiros marcados no painel (leitor de tela ouve cada um uma vez).
  await expect(page.getByRole('list', { name: 'Parceiros em destaque' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Parceiros em destaque' }).getByRole('img', { name: 'Bar da Lagoa (fictício)' })).toHaveCount(1);
  // 65 + 30×2 + 30 = R$ 155,00 de economia média cadastrada no seed.
  await expect(page.getByText(/R\$\s155,00/)).toBeVisible();
  await expect(page.locator('.cr-price')).not.toContainText('O valor real depende');
  await expect(page.locator('.cr-price .vd-economia')).toContainText('de economia usando todos os benefícios');
  await expect(page.locator('.cr-price .vd-economia')).not.toContainText('*');
  const economiaFaq = page.getByText('Como é calculada a economia estimada?', { exact: true });
  await economiaFaq.click();
  await expect(page.getByText(/O valor real depende do que você consumir/)).toBeVisible();
  await economiaFaq.click();
  await expect(page.getByRole('heading', { name: 'Por que assinar' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Dê o rolê de presente' })).toBeVisible();
  // Vitrine no mesmo ticket do app: um ticket por benefício.
  await expect(page.getByRole('list', { name: 'Benefícios dos parceiros' }).getByRole('listitem')).toHaveCount(3);
  // Até 5 tickets aparecem direto; com 3, não há "Ver todos".
  await expect(page.getByRole('button', { name: /Ver todos/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Instagram de Cantina Exemplo (fictício)' })).toHaveAttribute('href', 'https://www.instagram.com/cantinaexemplo/');
  // A abertura da FAQ acima desloca a página. Volta explicitamente ao preço
  // antes de conferir a regra de visibilidade da barra fixa.
  await page.locator('.cr-price').scrollIntoViewIfNeeded();
  await expect(page.locator('.cr-price')).toBeInViewport();
  await expect(page.getByRole('region', { name: 'Comprar acesso' })).toHaveCount(0);
  await page.getByRole('heading', { name: 'Dúvidas frequentes' }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('region', { name: 'Comprar acesso' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Mandar para um amigo|Copiar link/ }).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('venda: metatags de compartilhamento e homologação fora do Google', async ({ request }) => {
  const html = await (await request.get('/')).text();
  expect(html).toContain('property="og:image"');
  expect(html).toContain('Clube do Rolê Três Lagoas');
  expect(html).toContain('noindex');
  expect(await (await request.get('/robots.txt')).text()).toContain('Disallow: /');
  expect((await request.get('/og/clube-do-role.png')).ok()).toBe(true);
});

test('venda: rodapé com parceria, termos, privacidade, pagamento e Tooru; formulário de parceiro', async ({ page }) => {
  await page.goto('/');
  const rod = page.getByRole('contentinfo', { name: 'Rodapé' });
  await rod.scrollIntoViewIfNeeded();
  await expect(rod.getByRole('link', { name: 'Termos de uso' })).toHaveAttribute('href', '#/termos');
  await expect(rod.getByRole('link', { name: 'Política de privacidade' })).toHaveAttribute('href', '#/privacidade');
  // Prazo de arrependimento não fica explícito na venda: só nos termos, com link no rodapé.
  await expect(page.getByText(/7 dias/)).toHaveCount(0);
  await expect(rod.getByRole('link', { name: 'Cancelamento e reembolso' })).toHaveAttribute('href', '#/cancelamento');
  await expect(rod.getByRole('list', { name: 'Formas de pagamento' })).toContainText('Pix');
  await expect(rod).toContainText('Uma solução');
  await expect(rod).toContainText('TOORU');
  await rod.getByRole('link', { name: 'Quero ser parceiro' }).click();
  await expect(page.getByRole('heading', { name: /Quero ser parceiro/ })).toBeVisible();
  await page.getByLabel('Nome do estabelecimento').fill('Bar E2E (fictício)');
  await page.getByLabel('Seu nome').fill('Fulana');
  await page.getByLabel('WhatsApp com DDD').fill('(67) 99999-0000');
  const enviar = page.getByRole('button', { name: 'Enviar contato' });
  await expect(enviar).toBeDisabled();
  await page.getByRole('checkbox').check();
  await enviar.click();
  await expect(page.getByRole('status')).toContainText('Recebemos seu contato');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto('/#/privacidade');
  await expect(page.getByRole('heading', { name: 'Política de Privacidade' })).toBeInViewport();
  await page.goto('/#/cancelamento');
  await expect(page.getByRole('heading', { name: 'Cancelamento e reembolso' })).toBeInViewport();
  await expect(page.getByText(/até 7 dias da compra/)).toBeVisible();
});

// Venda pública não precisa esperar a sessão, nem baixar o código de áreas internas.
test('venda: renderiza catálogo e preço com sessão pendente; movimento reduzido', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let finish!: () => void;
  const gate = new Promise<void>(resolve => { finish = resolve; });
  const scripts: string[] = [];
  page.on('request', req => { if (req.resourceType() === 'script') scripts.push(req.url()); });
  await page.route('**/api/me', async route => {
    await gate;
    await route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"UNAUTHENTICATED"}' });
  });
  try {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('3 parceiros · 3 benefícios').first()).toBeVisible();
    await expect(page.getByText(/ou 3x de R\$\s33,00/).first()).toBeVisible();
    expect(scripts.some(url => /\/(Conta|Comprar|Login|Admin|Parceiro|mapa)-[^/]+\.js/.test(url))).toBe(false);
    expect(await page.locator('.cr-greet').evaluate(el => getComputedStyle(el).animationName)).toBe('none');
    await page.goto('/#/conta');
    await expect(page.getByRole('status').filter({ hasText: 'Carregando' })).toBeVisible();
    finish();
    await expect(page.getByRole('button', { name: 'Receber código' })).toBeVisible();
  } finally { finish(); }
});

test('URL: limpa rastreadores na entrada e nas rotas, preservando parâmetros funcionais', async ({ page }) => {
  await page.goto('/?utm_source=chatgpt.com&utm_campaign=teste&fbclid=abc');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: /Seu rolê com desconto/ })).toBeVisible();
  await page.goto('/?utm_source=chatgpt.com&code=exemplo%2B123&state=a%20b#/privacidade?utm_medium=social&next=%2Fconta');
  await expect(page).toHaveURL(/\?code=exemplo%2B123&state=a%20b#\/privacidade\?next=%2Fconta$/);
  await expect(page.getByRole('heading', { name: 'Política de Privacidade' })).toBeVisible();
  await page.evaluate(() => { location.hash = '/termos?utm_source=chatgpt.com&gclid=abc'; });
  await expect(page).toHaveURL(/\?code=exemplo%2B123&state=a%20b#\/termos$/);
});

test('venda mobile: retrato inteiro com base e centro alinhados ao sol', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const portrait = page.getByRole('img', { name: 'Apresentador do Clube do Rolê' });
  const sun = page.locator('.vd-portrait-sun');
  await expect(portrait).toBeVisible();
  await expect.poll(() => portrait.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(720);
  await expect(page.getByText('3 parceiros · 3 benefícios').first()).toBeVisible();
  for (const width of [320, 360, 393, 480]) {
    await page.setViewportSize({ width, height: 850 });
    await expect(sun).toBeVisible();
    const p = (await portrait.boundingBox())!;
    const s = (await sun.boundingBox())!;
    const title = (await page.locator('.vd-titulo').boundingBox())!;
    expect(Math.abs(p.y + p.height - s.y - s.height)).toBeLessThan(2);
    expect(Math.abs(p.x + p.width / 2 - s.x - s.width / 2)).toBeLessThan(2);
    expect(Math.abs(p.width / p.height - 0.75)).toBeLessThan(0.02);
    expect(p.x).toBeGreaterThanOrEqual(title.x + title.width - 1);
    expect(p.x + p.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('venda: loading central até catálogo e retrato estarem prontos, sem renderização parcial', async ({ page }) => {
  let releaseCatalog!: () => void;
  let releasePortrait!: () => void;
  const catalogGate = new Promise<void>(resolve => { releaseCatalog = resolve; });
  const portraitGate = new Promise<void>(resolve => { releasePortrait = resolve; });
  await page.route('**/api/public/catalog?*', async route => { await catalogGate; await route.continue(); });
  await page.route('**/marca/apresentador-clube.webp', async route => { await portraitGate; await route.continue(); });
  const loader = page.getByRole('status').filter({ hasText: 'Carregando página de vendas' });
  try {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(loader).toBeVisible();
    const mark = await page.locator('.cdr-loading-mark').boundingBox();
    const viewport = page.viewportSize()!;
    expect(Math.abs(mark!.x + mark!.width / 2 - viewport.width / 2)).toBeLessThan(12);
    expect(Math.abs(mark!.y + mark!.height / 2 - viewport.height / 2)).toBeLessThan(12);
    await expect(page.locator('.vd-titulo')).not.toBeVisible();
    await expect(page.locator('.cr-price')).not.toBeVisible();
    releaseCatalog();
    await expect(page.locator('.vd-preparing .cr-price')).toHaveCount(1);
    await expect(loader).toBeVisible();
    await expect(page.locator('.vd-titulo')).not.toBeVisible();
    releasePortrait();
    await expect(loader).toHaveCount(0, { timeout: 10000 });
    await expect(page.getByRole('heading', { name: /Seu rolê com desconto/ })).toBeVisible();
    await expect(page.locator('.cr-price')).toBeVisible();
    await expect(page.getByText('3 parceiros · 3 benefícios').first()).toBeVisible();
    await expect.poll(() => page.locator('.vd-hero-portrait img').evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(720);
  } finally { releaseCatalog(); releasePortrait(); }
});

test('venda: falha no catálogo oferece retry sem mostrar preço incompleto', async ({ page }) => {
  let fail = true;
  await page.route('**/api/public/catalog?*', async route => {
    if (fail) await route.fulfill({ status: 503, json: { error: 'INTERNAL' } });
    else await route.continue();
  });
  await page.goto('/');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.locator('.cr-price')).not.toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Tentar de novo' }).click();
  await expect(page.locator('.cr-price')).toBeVisible({ timeout: 10000 });
  await expect(page.getByText('3 parceiros · 3 benefícios').first()).toBeVisible();
});

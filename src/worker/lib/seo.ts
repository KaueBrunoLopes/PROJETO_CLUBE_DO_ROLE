import type { Env } from './env';
import { now } from './util';

/**
 * Prévia de compartilhamento e Google para a página de vendas (DEC-049 item 7).
 * O app usa rotas com #, então só "/" precisa das metatags. Tudo vem do painel (cidade, edição, preço):
 * nada fixo no código. Fora de produção a página fica marcada para NÃO entrar no Google.
 */
export type SeoData = { city: string | null; uf: string | null; priceCents: number | null; onSale: boolean; instagram: string | null };

export async function loadSeo(env: Env): Promise<SeoData> {
  const t = now();
  const [c, ig] = await Promise.all([
    env.DB.prepare(
    `SELECT c.name,c.uf,e.price_cents,e.sale_starts_at,e.sale_ends_at,e.valid_until FROM cities c
     LEFT JOIN editions e ON e.city_id=c.id AND e.status='PUBLISHED' AND e.valid_until>?
     WHERE c.active=1 ORDER BY c.name,e.valid_from LIMIT 1`).bind(t)
    .first<{ name: string; uf: string; price_cents: number | null; sale_starts_at: number | null; sale_ends_at: number | null; valid_until: number | null }>(),
    env.DB.prepare("SELECT value FROM settings WHERE key='club_instagram'").first<{ value: string }>(),
  ]);
  return {
    city: c?.name ?? null, uf: c?.uf ?? null, priceCents: c?.price_cents ?? null,
    onSale: !!c && c.sale_starts_at !== null && c.sale_starts_at <= t && t < c.sale_ends_at! && t < c.valid_until!,
    instagram: ig?.value ? ig.value.replace(/^@/, '') : null,
  };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function seoTitle(d: SeoData): string {
  return d.city ? `Clube do Rolê ${d.city}: descontos em bares, restaurantes e lazer` : 'Clube do Rolê: descontos em bares, restaurantes e lazer';
}
export function seoDescription(d: SeoData): string {
  return `Assine o Clube do Rolê${d.city ? ` ${d.city}` : ''} e aproveite benefícios como 2 por 1 e descontos nos parceiros da cidade, direto do celular. Pix ou cartão.`;
}

/** Injeta título, descrição, Open Graph, Twitter, canônica, robots e dados estruturados no index.html. */
export function injectSeo(html: string, d: SeoData, origin: string, production: boolean): string {
  const title = seoTitle(d), desc = seoDescription(d), url = `${origin}/`, img = `${origin}/og/clube-do-role.png`;
  const ld: Record<string, unknown> = {
    '@context': 'https://schema.org', '@type': 'Organization', name: 'Clube do Rolê', url, logo: `${origin}/marca/clube-do-role-512.png`,
    ...(d.instagram ? { sameAs: [`https://www.instagram.com/${d.instagram}/`] } : {}),
    ...(d.city ? { areaServed: { '@type': 'City', name: d.city, ...(d.uf ? { containedInPlace: { '@type': 'State', name: d.uf } } : {}) } } : {}),
    ...(d.priceCents !== null ? { makesOffer: { '@type': 'Offer', name: `Acesso ao Clube do Rolê${d.city ? ` ${d.city}` : ''}`, price: (d.priceCents / 100).toFixed(2), priceCurrency: 'BRL', availability: d.onSale ? 'https://schema.org/InStock' : 'https://schema.org/PreOrder', url } } : {}),
  };
  const tags = [
    `<link rel="canonical" href="${esc(url)}" />`,
    `<meta name="robots" content="${production ? 'index,follow' : 'noindex,nofollow'}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:locale" content="pt_BR" />`,
    `<meta property="og:site_name" content="Clube do Rolê" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(desc)}" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    `<meta property="og:image" content="${esc(img)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="Clube do Rolê: seu rolê com desconto" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(title)}" />`,
    `<meta name="twitter:description" content="${esc(desc)}" />`,
    `<meta name="twitter:image" content="${esc(img)}" />`,
    `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`,
  ].join('\n  ');
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
    .replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${esc(desc)}" />`)
    .replace('</head>', `  ${tags}\n</head>`);
}

export function robotsTxt(origin: string, production: boolean): string {
  return production
    ? `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`
    : 'User-agent: *\nDisallow: /\n';
}

export function sitemapXml(origin: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${esc(origin)}/</loc><changefreq>weekly</changefreq></url></urlset>\n`;
}

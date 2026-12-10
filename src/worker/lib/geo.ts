// Resolução de coordenadas das unidades, sempre disparada pelo admin (nunca pelo cliente).
import { isGoogleMapsHost, isShortMapsLink, parseCoordinates, type LatLng } from '../../shared/geo';
import { rateLimit } from './ratelimit';

/** Segue um link curto do Google Maps (até 3 redirecionamentos, só hosts do Google) e extrai o ponto. */
export async function resolveMapsLink(url: string, fetcher: typeof fetch = fetch): Promise<LatLng | null> {
  const direct = parseCoordinates(url);
  if (direct || !isShortMapsLink(url)) return direct;
  let current = url.trim();
  for (let i = 0; i < 3; i++) {
    const res = await fetcher(current, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ClubeDoRole/1.0)' } });
    const loc = res.headers.get('location');
    if (!loc) return null;
    const next = new URL(loc, current);
    if (next.protocol !== 'https:' || !isGoogleMapsHost(next.hostname)) return null;
    // Página de consentimento traz o destino em ?continue=
    const target = next.hostname === 'consent.google.com' ? next.searchParams.get('continue') ?? '' : next.toString();
    const found = parseCoordinates(target);
    if (found) return found;
    current = next.toString();
  }
  return null;
}

/**
 * Sugestão pelo endereço via Nominatim (OpenStreetMap). Política de uso: no máximo 1 pedido por segundo
 * para a aplicação inteira, User-Agent identificando o app, atribuição e cache. Só o admin dispara,
 * uma unidade por vez; o resultado é gravado (cache) como SUGESTAO até ser conferido.
 * Envia somente o endereço do estabelecimento (dado público), nunca dado de cliente.
 */
export async function suggestFromAddress(db: D1Database, q: { address: string; district?: string | null; city: string; uf: string }, fetcher: typeof fetch = fetch): Promise<LatLng | null> {
  await rateLimit(db, 'geo:nominatim', 1, 1100);
  const params = new URLSearchParams({
    street: q.address, city: q.city, state: q.uf, country: 'Brasil', countrycodes: 'br', format: 'jsonv2', limit: '1', 'accept-language': 'pt-BR',
  });
  const res = await fetcher(`https://nominatim.openstreetmap.org/search?${params}`, { headers: { 'User-Agent': 'ClubeDoRole/1.0 (painel administrativo)' } });
  if (!res.ok) return null;
  const rows = (await res.json()) as Array<{ lat: string; lon: string }>;
  const first = rows[0];
  if (!first) return null;
  const p = { lat: Number(first.lat), lng: Number(first.lon) };
  return Number.isFinite(p.lat) && Number.isFinite(p.lng) ? p : null;
}

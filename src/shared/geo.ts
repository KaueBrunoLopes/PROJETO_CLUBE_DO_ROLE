// Geolocalização das unidades e proximidade (DEC-035..039).
// A posição do cliente é usada só no aparelho (DEC-037): estas funções rodam no navegador
// e nunca recebem nem enviam a localização da pessoa ao servidor.

export type LatLng = { lat: number; lng: number };

const EARTH_RADIUS_KM = 6371.0088;
const rad = (d: number) => (d * Math.PI) / 180;

type MaybePoint = { lat?: number | null; lng?: number | null } | null | undefined;
export function isValidLatLng(p: MaybePoint): p is LatLng {
  return !!p && typeof p.lat === 'number' && typeof p.lng === 'number' && Number.isFinite(p.lat) && Number.isFinite(p.lng)
    && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 && !(p.lat === 0 && p.lng === 0);
}

/** Distância em linha reta (Haversine), em km. */
export function distanceKm(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "350 m", "1,2 km", "12 km". */
export function formatDistance(km: number): string {
  if (km < 1) return `${Math.max(10, Math.round((km * 1000) / 10) * 10)} m`;
  if (km < 10) return `${km.toFixed(1).replace('.', ',')} km`;
  return `${Math.round(km)} km`;
}

/**
 * Ordena itens pela unidade mais próxima. Itens sem coordenada vão para o fim, na ordem original
 * (DEC-038: a ordem do admin continua valendo como desempate e para quem não tem coordenada).
 * radiusKm null = cidade toda.
 */
export function byProximity<T>(items: T[], origin: LatLng, points: (item: T) => MaybePoint[], radiusKm: number | null = null) {
  const scored = items.map((item, index) => {
    const ds = points(item).filter(isValidLatLng).map(p => distanceKm(origin, p));
    return { item, index, km: ds.length ? Math.min(...ds) : null };
  });
  return scored
    .filter(s => radiusKm === null || (s.km !== null && s.km <= radiusKm))
    .sort((a, b) => (a.km === null ? (b.km === null ? a.index - b.index : 1) : b.km === null ? -1 : a.km - b.km || a.index - b.index));
}

/** Links de "Como chegar" (sem API e sem custo). Com coordenada usa o ponto; sem ela, o endereço. */
export function directionsLinks(dest: { lat?: number | null; lng?: number | null; address?: string | null; city?: string | null }) {
  const point = isValidLatLng({ lat: dest.lat ?? undefined, lng: dest.lng ?? undefined }) ? `${dest.lat},${dest.lng}` : null;
  const q = encodeURIComponent(point ?? [dest.address, dest.city].filter(Boolean).join(', '));
  return {
    google: `https://www.google.com/maps/dir/?api=1&destination=${q}`,
    waze: point ? `https://waze.com/ul?ll=${q}&navigate=yes` : `https://waze.com/ul?q=${q}&navigate=yes`,
    apple: `https://maps.apple.com/?daddr=${q}`,
  };
}

const NUM = '(-?\\d{1,2}(?:\\.\\d+)?)';
const PATTERNS: RegExp[] = [
  new RegExp(`!3d${NUM}!4d(-?\\d{1,3}(?:\\.\\d+)?)`), // ponto exato do lugar no Google Maps
  new RegExp(`[?&](?:q|query|ll|destination|daddr|center)=${NUM}(?:,|%2C)\\s*(-?\\d{1,3}(?:\\.\\d+)?)`, 'i'),
  new RegExp(`@${NUM},(-?\\d{1,3}(?:\\.\\d+)?)`), // centro da câmera (menos preciso)
  new RegExp(`/search/${NUM},\\+?(-?\\d{1,3}(?:\\.\\d+)?)`),
];

/**
 * Extrai coordenadas de um link do Google Maps (formato longo) ou de "lat, lng" digitado.
 * Links curtos (maps.app.goo.gl) precisam ser resolvidos no servidor antes; ver isShortMapsLink.
 */
export function parseCoordinates(input: string): LatLng | null {
  const s = input.trim();
  // "-20.7849, -51.7007" (formato do Google ao copiar) ou "-20,7849; -51,7007" (vírgula decimal).
  const plain = s.match(/^(-?\d{1,2}\.\d+)\s*[,;\s]\s*(-?\d{1,3}\.\d+)$/) ?? s.match(/^(-?\d{1,2},\d+)\s*[;\s]\s*(-?\d{1,3},\d+)$/);
  if (plain) {
    const p = { lat: Number(plain[1]!.replace(',', '.')), lng: Number(plain[2]!.replace(',', '.')) };
    return isValidLatLng(p) ? p : null;
  }
  let decoded = s;
  try { decoded = decodeURIComponent(s); } catch { /* mantém o original */ }
  for (const re of PATTERNS) {
    const m = decoded.match(re);
    if (m) {
      const p = { lat: Number(m[1]), lng: Number(m[2]) };
      if (isValidLatLng(p)) return p;
    }
  }
  return null;
}

const SHORT_HOSTS = new Set(['maps.app.goo.gl', 'goo.gl']);
export function isShortMapsLink(input: string): boolean {
  try {
    const u = new URL(input.trim());
    return u.protocol === 'https:' && SHORT_HOSTS.has(u.hostname) && (u.hostname !== 'goo.gl' || u.pathname.startsWith('/maps'));
  } catch { return false; }
}

/** Host de destino aceito ao seguir um link curto (evita usar o Worker como proxy aberto). */
export function isGoogleMapsHost(hostname: string): boolean {
  return /^(www\.)?google\.[a-z.]{2,6}$/.test(hostname) || hostname === 'maps.google.com' || /^maps\.google\.[a-z.]{2,6}$/.test(hostname)
    || hostname === 'maps.app.goo.gl' || hostname === 'goo.gl' || hostname === 'consent.google.com';
}

/** Faixa de raio configurável (settings.geo_radius_km, ex.: "2,5"). Sempre há também "cidade toda". */
export function parseRadiusOptions(value: string | null | undefined): number[] {
  const out = (value ?? '').split(/[;,\s]+/).map(Number).filter(n => Number.isFinite(n) && n > 0 && n <= 100);
  return [...new Set(out)].sort((a, b) => a - b).slice(0, 4);
}
export const DEFAULT_RADIUS_KM = [2, 5];

/** Mapa base gratuito e sem chave (homologação). Atribuição OpenStreetMap/OpenMapTiles/OpenFreeMap aparece no mapa. */
export const DEFAULT_MAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';

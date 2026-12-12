import { lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from 'react';
import { get } from './api';
import { Icon } from './icons';
import { DEFAULT_MAP_STYLE, DEFAULT_RADIUS_KM, directionsLinks, formatDistance, isValidLatLng, type LatLng } from '../shared/geo';

/**
 * "Perto de mim" (DEC-035..038). A posição só é pedida quando a pessoa toca no botão e fica só na memória
 * desta tela: não vai para o servidor, não é gravada no aparelho e some ao recarregar (DEC-037).
 */
export type GeoLoc = { id?: string; name: string; address: string; district: string | null; lat: number | null; lng: number | null };
export type Perto = { status: 'off' | 'asking' | 'on' | 'denied' | 'unavailable'; origin: LatLng | null; ask: () => void; off: () => void };

export function usePerto(): Perto {
  const [status, setStatus] = useState<Perto['status']>('off');
  const [origin, setOrigin] = useState<LatLng | null>(null);
  const ask = useCallback(() => {
    if (!('geolocation' in navigator)) { setStatus('unavailable'); return; }
    setStatus('asking');
    navigator.geolocation.getCurrentPosition(
      p => { setOrigin({ lat: p.coords.latitude, lng: p.coords.longitude }); setStatus('on'); },
      e => setStatus(e.code === e.PERMISSION_DENIED ? 'denied' : 'unavailable'),
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 },
    );
  }, []);
  const off = useCallback(() => { setOrigin(null); setStatus('off'); }, []);
  return { status, origin, ask, off };
}

type GeoConfig = { radiusKm: number[]; mapStyle: string };
let cfgCache: Promise<GeoConfig> | null = null;
export function useGeoConfig(): GeoConfig {
  const [cfg, setCfg] = useState<GeoConfig>({ radiusKm: DEFAULT_RADIUS_KM, mapStyle: DEFAULT_MAP_STYLE });
  useEffect(() => {
    cfgCache ??= get<{ geo?: GeoConfig }>('/api/public/config').then(c => c.geo ?? { radiusKm: DEFAULT_RADIUS_KM, mapStyle: DEFAULT_MAP_STYLE });
    cfgCache.then(setCfg, () => { cfgCache = null; });
  }, []);
  return cfg;
}

/** Botão "Perto de mim", raios e (opcional) "Válido agora". Sem localização, oferece filtro por bairro. */
export function PertoBar({ perto, radii, radius, setRadius, agora, setAgora, view, setView, extra }: {
  perto: Perto; radii: number[]; radius: number | null; setRadius: (r: number | null) => void;
  agora?: boolean; setAgora?: (v: boolean) => void; view: 'lista' | 'mapa'; setView: (v: 'lista' | 'mapa') => void; extra?: ReactNode;
}) {
  const on = perto.status === 'on';
  return (
    <div className="cr-perto">
      <div className="cr-chips" role="group" aria-label="Filtros de proximidade">
        <button type="button" className="cr-chip" aria-pressed={on} disabled={perto.status === 'asking'} onClick={() => (on ? perto.off() : perto.ask())}>
          <Icon name="locate" size={18} />{perto.status === 'asking' ? 'Localizando…' : 'Perto de mim'}
        </button>
        {on && [...radii, null].map(r => (
          <button key={r ?? 'cidade'} type="button" className="cr-chip" aria-pressed={radius === r} onClick={() => setRadius(r)}>{r === null ? 'Cidade toda' : `Até ${r} km`}</button>
        ))}
        {setAgora && <button type="button" className="cr-chip" aria-pressed={!!agora} onClick={() => setAgora(!agora)}><Icon name="clock" size={16} />Válido agora</button>}
        {extra}
        <button type="button" className="cr-chip" aria-pressed={view === 'mapa'} onClick={() => setView(view === 'mapa' ? 'lista' : 'mapa')}>
          <Icon name={view === 'mapa' ? 'list' : 'map'} size={16} />{view === 'mapa' ? 'Ver lista' : 'Ver mapa'}
        </button>
      </div>
      {perto.status === 'denied' && <p className="cr-note" role="status">Localização não liberada. Você pode filtrar por bairro abaixo ou liberar nas configurações do navegador.</p>}
      {perto.status === 'unavailable' && <p className="cr-note" role="status">Não deu para achar sua localização agora. Filtre por bairro abaixo.</p>}
      {on && <p className="cr-note">Distância em linha reta. Sua localização fica só neste aparelho.</p>}
    </div>
  );
}

/** Filtro por bairro (sempre disponível; é o caminho de quem não libera a localização). */
export function Bairros({ all, on, set }: { all: string[]; on: string | null; set: (b: string | null) => void }) {
  if (all.length < 2) return null;
  return (
    <label className="cr-bairro">
      <Icon name="pin" size={16} />
      <select aria-label="Filtrar por bairro" value={on ?? ''} onChange={e => set(e.target.value || null)}>
        <option value="">Todos os bairros</option>
        {all.map(b => <option key={b} value={b}>{b}</option>)}
      </select>
    </label>
  );
}

export function districtsOf(locs: GeoLoc[]) {
  return [...new Set(locs.map(l => l.district?.trim()).filter((d): d is string => !!d))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

export function distanceLabel(km: number | null | undefined) { return km === null || km === undefined ? '' : `a ${formatDistance(km)}`; }

/** "Como chegar": abre o app de mapas do aparelho com o destino preenchido (sem API, sem custo). */
export function ComoChegar({ loc, city }: { loc: GeoLoc; city?: string }) {
  const l = directionsLinks({ lat: loc.lat, lng: loc.lng, address: loc.address, city });
  const apple = /iPhone|iPad|Macintosh/.test(navigator.userAgent);
  return (
    <span className="cr-chips">
      <a className="cr-chip" href={apple ? l.apple : l.google} target="_blank" rel="noreferrer"><Icon name="route" size={15} />Como chegar</a>
      {isValidLatLng({ lat: loc.lat ?? undefined, lng: loc.lng ?? undefined }) && <a className="cr-chip" href={l.waze} target="_blank" rel="noreferrer">Waze</a>}
    </span>
  );
}

export type MapPoint = { id: string; lat: number; lng: number; title: string; subtitle?: string; onOpen?: () => void; dest: GeoLoc };
const MapaLazy = lazy(() => import('./mapa'));
/** Mapa visual (MapLibre, carregado só quando a pessoa abre o mapa). */
export function Mapa(props: { points: MapPoint[]; origin: LatLng | null; styleUrl: string; city?: string; openLabel?: string }) {
  return <Suspense fallback={<div className="cr-mapa" role="status"><p className="cr-muted" style={{ padding: 24 }}>Carregando mapa…</p></div>}><MapaLazy {...props} /></Suspense>;
}

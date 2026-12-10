import { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { directionsLinks, type LatLng } from '../shared/geo';
import type { MapPoint } from './perto';

/** Mapa dos parceiros. Pinos em DOM próprio (texto via textContent, nunca HTML vindo da API). */
export default function MapaView({ points, origin, styleUrl, city, openLabel = 'Ver benefício' }: { points: MapPoint[]; origin: LatLng | null; styleUrl: string; city?: string; openLabel?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const markers = useRef<maplibregl.Marker[]>([]);

  useEffect(() => {
    if (!el.current) return;
    const m = new maplibregl.Map({ container: el.current, style: styleUrl, center: [-51.7007, -20.7849], zoom: 12, attributionControl: { compact: true }, cooperativeGestures: true });
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.current = m;
    return () => { m.remove(); map.current = null; };
  }, [styleUrl]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    markers.current.forEach(k => k.remove());
    markers.current = [];
    const bounds = new maplibregl.LngLatBounds();
    for (const p of points) {
      const pin = document.createElement('button');
      pin.type = 'button';
      pin.className = 'cr-mapa-pin';
      pin.setAttribute('aria-label', p.title);
      // O MapLibre controla o transform do elemento do pino; a forma girada fica num filho.
      const shape = document.createElement('span'); shape.className = 'gota'; pin.appendChild(shape);
      const box = document.createElement('div');
      box.className = 'cr-mapa-pop';
      const b = document.createElement('b'); b.textContent = p.title; box.appendChild(b);
      if (p.subtitle) { const s = document.createElement('span'); s.textContent = p.subtitle; box.appendChild(s); }
      const actions = document.createElement('div'); actions.className = 'acoes';
      if (p.onOpen) {
        const open = document.createElement('button'); open.type = 'button'; open.className = 'cr-chip'; open.textContent = openLabel;
        open.addEventListener('click', () => p.onOpen?.());
        actions.appendChild(open);
      }
      const go = document.createElement('a'); go.className = 'cr-chip'; go.textContent = 'Como chegar'; go.target = '_blank'; go.rel = 'noreferrer';
      go.href = directionsLinks({ lat: p.lat, lng: p.lng, address: p.dest.address, city }).google;
      actions.appendChild(go); box.appendChild(actions);
      const popup = new maplibregl.Popup({ offset: 18, closeButton: true, maxWidth: '260px' }).setDOMContent(box);
      markers.current.push(new maplibregl.Marker({ element: pin, anchor: 'bottom' }).setLngLat([p.lng, p.lat]).setPopup(popup).addTo(m));
      bounds.extend([p.lng, p.lat]);
    }
    if (origin) {
      const me = document.createElement('div'); me.className = 'cr-mapa-eu'; me.setAttribute('aria-label', 'Você está aqui');
      markers.current.push(new maplibregl.Marker({ element: me }).setLngLat([origin.lng, origin.lat]).addTo(m));
      bounds.extend([origin.lng, origin.lat]);
    }
    if (!bounds.isEmpty()) m.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 0 });
  }, [points, origin, city, openLabel]);

  return <div ref={el} className="cr-mapa" role="region" aria-label="Mapa dos parceiros" />;
}

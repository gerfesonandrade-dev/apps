'use client';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';

export interface MapPin {
  lat: number;
  lon: number;
  /** texto dentro do pino (ordem da parada) */
  label?: string;
  title: string;
  subtitle?: string;
  href?: string;
  kind: 'produtor' | 'apoio';
}
export interface MapDot { lat: number; lon: number; title: string; subtitle?: string; href?: string }

const ORANGE = '#FF6600';
const NAVY = '#0D1B2E';

/** Popup montado com DOM (textContent), nunca com HTML em texto: nome e código vêm do banco. */
function popup(title: string, subtitle?: string, href?: string): HTMLElement {
  const box = document.createElement('div');
  const b = document.createElement('b');
  b.textContent = title;
  box.append(b);
  if (subtitle) {
    const s = document.createElement('div');
    s.textContent = subtitle;
    box.append(s);
  }
  if (href) {
    const a = document.createElement('a');
    a.href = href;
    a.textContent = 'Abrir ficha';
    a.style.display = 'inline-block';
    a.style.marginTop = '4px';
    box.append(a);
  }
  return box;
}

/**
 * Mapa Leaflet com os tiles do OpenStreetMap. Desenha o trajeto (linha), pinos numerados
 * (paradas) e pontos simples (mapa geral). Só coordenadas válidas chegam aqui.
 */
export function HobMap({ label, track, pins = [], dots = [] }: { label: string; track?: [number, number][]; pins?: MapPin[]; dots?: MapDot[] }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let map: import('leaflet').Map | undefined;
    let cancelled = false;
    (async () => {
      const L = (await import('leaflet')).default;
      if (cancelled) return;
      map = L.map(el, { preferCanvas: true });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);

      const all: [number, number][] = [];
      if (track && track.length > 1) {
        L.polyline(track, { color: ORANGE, weight: 4, opacity: 0.85 }).addTo(map);
        all.push(...track);
      }
      for (const d of dots) {
        L.circleMarker([d.lat, d.lon], { radius: 5, color: '#9A3412', weight: 1, fillColor: ORANGE, fillOpacity: 0.75 })
          .bindPopup(() => popup(d.title, d.subtitle, d.href))
          .addTo(map);
        all.push([d.lat, d.lon]);
      }
      for (const p of pins) {
        const pin = document.createElement('span');
        pin.textContent = p.label ?? '';
        pin.style.cssText = `display:flex;align-items:center;justify-content:center;width:28px;height:28px;font:700 12px/1 system-ui,sans-serif;color:#fff;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4);background:${p.kind === 'apoio' ? NAVY : ORANGE};border-radius:${p.kind === 'apoio' ? '6px' : '50%'}`;
        L.marker([p.lat, p.lon], { icon: L.divIcon({ html: pin, className: '', iconSize: [28, 28], iconAnchor: [14, 14] }), title: p.title, keyboard: true })
          .bindPopup(() => popup(p.title, p.subtitle, p.href))
          .addTo(map);
        all.push([p.lat, p.lon]);
      }
      if (all.length > 1) map.fitBounds(L.latLngBounds(all), { padding: [28, 28], maxZoom: 16 });
      else if (all.length === 1) map.setView(all[0]!, 15);
      else map.setView([-14.2, -51.9], 4);
    })();
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [track, pins, dots]);

  return <div ref={ref} role="region" aria-label={label} className="isolate z-0 h-[65vh] min-h-[380px] w-full overflow-hidden rounded-xl border border-border bg-surface" />;
}

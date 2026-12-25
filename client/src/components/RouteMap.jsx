import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

/**
 * Map built on OpenStreetMap (Leaflet). Used for bus routes, live bus tracking and the faculty live view.
 *   stops:   [{ id, name, lat, lng }]            route stops, joined by a line; the last one is drawn as the school
 *   buses:   [{ lat, lng, label }]               live vehicles
 *   trail:   [{ lat, lng }]                      where a vehicle has just been
 *   points:  [{ lat, lng, label, tone }]         any other marker (e.g. a staff punch); tone: ok | warn | bad | info
 *   campus:  { lat, lng, radius_m, label }       school location with its geofence circle
 *   highlight: stop id to emphasise
 * Map tiles come from the public OpenStreetMap server, so this is meant for light use. Set a tile server of your own
 * with VITE_TILE_URL when traffic grows (see docs/VIDYORA.md).
 */
const TILE = import.meta.env?.VITE_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ok = (p) => p && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng));
const ll = (p) => [Number(p.lat), Number(p.lng)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const css = (v, fb) => (typeof document === 'undefined' ? fb : getComputedStyle(document.documentElement).getPropertyValue(v).trim() || fb);

const pin = (html, cls, size = 26) => L.divIcon({ className: `osm-pin ${cls}`, html, iconSize: [size, size], iconAnchor: [size / 2, size / 2], tooltipAnchor: [0, -size / 2] });

export default function RouteMap({ stops = [], buses = [], trail = [], points = [], campus = null, highlight, height = 320 }) {
  const el = useRef(null); const map = useRef(null); const layer = useRef(null);

  useEffect(() => {
    const m = L.map(el.current, { zoomControl: true, scrollWheelZoom: false, attributionControl: true }).setView([20.5937, 78.9629], 5);
    L.tileLayer(TILE, { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' }).addTo(m);
    layer.current = L.layerGroup().addTo(m); map.current = m;
    // The map is often created inside a tab or a card that is still laying out.
    const t = setTimeout(() => m.invalidateSize(), 120);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => m.invalidateSize()) : null; ro?.observe(el.current);
    return () => { clearTimeout(t); ro?.disconnect(); m.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const m = map.current; const g = layer.current; if (!m || !g) return;
    g.clearLayers(); const bounds = [];
    const brand = css('--brand', '#4f46e5');
    const goodStops = stops.filter(ok);
    if (goodStops.length > 1) L.polyline(goodStops.map(ll), { color: brand, weight: 4, opacity: 0.7, dashArray: '2 8', lineCap: 'round' }).addTo(g);
    goodStops.forEach((s, i) => {
      const last = i === goodStops.length - 1 && goodStops.length > 1; const hi = s.id !== undefined && s.id === highlight;
      const mk = L.marker(ll(s), { icon: last ? pin('🏫', 'osm-school', 30) : pin(`<span>${i + 1}</span>`, hi ? 'osm-stop hi' : 'osm-stop', hi ? 28 : 24) }).addTo(g);
      mk.bindTooltip(esc(s.name || (last ? 'School' : `Stop ${i + 1}`)), { direction: 'top', offset: [0, -8] }); bounds.push(ll(s));
    });
    if (trail.filter(ok).length > 1) L.polyline(trail.filter(ok).map(ll), { color: '#ef4444', weight: 4, opacity: 0.85 }).addTo(g);
    if (campus && ok(campus)) {
      if (Number(campus.radius_m) > 0) L.circle(ll(campus), { radius: Number(campus.radius_m), color: brand, weight: 2, fillOpacity: 0.07 }).addTo(g);
      L.marker(ll(campus), { icon: pin('🏫', 'osm-school', 30) }).bindTooltip(esc(campus.label || 'School campus'), { direction: 'top', offset: [0, -8] }).addTo(g); bounds.push(ll(campus));
    }
    points.filter(ok).forEach((p) => { L.marker(ll(p), { icon: pin('', `osm-dot ${p.tone || 'info'}`, 16) }).bindTooltip(esc(p.label || ''), { direction: 'top', offset: [0, -6] }).addTo(g); bounds.push(ll(p)); });
    buses.filter(ok).forEach((b) => { L.marker(ll(b), { icon: pin('🚌', 'osm-bus', 34), zIndexOffset: 1000 }).bindTooltip(esc(b.label || 'Bus'), { direction: 'top', offset: [0, -12], permanent: !!b.label && buses.length < 4 }).addTo(g); bounds.push(ll(b)); });
    if (campus && ok(campus) && Number(campus.radius_m) > 0 && bounds.length === 1) m.setView(ll(campus), 16);
    else if (bounds.length === 1) m.setView(bounds[0], 16);
    else if (bounds.length > 1) m.fitBounds(bounds, { padding: [34, 34], maxZoom: 17 });
  }, [stops, buses, trail, points, campus, highlight]);

  const empty = ![...stops, ...buses, ...points, ...(campus ? [campus] : [])].some(ok);
  return (
    <div className="osm-wrap" style={{ height }}>
      <div ref={el} className="osm-map" role="img" aria-label="Map" />
      {empty && <div className="osm-empty">No map coordinates yet. Showing the default view.</div>}
    </div>
  );
}

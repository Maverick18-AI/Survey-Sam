// The photo log as a CSV: one row per site photo with its lat/long, so the
// locations can go into a GIS, Google Earth or a spreadsheet.
import { fixed } from './num.js';
import { sourceText } from './geo.js';

const M_PER_FT = 0.3048;
const q = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/** CSV text: File,Taken,Tag,Caption,Latitude,Longitude,Accuracy,Altitude,Source. Oldest first. */
export function photosToCSV(list, units = 'ft') {
  const toU = (m) => (units === 'ft' ? m / M_PER_FT : m);
  const rows = [['File', 'Taken', 'Tag', 'Caption', 'Latitude', 'Longitude', `Accuracy (${units})`, `Altitude (${units})`, 'Location source']];
  for (const ph of [...list].sort((a, b) => String(a.time).localeCompare(String(b.time)))) {
    const g = ph.geo;
    rows.push([ph.name || '', ph.time || '', ph.tag || '', ph.caption || '',
      g ? fixed(g.lat, 7) : '', g ? fixed(g.lon, 7) : '',
      g?.acc > 0 ? fixed(toU(g.acc), 1) : '', g && Number.isFinite(g.alt) ? fixed(toU(g.alt), 2) : '',
      g ? sourceText(g) : 'none']);
  }
  return rows.map((r) => r.map(q).join(',')).join('\r\n') + '\r\n';
}

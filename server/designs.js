// Designs auf dem Server: eingebaute liegen in designs/ (im Repo), eigene in data/designs/ (je Design eine Datei).
// Eine Datei ist nur Daten (web/design-modell.js prüft sie streng). Der Dateiname kommt nie aus dem Upload, sondern aus der geprüften Id.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, DATA } from './store.js';
import { route } from './router.js';
import { designPruefen, designsEinordnen, MAX_BYTES, MAX_DATEIEN } from '../web/design-modell.js';

const EINGEBAUT = path.join(ROOT, 'designs');
const EIGEN = path.join(DATA, 'designs');

function lesen(ordner) {
  let namen = [];
  try { namen = fs.readdirSync(ordner).filter((f) => f.endsWith('.json')).sort(); } catch { return []; }
  const aus = [];
  for (const f of namen) {
    try {
      const p = path.join(ordner, f);
      if (fs.statSync(p).size > MAX_BYTES) continue;
      const r = designPruefen(JSON.parse(fs.readFileSync(p, 'utf8')));
      if (r.ok && f === `${r.design.id}.json`) aus.push(r.design);
    } catch { /* kaputte Datei: überspringen */ }
  }
  return aus;
}
export const eingebaute = () => lesen(EINGEBAUT);
export const eigene = () => lesen(EIGEN);

// Reihenfolge der eingebauten Designs wie bisher in der Oberfläche
const REIHE = ['werkstatt', 'sog', 'glut', 'nachtzug', 'studio', 'galerie', 'papier', 'winter', 'fusion'];
export const eingebauteSortiert = () => eingebaute().sort((a, b) => (REIHE.indexOf(a.id) + 1 || 99) - (REIHE.indexOf(b.id) + 1 || 99) || a.id.localeCompare(b.id));

function speichern(d) {
  fs.mkdirSync(EIGEN, { recursive: true });
  const ziel = path.join(EIGEN, `${d.id}.json`);
  const tmp = `${ziel}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(d, null, 2) + '\n');
  fs.renameSync(tmp, ziel);
}

// Eingebaute Designs: ohne Anmeldung lesbar (auch die Anmeldeseite zeigt sie), die Liste wird aus dem Ordner gebaut
export function eingebauteAntwort(p, res) {
  if (p !== '/designs/index.json') return false;
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache' });
  res.end(JSON.stringify({ designs: eingebauteSortiert() }));
  return true;
}

route('GET', '/api/designs', ({ json }) => json(200, { eigene: eigene() }));

// Dateien aus dem Import: [{ name, text }] (text = Inhalt der Datei, wird hier geparst)
route('POST', '/api/designs/import', async ({ body, json }) => {
  const b = await body(MAX_DATEIEN * (MAX_BYTES + 1024));
  const liste = Array.isArray(b?.dateien) ? b.dateien : [];
  if (!liste.length) return json(400, { fehler: 'Keine Dateien' });
  const dateien = liste.slice(0, MAX_DATEIEN + 5).map((d) => {
    const name = String(d?.name || 'Datei').slice(0, 80);
    const text = typeof d?.text === 'string' ? d.text : '';
    if (d?.zuGross === true || Buffer.byteLength(text) > MAX_BYTES) return { name, roh: { fehler: `Zu groß (höchstens ${MAX_BYTES / 1024} KB)` } };
    try { return { name, roh: JSON.parse(text) }; } catch { return { name, roh: { fehler: 'Kein gültiges JSON' } }; }
  });
  const bestand = [...eingebaute().map((d) => ({ ...d, eingebaut: true })), ...eigene().map((d) => ({ ...d, eingebaut: false }))];
  const { neu, bericht } = designsEinordnen(dateien, bestand);
  for (const d of neu) speichern(d);
  return json(200, { bericht, eigene: eigene() });
});

route('POST', '/api/designs/loeschen', async ({ body, json }) => {
  const id = String((await body(2000))?.id || '');
  if (!/^[a-z0-9][a-z0-9-]{1,31}$/.test(id)) return json(400, { fehler: 'Ungültige Id' });
  if (!eigene().some((d) => d.id === id)) return json(404, { fehler: 'Design nicht gefunden (eingebaute lassen sich nicht löschen)' });
  fs.rmSync(path.join(EIGEN, `${id}.json`), { force: true });
  return json(200, { eigene: eigene() });
});

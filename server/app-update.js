// Update-Server für die Windows-App: liefert nur, was am PC veröffentlicht hat (scripts/app-veroeffentlichen.js).
// Es gibt keinen Upload-Weg: die Dateien kommen per scp nach KZ_APP_UPDATES (Standard: app-updates/ neben dem Server).
// Ohne Login erreichbar, damit sich eine App mit abgelaufener Anmeldung trotzdem reparieren kann. Das ist unkritisch,
// weil die App jede Datei selbst gegen den eingebauten Signatur-Schlüssel prüft: ein gekaperter Server kann keine App unterschieben.
import fs from 'node:fs';
import path from 'node:path';
import { route, bus } from './router.js';
import { ROOT } from './store.js';

const ORDNER = () => path.resolve(process.env.KZ_APP_UPDATES || path.join(ROOT, 'app-updates'));
const DATEINAME = /^kommandozentrale-[\w.-]+\.exe$/;

function neueste() {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(ORDNER(), 'latest.json'), 'utf8'));
    return DATEINAME.test(m.datei) ? m : null;
  } catch { return null; }
}

// Sobald scripts/app-veroeffentlichen.js eine neue latest.json hinlegt, erfahren es die offenen Apps (index.js → SSE „update“).
// watchFile statt watch: geht auch, wenn es den Ordner noch nicht gibt, und bemerkt das Umbenennen beim Veröffentlichen.
let bekannt = neueste()?.version;
fs.watchFile(path.join(ORDNER(), 'latest.json'), { interval: 3000, persistent: false }, () => {
  const version = neueste()?.version;
  if (!version || version === bekannt) return;
  bekannt = version;
  bus.dispatchEvent(new Event('update'));
});

route('GET', '/api/app/neueste', ({ json }) => {
  const m = neueste();
  return m ? json(200, m) : json(404, { fehler: 'Noch keine App veröffentlicht' });
});

// Nur die Datei, die latest.json nennt: der Name aus der URL wird nie als Pfad benutzt.
route('GET', /^\/api\/app\/datei\/([^/]+)$/, ({ res, treffer, json }) => {
  const m = neueste();
  if (!m || treffer[1] !== m.datei) return json(404, { fehler: 'Diese Version gibt es nicht mehr' });
  const datei = path.join(ORDNER(), m.datei);
  let groesse;
  try { groesse = fs.statSync(datei).size; } catch { return json(404, { fehler: 'Datei fehlt auf dem Server' }); }
  res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': groesse, 'cache-control': 'no-store' });
  fs.createReadStream(datei).pipe(res);
});

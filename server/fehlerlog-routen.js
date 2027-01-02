// Fehler-Logs herunterladen (nur entsperrt, nie mit API-Schlüssel) und Fehler aus dem Browser annehmen.
import { route } from './router.js';
import { braucheEntsperrt } from './tresor.js';
import { alleLogs, notieren } from './fehlerlog.js';

route('GET', '/api/fehlerlog', ({ req, res, json }) => {
  if (braucheEntsperrt(req, json)) return;
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
    'content-disposition': `attachment; filename="signalbox-logs-${new Date().toISOString().slice(0, 10)}.txt"` });
  res.end(alleLogs());
});

// Höchstens 30 Browser-Fehler pro Minute, damit eine kaputte Seite nicht alles andere aus dem Log schiebt
let fenster = 0;
let anzahl = 0;
route('POST', '/api/fehlerlog', async ({ req, body, json }) => {
  const { text, seite } = await body(20000);
  const jetzt = Math.floor(Date.now() / 60000);
  if (jetzt !== fenster) [fenster, anzahl] = [jetzt, 0];
  if (text && ++anzahl <= 30) notieren('FEHLER', `${String(seite || '').slice(0, 60)}: ${String(text).slice(0, 4000)}\n${String(req.headers['user-agent'] || '').slice(0, 200)}`, 'browser');
  return json(200, { ok: true });
});

// Verbindung zur PC-Brücke. Lokal (ohne KZ_HOST) laufen PC-Aufträge direkt,
// auf dem VPS gehen sie per SSE an die Brücke (scripts/bruecke.js), die Antwort kommt per POST zurück.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { route, bus, rechnerId } from './router.js';
import { ROOT } from './store.js';
import { OEFFENTLICH } from './login.js';
import { PC_FUNKTIONEN } from './pc-funktionen.js';
import { melden } from './meldungen.js';

// Brücke länger als 10 Minuten weg (nachdem sie verbunden war) → Meldung aufs Handy
const WEG_MS = 10 * 60 * 1000;
let wegTimer = null;

// Mehrere Rechner dürfen gleichzeitig Brücke sein. ID = Rechnername (ältere Brücken: der API-Schlüssel)
const bruecken = new Map(); // ID → { res, seit, name, sid, system, herz }
// Aufträge gehen an den Windows-PC (dort gibt es die PC-Funktionen), sonst an den am längsten verbundenen
const haupt = () => [...bruecken.values()].sort((a, b) => Number(a.system !== 'win32') - Number(b.system !== 'win32') || a.seit.localeCompare(b.seit))[0] || null;

// Herzschlag: Die Brücke meldet sich alle 5 s (POST /api/bruecke/lebt). Wird der PC ausgeschaltet, bricht die Verbindung ohne
// Abschied ab, und der Server merkt das sonst erst nach Minuten (das Cockpit zeigte noch lange „PC an“).
// Nach 15 s ohne Herzschlag gilt die Brücke als weg. Ältere Brücken ohne Herzschlag bleiben wie bisher.
const HERZ_MS = 15000;
setInterval(() => { for (const b of bruecken.values()) if (b.herz && Date.now() - b.herz > HERZ_MS) b.res.destroy(); }, 2000).unref();
const offen = new Map(); // Auftrags-ID → { ok, fehler, timer }

export const brueckeStatus = () => ({ lokal: !OEFFENTLICH, verbunden: !OEFFENTLICH || bruecken.size > 0, seit: haupt()?.seit || null, name: haupt()?.name || null, rechner: bruecken.size });

// Status auch als Datei für scripts/vps-claude.js („nur wenn der PC aus ist“)
export const STATUS_DATEI = path.join(ROOT, 'cache', 'bruecke.json');
bus.addEventListener('bruecke', () => {
  try { fs.mkdirSync(path.dirname(STATUS_DATEI), { recursive: true }); fs.writeFileSync(STATUS_DATEI, JSON.stringify(brueckeStatus())); } catch {}
});
if (OEFFENTLICH) bus.dispatchEvent(new Event('bruecke')); // beim Start: noch keine Brücke

export async function amPc(typ, daten = {}, ms = 15000) {
  if (!OEFFENTLICH) return PC_FUNKTIONEN[typ](daten);
  const bruecke = haupt();
  if (!bruecke) throw Object.assign(new Error('Der PC ist nicht verbunden (PC-Brücke läuft nicht)'), { status: 503 });
  const id = crypto.randomUUID();
  return new Promise((ok, fehler) => {
    const timer = setTimeout(() => { offen.delete(id); fehler(Object.assign(new Error('Der PC antwortet nicht'), { status: 504 })); }, ms);
    offen.set(id, { ok, fehler, timer });
    bruecke.res.write(`event: auftrag\ndata: ${JSON.stringify({ id, typ, daten })}\n\n`);
  });
}

// Schlüssel der Brücke widerrufen → Verbindung sofort trennen
bus.addEventListener('widerrufen', (e) => { for (const b of bruecken.values()) if (b.sid && e.ids?.includes(b.sid)) b.res.end(); });

// Nur API-Schlüssel dürfen Brücke sein (nicht ein Browser oder die App)
const istSchluessel = (req) => !OEFFENTLICH || req.sitzung?.art === 'schluessel';

route('GET', '/api/bruecke/verbinden', async ({ req, res, url, json }) => {
  if (!istSchluessel(req)) return json(403, { fehler: 'Nur mit API-Schlüssel' });
  const geraet = url.searchParams.get('geraet') || '';
  const id = rechnerId(req, geraet);
  bruecken.get(id)?.res.end(); // derselbe Rechner verbindet sich neu: die neueste gewinnt
  if (geraet) { const alt = bruecken.get(req.sitzung?.id); if (alt) alt.res.end(); } // dieselbe Brücke, vorher ohne Rechnernamen
  const ich = { res, seit: new Date().toISOString(), name: geraet || req.sitzung?.name || 'PC', sid: req.sitzung?.id, system: url.searchParams.get('system') || 'win32' };
  bruecken.set(id, ich);
  clearTimeout(wegTimer);
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
  res.write('retry: 3000\n\n');
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  bus.dispatchEvent(new Event('bruecke'));
  req.on('close', () => {
    clearInterval(ping);
    if (bruecken.get(id) === ich) {
      bruecken.delete(id);
      bus.dispatchEvent(new Event('bruecke'));
      clearTimeout(wegTimer);
      if (bruecken.size) return;
      wegTimer = setTimeout(() => melden({ titel: 'PC nicht verbunden', text: 'Die PC-Brücke ist seit 10 Minuten weg. PC-Knöpfe und neue Token-Zahlen gehen erst wieder, wenn der PC läuft.', art: 'pc' }), WEG_MS);
      wegTimer.unref();
    }
  });
});

route('POST', '/api/bruecke/antwort', async ({ req, body, json }) => {
  if (!istSchluessel(req)) return json(403, { fehler: 'Nur mit API-Schlüssel' });
  const { id, ergebnis, fehler, status } = await body();
  const o = offen.get(id);
  if (!o) return json(404, { fehler: 'Auftrag unbekannt oder abgelaufen' });
  offen.delete(id);
  clearTimeout(o.timer);
  if (fehler) o.fehler(Object.assign(new Error(fehler), { status: status || 500 }));
  else o.ok(ergebnis);
  return json(200, { ok: true });
});

route('POST', '/api/bruecke/lebt', async ({ req, body, json }) => {
  if (!istSchluessel(req)) return json(403, { fehler: 'Nur mit API-Schlüssel' });
  const b = bruecken.get(rechnerId(req, (await body().catch(() => ({})))?.geraet));
  if (!b) return json(409, { fehler: 'Keine Brücke verbunden' });
  b.herz = Date.now();
  return json(200, { ok: true });
});

route('GET', '/api/bruecke', async ({ json }) => json(200, brueckeStatus()));

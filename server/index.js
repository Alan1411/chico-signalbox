// Kleiner HTTP-Server: liefert die Web-Oberfläche, die JSON-Daten und Live-Updates (SSE).
import { modulAn, modulGesperrt, fuerOberflaeche, MODULE } from './konfig.js'; // zuerst: setzt KZ_HOST/KZ_PORT aus config.json
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, DATA, DATEIEN, lesen, letzteEigeneSchreibzeit } from './store.js';
import { ausfuehren } from './aktionen.js';
import { kz } from '../kz.js';
import { routen as zusatzRouten, bus } from './router.js';
import { HOST, OEFFENTLICH, LOGIN, anmeldung, clientIp } from './login.js';
import { mcpAnfrage } from './mcp.js';
import { anfrage, waechterStarten } from './waechter.js';
import { besucherStarten } from './besucher.js';
import { brueckeStatus, amPc } from './pc.js';
import './chats.js';
import { tunnel, ablehnen } from './rdp.js';
import './system.js';
import './tokens/index.js';
import './statistik.js';
import { eingebauteAntwort } from './designs.js';
import './sicherung.js';
import './zwischenablage.js';
import './cloud.js';
import './gaeste.js';
import './dateien.js';
import { teilenAnfrage } from './teilen.js';
import './anmeldedaten.js';
import { kalenderAnfrage } from './extras.js';
import './converter.js';
import './entsperren.js';
import { einrichtungsHinweis } from './einrichtung.js';
import './app-update.js';
import './fehlerlog-routen.js';
import { logStarten, notieren, fehlerText } from './fehlerlog.js';
import { terminalWs } from './terminal.js';
import { monitorStarten } from './laeufe.js';
import { briefingStarten } from './briefing.js';

logStarten('server'); // cache/logs/server.log
notieren('info', `Betrieb: ${HOST ? 'Internet' : LOGIN ? 'lokal mit Login' : 'lokal'}, Module: ${Object.keys(MODULE).filter((m) => modulAn(m)).join(', ')}`, 'system');
// Beenden mitschreiben, dann normal weiter beenden
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => { notieren('info', `Ende: server (${signal})`); process.kill(process.pid, signal); });
if (!process.env.KZ_KEIN_SCAN) monitorStarten();
// Wächter nur im Internet-Betrieb; die Windows-Benachrichtigung geht über die PC-Brücke (PC aus → nur Handy)
if (HOST && modulAn('waechter')) waechterStarten({ windowsMeldung: (titel, text) => amPc('windowsMeldung', { titel, text }).catch((e) => console.error('Windows-Meldung:', e.message)) });

if (HOST && modulAn('besucher') && !process.env.KZ_KEIN_SCAN) besucherStarten(); // Zugriffe, die Caddy per UDP schickt (Tab „Besucher“)

// Nach jeder Antwort: Anfragen ohne Anmeldung aus dem Internet prüft der Wächter
function beobachte(req, res) {
  res.on('close', () => {
    try {
      const ip = clientIp(req);
      if (/^(::ffff:)?127\.|^::1$/.test(ip) || anmeldung(req)) return;
      // geheime Link-Token (/t/, /h/) nie mitschreiben
      const pfad = String(req.url).split('?')[0].replace(/^\/(t|h|kalender)\/.*/, '/$1/…').slice(0, 120);
      // Für die Angriffsmuster auch die Anfrage-Parameter, bei den Geheim-Links aber nie
      const ziel = /^\/(t|h|kalender)\/[\w-]{32,}/.test(req.url) ? pfad : String(req.url);
      anfrage({ ip, pfad, ziel, kopf: req.headers, methode: req.method, agent: String(req.headers['user-agent'] || ''), status: res.statusCode, fehlt: res.kzFehlt });
    } catch (e) { console.error('Wächter:', e.message); }
  });
}
if (HOST && modulAn('briefing') && !process.env.KZ_KEIN_SCAN) briefingStarten(); // Morgen-Briefing nur auf dem Internet-Server (am PC liegt nur eine alte Kopie der Daten)

const PORT = Number(process.env.KZ_PORT || 4321);
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.zip': 'application/zip',
  '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
};

export function json(res, status, daten) {
  if (status >= 400) res.kzGrund = daten?.fehler; // fürs Log
  res.writeHead(status, { 'content-type': MIME['.json'], 'cache-control': 'no-store' });
  res.end(JSON.stringify(daten));
}

export async function body(req, limit = 30 * 1024 * 1024) {
  const teile = [];
  let n = 0;
  for await (const c of req) { n += c.length; if (n > limit) throw new Error('Anfrage zu groß'); teile.push(c); }
  const text = Buffer.concat(teile).toString('utf8');
  return text ? JSON.parse(text) : {};
}

const BILD_ENDUNGEN = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);
function statisch(res, basis, rel, anhang = false) {
  const datei = path.resolve(basis, '.' + path.posix.normalize('/' + rel));
  if (!datei.startsWith(basis + path.sep) || !fs.existsSync(datei)) return false;
  const st = fs.statSync(datei);
  if (st.isDirectory()) return false;
  const ext = path.extname(datei).toLowerCase();
  // Schriften und KI-Modelle (.bin, 7 MB) ändern sich nie: eine Woche zwischenspeichern, sonst lädt jeder Seitenaufruf alles neu.
  // Alles andere fragt der Browser jedes Mal nach; mit der Kennung (Größe und Änderungszeit) heißt die Antwort meist nur 304.
  const kopf = { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': ext === '.woff2' || ext === '.bin' ? 'public, max-age=604800' : 'no-cache',
    etag: `"${st.size.toString(36)}-${Math.trunc(st.mtimeMs).toString(36)}"` };
  // Anhänge können beliebige Dateien sein (Eingang in Originalqualität): im Browser angezeigt werden nur echte Bilder,
  // alles andere (HTML, SVG, Skripte …) nur als Download und in der Sandbox
  if (anhang) {
    kopf['content-security-policy'] = 'sandbox';
    kopf['x-content-type-options'] = 'nosniff';
    if (!BILD_ENDUNGEN.has(ext)) {
      kopf['content-type'] = 'application/octet-stream';
      kopf['content-disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(datei))}`;
    }
  }
  if (String(res.req?.headers['if-none-match'] || '').split(',').some((t) => t.trim().replace(/^W\//, '') === kopf.etag)) {
    res.writeHead(304, kopf);
    res.end();
    return true;
  }
  res.writeHead(200, kopf);
  fs.createReadStream(datei).pipe(res);
  return true;
}

// --- Live-Updates: File-Watcher → Server-Sent Events ---
const clients = new Set();
export function senden(ereignis, daten) {
  const msg = `event: ${ereignis}\ndata: ${JSON.stringify(daten)}\n\n`;
  for (const c of clients) c.write(msg);
}
const warte = {};
function beobachten() {
  fs.mkdirSync(DATA, { recursive: true });
  try {
    fs.watch(DATA, (_, datei) => {
      const name = String(datei || '').replace(/\.json$/, '');
      if (!DATEIEN.includes(name) || !String(datei).endsWith('.json')) return;
      clearTimeout(warte[name]);
      warte[name] = setTimeout(() => {
        // eigene Schreibvorgänge (App) erzeugen kein „extern“; alles andere kam von kz.js / Hand
        const extern = Date.now() - (letzteEigeneSchreibzeit[name] || 0) > 1500;
        let wer = null;
        if (extern) {
          const v = lesen('verlauf').daten.eintraege.at(-1);
          if (v && Date.now() - Date.parse(v.zeit) < 10000) wer = v.wer;
        }
        notieren('debug', `${name}.json geändert${extern ? ` (von außen${wer ? `: ${wer}` : ''})` : ''}, gemeldet an ${clients.size}`, 'daten');
        senden('aenderung', { datei: name, extern, wer });
      }, 120);
    });
  } catch (e) { console.error('File-Watcher fehlgeschlagen:', e.message); }
}
setInterval(() => { for (const c of clients) c.write(': ping\n\n'); }, 25000);
bus.addEventListener('tokens', () => senden('tokens', {}));
bus.addEventListener('update', () => senden('update', {}));
bus.addEventListener('bruecke', () => { const b = brueckeStatus(); notieren('info', `PC-Brücke ${b.verbunden ? 'verbunden' : 'getrennt'} (Rechner: ${b.rechner})`, 'bruecke'); senden('bruecke', b); });

// DNS-Rebinding abwehren: nur localhost/127.0.0.1 und (im Internet-Betrieb) KZ_HOST
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const HOSTS = new RegExp(`^(localhost|127\\.0\\.0\\.1${HOST ? '|' + esc(HOST) : ''})(:\\d+)?$`, 'i');
const URSPRUNG = new RegExp(`^(http://(localhost|127\\.0\\.0\\.1):\\d+${HOST ? `|https://${esc(HOST)}` : ''})$`, 'i');

// Im Internet-Betrieb: strenge Sicherheits-Header (kein fremdes Skript, kein Einbetten in andere Seiten)
const SICHERHEIT = {
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};

// Ohne Anmeldung erreichbar (dazu /api/app/ und /api/gaeste/)
const OHNE_LOGIN = ['/api/login', '/api/login/art', '/api/einrichtung', '/api/einrichtung/status', '/api/einrichtung/2fa', '/api/zugang/einloesen', '/api/login/qr/start', '/api/login/qr/status', '/api/spotify/callback'];

// Log: jede Anfrage eine Zeile (Nummer, Weg, Status, Dauer, Größe, wer), nie mit Parametern, Inhalt oder IP-Adresse. Fremde ohne
// Anmeldung höchstens 60 je Minute, sonst könnte jeder Scanner das Log vollschreiben.
let nummer = 0;
let fremde = { minute: 0, anzahl: 0 };
const KZ_BEREICHE = ['monitor', 'briefing', 'frist', 'bewerbung', 'projekt', 'tokencheck', 'aufgabe', 'eingang', 'verlauf', 'melden', 'anhang', 'ablage'];
function protokollieren(req, res, p, fehler, seit, bytes) {
  if (p === '/api/bruecke/lebt' && res.statusCode === 200) return; // Herzschlag der PC-Brücke, alle 5 Sekunden
  const status = res.statusCode;
  const art = req.sitzung?.art;
  if (LOGIN && !art && status < 500 && p.startsWith('/')) {
    const minute = Math.floor(Date.now() / 60000);
    if (minute !== fremde.minute) fremde = { minute, anzahl: 0 };
    if (++fremde.anzahl > 60) return;
  }
  const nr = /^[\w-]{1,20}$/.test(req.headers['x-request-id'] || '') ? req.headers['x-request-id'] : (++nummer).toString(36); // die App schickt ihre Nummer mit
  const weg = p.startsWith('/anhaenge/') ? '/anhaenge/…' : p.slice(0, 120); // dort steht der Dateiname im Weg
  const wer = { app: 'App', browser: 'Browser', schluessel: 'API-Schlüssel' }[art] || art || (LOGIN ? 'ohne Anmeldung' : 'lokal');
  const grund = fehler ? ` | ${fehlerText(fehler)}` : status >= 400 && res.kzGrund && p !== '/api/kz' ? ` | ${res.kzGrund}` : '';
  const stufe = status >= 500 || (fehler && fehler.constructor !== Error) ? 'FEHLER' : status >= 400 || fehler ? 'warn' : p.startsWith('/api/') ? 'info' : 'debug';
  notieren(stufe, `#${nr} ${req.method} ${weg}${res.kzWas ? ` (${res.kzWas})` : ''} ${res.writableFinished ? status : 'abgebrochen'} ${Date.now() - seit}ms ${(bytes / 1024).toFixed(1)}KB ${wer}${grund}`, 'http');
}

const server = http.createServer(async (req, res) => {
  const uhr = setTimeout(() => { if (!req.complete) req.destroy(); }, 5 * 60 * 1000).unref();
  req.langeErlaubt = () => clearTimeout(uhr);
  if (OEFFENTLICH) for (const [k, v] of Object.entries(SICHERHEIT)) res.setHeader(k, v);
  if (OEFFENTLICH) beobachte(req, res);
  if (!HOSTS.test(req.headers.host || '')) { res.writeHead(403); return res.end('Nur lokal erreichbar'); }
  let url, p;
  try { url = new URL(req.url, `http://${req.headers.host}`); p = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end(); }
  let fehler = null;
  const seit = Date.now();
  const leitung = req.socket;
  const vorher = leitung.bytesWritten;
  res.on('close', () => protokollieren(req, res, p, fehler, seit, leitung.bytesWritten - vorher));
  try {
    if (modulGesperrt(p)) return json(res, 404, { fehler: 'Dieses Modul ist ausgeschaltet (config.json, setup.js)' });
    // Der Zwischenablage-Wächter am eigenen PC hat keine Anmeldung: lokal darf er ohne (ein Browser schickt immer einen Origin mit)
    const waechterAmPc = !OEFFENTLICH && p === '/api/zwischenablage' && !req.headers.origin;
    // Mit Anmeldung (Internet oder config.json modus lokal) braucht alles mit Daten eine Sitzung (Cookie oder Bearer-Token)
    if (LOGIN && !waechterAmPc && (p.startsWith('/api/') || p.startsWith('/anhaenge/')) && !OHNE_LOGIN.includes(p) && !p.startsWith('/api/app/') && !p.startsWith('/api/gaeste/')) {
      req.sitzung = anmeldung(req);
      if (!req.sitzung) return json(res, 401, { fehler: 'Nicht angemeldet', login: true });
    }
    if (p.startsWith('/api/')) {
      // Schutz: fremde Webseiten dürfen nichts an den Server schicken
      const origin = req.headers.origin;
      if (req.method !== 'GET' && origin && !URSPRUNG.test(origin)) return json(res, 403, { fehler: 'Fremder Ursprung' });

      if (p === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write('retry: 2000\n\n');
        clients.add(res);
        const wer = req.sitzung?.art === 'app' ? 'App' : 'Browser';
        notieren('info', `${wer} verbunden (offen: ${clients.size})`, 'live');
        req.on('close', () => { clients.delete(res); notieren('info', `${wer} getrennt (offen: ${clients.size})`, 'live'); });
        return;
      }
      if (p === '/api/alles' && req.method === 'GET') {
        const r = {};
        for (const n of DATEIEN) r[n] = lesen(n);
        r.konfig = fuerOberflaeche();
        return json(res, 200, r);
      }
      const m = p.match(/^\/api\/daten\/(\w+)$/);
      if (m && DATEIEN.includes(m[1])) return json(res, 200, lesen(m[1]));
      if (p === '/api/aktion' && req.method === 'POST') {
        const { typ, daten, wer } = await body(req);
        if (/^[\w.]{1,40}$/.test(typ)) res.kzWas = typ;
        return json(res, 200, { ok: true, ergebnis: ausfuehren(typ, daten, wer || 'ich') });
      }
      // kz.js im Netz-Modus: derselbe Befehl läuft hier mit den Server-Daten
      if (p === '/api/kz' && req.method === 'POST') {
        const { argv, wer } = await body(req);
        if (!Array.isArray(argv)) return json(res, 400, { fehler: 'argv fehlt' });
        res.kzWas = KZ_BEREICHE.includes(argv[0]) ? `kz ${argv[0]}` : 'kz'; // nur der Befehl, nie seine Texte
        const aus = [];
        try { kz(argv.map(String), (t) => aus.push(t), wer); } catch (e) { return json(res, 400, { fehler: e.message }); }
        return json(res, 200, { ausgabe: aus.join('\n') });
      }
      for (const r of zusatzRouten) {
        if (r.methode !== req.method) continue;
        const treffer = typeof r.pfad === 'string' ? (r.pfad === p ? [] : null) : p.match(r.pfad);
        if (treffer) return await r.fn({ req, res, url, treffer, json: (s, d) => json(res, s, d), body: (limit) => body(req, limit) });
      }
      return json(res, 404, { fehler: 'Unbekannte Route' });
    }
    // Freigabe-Links (server/teilen.js): ohne Login erreichbar, wer den geheimen Token kennt
    if (p.startsWith('/t/')) {
      res.setHeader('x-robots-tag', 'noindex, nofollow');
      if (/^\/t\/[\w-]{43}\/?$/.test(p)) { statisch(res, path.join(ROOT, 'web'), 'teilen.html'); return; }
      return await teilenAnfrage(req, res, p, url, (s, d) => json(res, s, d));
    }
    if (eingebauteAntwort(p, res)) return;
    if (await mcpAnfrage(req, res, p, url)) return; // Claude vom Handy (server/mcp.js), eigene Anmeldung
    if (p.startsWith('/kalender/')) return kalenderAnfrage(res, p, clientIp(req)); // iPhone-Abo, geheimer Link
    if (p.startsWith('/vendor/') && statisch(res, path.join(ROOT, 'vendor'), p.slice(8))) return;
    if (p.startsWith('/anhaenge/') && statisch(res, path.join(DATA, 'anhaenge'), p.slice(10), true)) return;
    if (statisch(res, path.join(ROOT, 'web'), p === '/' ? 'index.html' : p)) return;
    // Single-Page-App: unbekannte Pfade → index.html
    res.kzFehlt = p !== '/';
    statisch(res, path.join(ROOT, 'web'), 'index.html');
  } catch (e) {
    fehler = e;
    if (res.writableFinished || res.destroyed) notieren('FEHLER', `${req.method} ${p} (nach dem Ende): ${fehlerText(e)}`, 'http');
    if (!res.headersSent) json(res, e.status || 400, { fehler: e.message });
  }
});

server.on('upgrade', (req, socket, head) => {
  if (!HOSTS.test(req.headers.host || '')) return ablehnen(socket, 403);
  if (!URSPRUNG.test(req.headers.origin || '')) return ablehnen(socket, 403);
  if (modulGesperrt(req.url)) return ablehnen(socket, 404);
  if (LOGIN) {
    req.sitzung = anmeldung(req);
    if (!req.sitzung) return ablehnen(socket, 401);
  }
  let url;
  try { url = new URL(req.url, `http://${req.headers.host}`); } catch { return ablehnen(socket, 400); }
  if (url.pathname === '/api/terminal/ws') return terminalWs(req, socket, head, url);
  if (url.pathname !== '/api/rdp/tunnel') return ablehnen(socket, 404);
  tunnel(req, socket, head, url);
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') { console.log(`Port ${PORT} ist belegt – die Chico Signalbox läuft schon.`); process.exit(0); }
  throw e;
});

// Node bricht sonst jede Anfrage nach 5 Minuten ab, große Uploads brauchen länger (Kopfzeilen bleiben bei 60 s).
// Für alles andere gilt weiter 5 Minuten, siehe `langeErlaubt` oben.
server.requestTimeout = 6 * 60 * 60 * 1000;
server.listen(PORT, '127.0.0.1', () => {
  beobachten();
  console.log(`Chico Signalbox läuft auf http://localhost:${server.address().port}${HOST ? ` für https://${HOST} (mit Login)` : LOGIN ? ' (mit Login)' : ''}  (Daten: ${DATA})`);
  const hinweis = einrichtungsHinweis(server.address().port);
  if (hinweis) console.log(hinweis);
});

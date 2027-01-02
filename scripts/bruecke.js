#!/usr/bin/env node
// PC-Brücke: verbindet den PC mit der Chico Signalbox auf dem VPS.
//  1. führt PC-Aufträge vom VPS aus (Ordner/VS Code/Terminal/Claude/Obsidian öffnen, Ordner wählen, Git)
//  2. lädt jede Minute die Token-Zahlen hoch (Claude, Codex, Antigravity, rtk), wenn sich etwas geändert hat
//  3. nimmt die Zwischenablage vom Wächter (scripts/zwischenablage.ps1) auf 127.0.0.1:4321 an und schickt sie weiter
// Einstellungen in .env im Repo: KZ_SERVER=https://kz.example.com und KZ_SCHLUESSEL=<API-Schlüssel>
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { rdpTunnelStarten } from './rdp-tunnel.js';
import { sammeln } from '../server/laeufe-scan.js';

try { process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url))); } catch {}
process.env.KZ_KEIN_SCAN = '1'; // die Brücke scannt selbst im eigenen Takt
process.env.KZ_HOST = ''; // PC-Funktionen laufen hier immer lokal (auch wenn config.json eine Domain nennt)

const { PC_FUNKTIONEN } = await import('../server/pc-funktionen.js');
const { pcPaket } = await import('../server/tokens/index.js');
const { siehtGeheimAus } = await import('../server/aktionen.js');
const { sichern, ZIEL } = await import('./drive-sicherung.js');
const { modulAn } = await import('../server/konfig.js');
const { logStarten, notieren, fehlerText } = await import('../server/fehlerlog.js');
logStarten('bruecke'); // cache/logs/bruecke.log

const SERVER = (process.env.KZ_SERVER || '').replace(/\/+$/, '');
const SCHLUESSEL = process.env.KZ_SCHLUESSEL || '';
const PORT = Number(process.env.KZ_PORT || 4321);
const GERAET = os.hostname(); // hält die Zahlen mehrerer Rechner auseinander
if (!SERVER || !SCHLUESSEL) { console.error('KZ_SERVER und KZ_SCHLUESSEL fehlen in .env'); process.exit(1); }

const kopf = { authorization: `Bearer ${SCHLUESSEL}` };
const log = (t) => console.log(`${new Date().toLocaleString('de-DE')}  ${t}`);
const schlaf = (ms) => new Promise((r) => setTimeout(r, ms));
const status = { verbunden: false, seit: null, tokens: null, zwischenablage: 0, fehler: null };
const rdpStoppen = rdpTunnelStarten(status, log);
process.once('exit', rdpStoppen);
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => { rdpStoppen(); process.exit(0); });

async function api(pfad, body) {
  const seit = Date.now();
  const r = await fetch(SERVER + pfad, body === undefined
    ? { headers: kopf }
    : { method: 'POST', headers: { ...kopf, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (pfad !== '/api/bruecke/lebt') notieren(r.ok ? 'debug' : 'warn', `${body === undefined ? 'GET' : 'POST'} ${pfad.split('?')[0]} ${r.status} ${Date.now() - seit}ms`, 'http');
  if (!r.ok) throw Object.assign(new Error(j.fehler || `HTTP ${r.status}`), { status: r.status });
  return j;
}

// --- 1. Aufträge vom VPS (Server-Sent Events) ---
async function auftrag({ id, typ, daten }) {
  log(`Auftrag: ${typ}`);
  const seit = Date.now();
  try {
    const f = PC_FUNKTIONEN[typ];
    if (!f) throw new Error(`Unbekannter Auftrag: ${typ}`);
    await api('/api/bruecke/antwort', { id, ergebnis: await f(daten || {}) });
    notieren('info', `Auftrag ${typ} fertig ${Date.now() - seit}ms`, 'auftrag');
  } catch (e) {
    notieren('FEHLER', `Auftrag ${typ}: ${fehlerText(e)}`, 'auftrag');
    await api('/api/bruecke/antwort', { id, fehler: e.message, status: e.status }).catch(() => {});
  }
}

async function verbinden() {
  let warte = 1000;
  for (;;) {
    const ab = new AbortController();
    let wachhund;
    let herz;
    const fuettern = () => { clearTimeout(wachhund); wachhund = setTimeout(() => ab.abort(), 70000); }; // Server pingt alle 25 s
    try {
      fuettern();
      const r = await fetch(`${SERVER}/api/bruecke/verbinden?geraet=${encodeURIComponent(GERAET)}&system=${process.platform}`, { headers: kopf, signal: ab.signal });
      if (!r.ok) throw new Error(r.status === 401 ? 'API-Schlüssel ungültig (401)' : `HTTP ${r.status}`);
      Object.assign(status, { verbunden: true, seit: new Date().toISOString(), fehler: null });
      log(`Verbunden mit ${SERVER}`);
      herz = setInterval(() => api('/api/bruecke/lebt', { geraet: GERAET }).catch(() => {}), 5000); // Herzschlag, siehe server/pc.js
      warte = 1000;
      let puffer = '';
      for await (const teil of r.body.pipeThrough(new TextDecoderStream())) {
        fuettern();
        puffer += teil;
        for (let i; (i = puffer.indexOf('\n\n')) >= 0;) {
          const block = puffer.slice(0, i);
          puffer = puffer.slice(i + 2);
          const daten = /^data: (.*)$/m.exec(block)?.[1];
          if (/^event: auftrag$/m.test(block) && daten) auftrag(JSON.parse(daten));
        }
      }
      log('Verbindung vom Server beendet');
    } catch (e) {
      status.fehler = e.name === 'AbortError' ? 'Verbindung eingeschlafen' : e.message;
      log(`Keine Verbindung: ${status.fehler}`);
    } finally { clearTimeout(wachhund); clearInterval(herz); }
    status.verbunden = false;
    await schlaf(warte);
    warte = Math.min(warte * 2, 30000);
  }
}

// --- 2. Tokens hochladen ---
let letzteSignatur = '';
let letzterUpload = 0;
async function tokensHochladen() {
  const [ein, pr] = await Promise.all([api('/api/daten/einstellungen'), api('/api/daten/projekte')]);
  zwEin = ein.daten.zwischenablage;
  const paket = await pcPaket(ein.daten.pfade, pr.daten.projekte);
  const signatur = crypto.createHash('sha256').update(JSON.stringify([paket.zeilen, paket.rtk])).digest('hex');
  if (signatur === letzteSignatur && Date.now() - letzterUpload < 10 * 60 * 1000) return;
  const r = await api('/api/bruecke/tokens', { ...paket, geraet: GERAET });
  letzteSignatur = signatur;
  letzterUpload = Date.now();
  status.tokens = new Date().toISOString();
  log(`Tokens hochgeladen (${r.zeilen} Zeilen)`);
}
async function tokensSchleife() {
  for (;;) {
    try { await tokensHochladen(); } catch (e) { log(`Tokens nicht hochgeladen: ${e.message}`); }
    await schlaf(60000);
  }
}

// --- 3. Zwischenablage weiterleiten (Warteschlange, falls der VPS kurz weg ist) ---
// Schon hier filtern (mit den zuletzt geladenen Einstellungen), damit bei VPS-Ausfall nichts Pausiertes,
// Ausgeschlossenes oder Geheimes in der Warteschlange landet und später doch gespeichert wird
let zwEin = null;
function zwErlaubt(e) {
  if (e.text && siehtGeheimAus(e.text)) return false;
  if (!zwEin) return true;
  if (!zwEin.aktiv) return false;
  return !(e.app && (zwEin.ausgeschlosseneApps || []).some((a) => a.toLowerCase() === String(e.app).toLowerCase()));
}
const warteschlange = [];
let sendet = false;
async function zwSenden(eintrag) {
  if (eintrag && zwErlaubt(eintrag)) { warteschlange.push(eintrag); if (warteschlange.length > 100) warteschlange.shift(); }
  if (sendet) return;
  sendet = true;
  try {
    while (warteschlange.length) {
      try { await api('/api/zwischenablage', warteschlange[0]); status.zwischenablage++; } catch (e) {
        if (!e.status || e.status >= 500) return; // VPS weg → später noch einmal
        log(`Zwischenablage abgelehnt: ${e.message}`);
      }
      warteschlange.shift();
    }
  } finally { sendet = false; }
}
setInterval(() => zwSenden(), 60000).unref();

http.createServer(async (req, res) => {
  const lokal = /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '');
  if (lokal && req.method === 'GET' && req.url === '/status') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ bruecke: true, server: SERVER, warteschlange: warteschlange.length, ...status }));
  }
  // nur der Wächter (kein Browser: der schickt immer Origin)
  if (lokal && !req.headers.origin && req.method === 'POST' && req.url === '/api/zwischenablage') {
    const teile = [];
    let n = 0;
    for await (const c of req) { if ((n += c.length) > 30 * 1024 * 1024) { res.writeHead(413); return res.end(); } teile.push(c); }
    try { zwSenden(JSON.parse(Buffer.concat(teile).toString('utf8'))); } catch {}
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end('{"ok":true}');
  }
  res.writeHead(404);
  res.end();
}).on('error', (e) => log(`Port ${PORT} nicht frei (${e.code}) – Zwischenablage wird nicht weitergeleitet`))
  .listen(PORT, '127.0.0.1', () => log(`Zwischenablage-Annahme auf 127.0.0.1:${PORT}`));

// --- 4. Einmal am Tag Projekte und Vault auf Google Drive sichern (scripts/drive-sicherung.js) ---
const STAND = fileURLToPath(new URL('../cache/drive-sicherung.json', import.meta.url));
const heute = () => new Date().toLocaleDateString('sv-SE');
async function sicherungSchleife() {
  if (!modulAn('driveSicherung') || !ZIEL) return;
  await schlaf(5 * 60 * 1000); // nicht gleich beim Start, der PC soll erst hochfahren
  for (;;) {
    let stand = {};
    try { stand = JSON.parse(fs.readFileSync(STAND, 'utf8')); } catch {}
    // „tag“ = letzter vollständig erfolgreicher Tag. Fehler → stündlich neu versuchen, aber nur einmal am Tag melden
    if (stand.tag !== heute()) {
      log(`Sicherung nach ${ZIEL} startet`);
      let fehler;
      try {
        const r = await sichern(log);
        log(`Sicherung fertig: ${r.projekte} Projekte, ${r.bundles} Git-Bundles, ${r.sekunden} s, ${r.fehler.length} Fehler`);
        if (r.fehler.length) fehler = r.fehler.slice(0, 2).join(' · ');
        else {
          stand = { ...stand, tag: heute(), ergebnis: r };
          await api('/api/aktion', { typ: 'verlauf.neu', daten: { text: `Sicherung auf Google Drive: ${r.projekte} Projekte, ${r.bundles} Git-Bundles` }, wer: 'claude' }).catch(() => {});
        }
      } catch (e) { fehler = e.message; log(`Sicherung fehlgeschlagen: ${e.message}`); }
      if (fehler && stand.gemeldet !== heute()) {
        await api('/api/aktion', { typ: 'meldung.neu', daten: { titel: 'Sicherung auf Google Drive hat nicht geklappt', text: `${fehler} (neuer Versuch in einer Stunde)` }, wer: 'claude' }).catch(() => {});
        stand.gemeldet = heute();
      }
      try { fs.mkdirSync(path.dirname(STAND), { recursive: true }); fs.writeFileSync(STAND, JSON.stringify(stand)); } catch {}
    }
    await schlaf(60 * 60 * 1000);
  }
}

verbinden();
tokensSchleife();
async function laeufeSchleife() {
  let vorher = [];
  for (;;) {
    try {
      const ein = await api('/api/daten/einstellungen');
      const paket = await sammeln(ein.daten.laeufe, vorher);
      vorher = paket.laeufe;
      await api('/api/bruecke/laeufe', { ...paket, geraet: GERAET });
      status.laeufe = paket.stand;
    } catch (e) { log(`Lauf-Monitor: Scan oder Upload fehlgeschlagen: ${e.message}`); }
    await schlaf(15000);
  }
}
laeufeSchleife();
if (process.platform === 'win32' && !process.env.KZ_KEINE_SICHERUNG) sicherungSchleife();

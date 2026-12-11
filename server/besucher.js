// Besucher: wer deine Seiten öffnet. Caddy schickt jede Anfrage als eine JSON-Zeile per UDP an 127.0.0.1
// (scripts/vps-besucher-einrichten.sh), hier werden daraus Seitenaufrufe mit IP, Land, Anbieter und Gerät.
// IP-Adressen sind personenbezogen: nach 30 Tagen weg, nie in Sicherungen, nie an fremde Dienste (Länder aus eigenen Dateien).
import dgram from 'node:dgram';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { DATA } from './store.js';
import { route } from './router.js';

const TAGE = 30, MAX = 20000;
const datei = () => path.join(DATA, 'besucher.json');
let eintraege = null, neu = false;

const kurz = (s, n = 160) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, n);

// --- User-Agent grob einordnen ---
const BOT = /bot\b|bot\/|crawl|spider|slurp|scan|curl|wget|python|go-http|java\/|okhttp|headless|facebookexternalhit|preview|monitor|zgrab|masscan|nmap|censys|expanse/i;
export function geraetAus(ua) {
  const erster = (liste) => liste.find(([, m]) => m.test(ua))?.[0] || 'Unbekannt';
  const zahl = (m) => (ua.match(m)?.[1] || '').replaceAll('_', '.');
  return {
    // Fassungen, soweit der Browser sie nennt (Windows 10 und 11 sehen gleich aus, deshalb dort keine)
    version: zahl(/(?:Edg|EdgA|EdgiOS|OPR|SamsungBrowser|Firefox|FxiOS|CriOS|Chrome|Version)\/(\d+(?:\.\d+)?)/),
    systemVersion: zahl(/(?:iPhone OS|CPU OS|Android|Mac OS X) (\d+(?:[._]\d+)?)/),
    browser: erster([['Edge', /Edg(e|A|iOS)?\//], ['Opera', /OPR\//], ['Samsung Internet', /SamsungBrowser/], ['Firefox', /Firefox|FxiOS/], ['Chrome', /Chrome|CriOS/], ['Safari', /Safari/]]),
    system: erster([['iOS', /iPhone|iPad|iPod/], ['Android', /Android/], ['Windows', /Windows/], ['macOS', /Mac OS X/], ['Linux', /Linux|X11/]]),
    geraet: /iPad|Tablet|Android(?!.*Mobile)/.test(ua) ? 'Tablet' : /Mobi|iPhone|iPod/.test(ua) ? 'Handy' : 'Computer',
    bot: !ua || BOT.test(ua) || !/^Mozilla\//.test(ua),
  };
}

// --- Land und Anbieter aus DB-IP Lite (CSV.gz in data/geoip/, siehe scripts/geoip-laden.sh) ---
const zahl4 = (ip) => ip.split('.').reduce((n, t) => n * 256 + Number(t), 0);
// von IPv6 reichen die oberen 64 Bit: kleinere Netze werden nicht vergeben
export function zahl6(ip) {
  const [vorn, hinten] = ip.split('%')[0].split('::');
  const teile = (s) => (s ? s.split(':') : []);
  const a = teile(vorn), b = teile(hinten);
  const alle = hinten === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return BigInt('0x' + alle.slice(0, 4).map((t) => (t || '0').padStart(4, '0')).join(''));
}
const tabellen = {};

async function tabelleLaden(name, wertSpalte) {
  const quelle = path.join(DATA, 'geoip', `${name}.csv.gz`);
  if (!fs.existsSync(quelle)) return null;
  const v4 = { von: [], bis: [], wert: [] }, v6 = { von: [], bis: [], wert: [] };
  const gleiche = new Map(); // dieselben Namen nur einmal im Speicher
  for await (const zeile of readline.createInterface({ input: fs.createReadStream(quelle).pipe(zlib.createGunzip()), crlfDelay: Infinity })) {
    const f = zeile.match(/("(?:[^"]|"")*"|[^,]*)(,|$)/g)?.map((x) => x.replace(/,$/, '').replace(/^"|"$/g, '').replaceAll('""', '"'));
    if (!f || !net.isIP(f[0])) continue;
    const t = net.isIPv4(f[0]) ? v4 : v6, zahl = t === v4 ? zahl4 : zahl6;
    const w = f[wertSpalte] || '';
    if (!gleiche.has(w)) gleiche.set(w, w);
    t.von.push(zahl(f[0])); t.bis.push(zahl(f[1])); t.wert.push(gleiche.get(w));
  }
  return { v4, v6 };
}

export async function geoLaden() {
  // „country“: von,bis,Land · „asn“: von,bis,Nummer,Name
  tabellen.land = await tabelleLaden('country', 2);
  tabellen.anbieter = await tabelleLaden('asn', 3);
}

function nachschlagen(tabelle, ip) {
  const echt = ip.replace(/^::ffff:/, '');
  const art = net.isIP(echt);
  if (!tabelle || !art) return '';
  const t = art === 4 ? tabelle.v4 : tabelle.v6, n = art === 4 ? zahl4(echt) : zahl6(echt);
  let a = 0, b = t.von.length - 1, i = -1;
  while (a <= b) { const m = (a + b) >> 1; if (t.von[m] <= n) { i = m; a = m + 1; } else b = m - 1; }
  return i >= 0 && n <= t.bis[i] ? t.wert[i] : '';
}

// --- Stadt aus DB-IP City Lite: 7,5 Mio. Zeilen, zu groß für den Speicher. Einmal in zwei Dateien mit festen
// Satzlängen umwandeln (ortBauen), darin wird dann direkt auf der Platte binär gesucht. ---
// IPv4: von u32, bis u32, Breite i16, Länge i16 (je Grad × 100), Ortsnummer u32 · IPv6 dasselbe mit u64 (obere Hälfte)
const SATZ = { 4: 16, 6: 24 };
const geoOrdner = () => path.join(DATA, 'geoip');
const felder = (z) => z.match(/("(?:[^"]|"")*"|[^,]*)(,|$)/g)?.map((x) => x.replace(/,$/, '').replace(/^"|"$/g, '').replaceAll('""', '"'));

export async function ortBauen() {
  const orte = [''], nummer = new Map();
  const aus = Object.fromEntries([4, 6].map((v) => [v, { fd: fs.openSync(path.join(geoOrdner(), `ort${v}.neu`), 'w'), puffer: Buffer.alloc(SATZ[v] * 4096), n: 0 }]));
  const leeren = (a, v) => { fs.writeSync(a.fd, a.puffer, 0, a.n * SATZ[v]); a.n = 0; };
  // von,bis,Kontinent,Land,Region,Stadt,Breite,Länge
  for await (const z of readline.createInterface({ input: fs.createReadStream(path.join(geoOrdner(), 'city.csv.gz')).pipe(zlib.createGunzip()), crlfDelay: Infinity })) {
    const f = felder(z);
    if (!f || f[3] === 'ZZ') continue;
    const v = net.isIP(f[0]);
    if (!v) continue;
    const name = `${f[5]}|${f[4]}`;
    let nr = nummer.get(name);
    if (nr === undefined) { nr = orte.push(name) - 1; nummer.set(name, nr); }
    const a = aus[v], p = a.n * SATZ[v];
    if (v === 4) { a.puffer.writeUInt32BE(zahl4(f[0]), p); a.puffer.writeUInt32BE(zahl4(f[1]), p + 4); }
    else { a.puffer.writeBigUInt64BE(zahl6(f[0]), p); a.puffer.writeBigUInt64BE(zahl6(f[1]), p + 8); }
    const q = p + SATZ[v] - 8;
    a.puffer.writeInt16BE(Math.round(Number(f[6]) * 100), q); a.puffer.writeInt16BE(Math.round(Number(f[7]) * 100), q + 2);
    a.puffer.writeUInt32BE(nr, q + 4);
    if (++a.n === 4096) leeren(a, v);
  }
  fs.writeFileSync(path.join(geoOrdner(), 'orte.json'), JSON.stringify(orte));
  for (const v of [4, 6]) { leeren(aus[v], v); fs.closeSync(aus[v].fd); fs.renameSync(path.join(geoOrdner(), `ort${v}.neu`), path.join(geoOrdner(), `ort${v}.bin`)); }
}

let orte = null;
const offen = {};
export function ortVon(ip) {
  const echt = ip.replace(/^::ffff:/, ''), v = net.isIP(echt);
  const leer = { ort: '', region: '', lat: null, lon: null };
  if (!v) return leer;
  try {
    orte ||= JSON.parse(fs.readFileSync(path.join(geoOrdner(), 'orte.json'), 'utf8'));
    offen[v] ||= { fd: fs.openSync(path.join(geoOrdner(), `ort${v}.bin`), 'r'), puffer: Buffer.alloc(SATZ[v]) };
  } catch { return null; } // noch nicht eingerichtet
  const { fd, puffer } = offen[v], n = v === 4 ? zahl4(echt) : zahl6(echt);
  const lesen = (i) => fs.readSync(fd, puffer, 0, SATZ[v], i * SATZ[v]);
  const von = () => (v === 4 ? puffer.readUInt32BE(0) : puffer.readBigUInt64BE(0));
  let a = 0, b = fs.fstatSync(fd).size / SATZ[v] - 1, i = -1;
  while (a <= b) { const m = (a + b) >> 1; lesen(m); if (von() <= n) { i = m; a = m + 1; } else b = m - 1; }
  if (i < 0) return leer;
  lesen(i);
  if (n > (v === 4 ? puffer.readUInt32BE(4) : puffer.readBigUInt64BE(8))) return leer;
  const q = SATZ[v] - 8;
  const [ort = '', region = ''] = (orte[puffer.readUInt32BE(q + 4)] || '').split('|');
  return { ort: kurz(ort, 60), region: kurz(region, 60), lat: puffer.readInt16BE(q) / 100, lon: puffer.readInt16BE(q + 2) / 100 };
}

// --- Aufrufe ---
function laden() {
  if (eintraege) return eintraege;
  try { eintraege = JSON.parse(fs.readFileSync(datei(), 'utf8')).eintraege; } catch { eintraege = []; }
  return eintraege;
}

export function speichern(zeit = Date.now()) {
  const alle = laden();
  const grenze = new Date(zeit - TAGE * 86400000).toISOString();
  const ersteJunge = alle.findIndex((e) => e.zeit >= grenze);
  const weg = Math.max(ersteJunge < 0 ? alle.length : ersteJunge, alle.length - MAX);
  if (weg > 0) { alle.splice(0, weg); neu = true; }
  if (!neu) return;
  fs.writeFileSync(`${datei()}.tmp`, JSON.stringify({ version: 1, eintraege: alle }), { mode: 0o600 });
  fs.renameSync(`${datei()}.tmp`, datei());
  neu = false;
}

// Eine Zeile aus Caddys Zugriffsprotokoll. Gezählt werden nur aufgerufene Seiten, nicht jede Datei dahinter.
export function zeile(text, zeit = Date.now()) {
  let z;
  try { z = JSON.parse(text); } catch { return null; }
  const q = z?.request;
  if (!q || q.method !== 'GET' || !(z.status < 400)) return null;
  const roh = String(q.uri || '').split('?')[0];
  // Geheim-Links: /h/ (Sprachbefehl) gar nicht, Freigaben ohne Token
  if (/^\/(h\/|api\/|assets\/|vendor\/)/.test(roh) || /^\/t\/[^/]+\//.test(roh)) return null;
  const pfad = kurz(roh.replace(/^\/t\/.*/, '/t/…'), 120);
  if (!/(\/|\.html|\/[^./]*)$/.test(pfad)) return null;
  const kopf = (name) => String(q.headers?.[name]?.[0] || '');
  const ip = kurz(q.client_ip || q.remote_ip, 45);
  if (!ip || /^(::ffff:)?127\.|^::1$/.test(ip)) return null;
  const ua = kopf('User-Agent');
  let von = '';
  try { von = new URL(kopf('Referer')).hostname; } catch {}
  const seite = kurz(q.host, 60).toLowerCase().replace(/:\d+$/, '');
  if (von === seite) von = '';
  const dnt = [kopf('Dnt') === '1' && 'Do Not Track', kopf('Sec-Gpc') === '1' && 'GPC'].filter(Boolean).join(', ');
  const e = {
    ...ortVon(ip), sprachen: kurz(kopf('Accept-Language'), 80), protokoll: kurz(q.proto, 10), signale: dnt,
    zeit: new Date(zeit).toISOString(), seite, pfad, ip,
    land: nachschlagen(tabellen.land, ip), anbieter: kurz(nachschlagen(tabellen.anbieter, ip), 80),
    ...geraetAus(ua), sprache: kurz(kopf('Accept-Language').split(/[,;]/)[0], 12), von: kurz(von, 80), agent: kurz(ua),
  };
  laden().push(e);
  neu = true;
  return e;
}

const person = (e) => `${e.ip}|${e.agent}`;
const zaehlen = (liste, feld) => {
  const n = new Map();
  for (const e of liste) if (e[feld]) n.set(e[feld], (n.get(e[feld]) || new Set()).add(person(e)));
  return [...n].map(([name, p]) => ({ name, n: p.size })).sort((a, b) => b.n - a.n).slice(0, 10);
};

// Alle Aufrufe einer Person zu einem Besucher zusammenfassen, mit ihrem Weg durch die Seiten
function personen(liste, zeit) {
  const n = new Map();
  for (const e of liste) {
    const k = person(e);
    let p = n.get(k);
    if (!p) n.set(k, (p = { ...e, erste: e.zeit, von: e.von, aufrufe: 0, weg: [] }));
    else Object.assign(p, e, { erste: p.erste, von: p.von || e.von, aufrufe: p.aufrufe, weg: p.weg });
    p.aufrufe++;
    p.weg.push({ zeit: e.zeit, seite: e.seite, pfad: e.pfad });
  }
  return [...n.values()].map((p) => ({ ...p, weg: p.weg.slice(-30), jetzt: zeit - Date.parse(p.zeit) < 5 * 60000 }))
    .sort((a, b) => b.zeit.localeCompare(a.zeit));
}

// Punkte für die Weltkarte: ein Punkt je Ort
function punkte(besucher) {
  const n = new Map();
  for (const b of besucher) {
    if (b.lat == null) continue;
    const k = `${b.lat},${b.lon}`;
    const p = n.get(k) || { lat: b.lat, lon: b.lon, ort: b.ort, land: b.land, personen: 0, jetzt: 0 };
    p.personen++;
    if (b.jetzt) p.jetzt++;
    n.set(k, p);
  }
  return [...n.values()];
}

export function auswertung({ seite = '', bots = false } = {}, zeit = Date.now()) {
  // ältere Aufrufe ohne Ort nachträglich einordnen, sobald die Städtedateien da sind
  for (const e of laden()) if (e.lat === undefined) { const o = ortVon(e.ip); if (o) { Object.assign(e, o); neu = true; } }
  const alle = laden().filter((e) => (bots || !e.bot) && (!seite || e.seite === seite));
  const seit = (ms) => alle.filter((e) => Date.parse(e.zeit) >= zeit - ms);
  const heute = new Date(zeit).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  const zahlen = (l) => ({ aufrufe: l.length, personen: new Set(l.map(person)).size });
  const monat = seit(TAGE * 86400000);
  const besucher = personen(monat, zeit);
  return {
    jetzt: besucher.filter((b) => b.jetzt).length,
    punkte: punkte(besucher),
    besucher: besucher.slice(0, 200),
    heute: zahlen(monat.filter((e) => new Date(e.zeit).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }) === heute)),
    woche: zahlen(seit(7 * 86400000)),
    monat: zahlen(monat),
    seiten: [...new Set(laden().map((e) => e.seite))].sort(),
    top: Object.fromEntries(['land', 'ort', 'pfad', 'von', 'anbieter', 'geraet', 'system', 'browser', 'sprache'].map((f) => [f, zaehlen(monat, f)])),
    laender: !!tabellen.land,
    staedte: fs.existsSync(path.join(geoOrdner(), 'orte.json')),
  };
}

export function besucherStarten(port = Number(process.env.KZ_BESUCHER_PORT || 4323)) {
  geoLaden().catch((e) => console.error('Besucher (Länderdaten):', e.message));
  const s = dgram.createSocket('udp4');
  s.on('message', (m) => { try { zeile(m.toString('utf8')); } catch (e) { console.error('Besucher:', e.message); } });
  s.on('error', (e) => console.error('Besucher:', e.message));
  s.bind(port, '127.0.0.1');
  s.unref();
  setInterval(() => { try { speichern(); } catch (e) { console.error('Besucher:', e.message); } }, 10000).unref();
  process.once('exit', () => { try { speichern(); } catch {} });
  return s;
}

// Nie mit API-Schlüssel: fremde IP-Adressen gehen die PC-Brücke und die KIs nichts an
route('GET', '/api/besucher', ({ req, url, json }) => {
  if (req.sitzung?.art === 'schluessel') return json(403, { fehler: 'Das geht nur mit Browser- oder App-Anmeldung.' });
  return json(200, auswertung({ seite: url.searchParams.get('seite') || '', bots: url.searchParams.get('bots') === '1' }));
});

// scripts/geoip-laden.sh: aus city.csv.gz die Suchdateien bauen
if (process.argv[2] === 'ort-bauen' && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await ortBauen();

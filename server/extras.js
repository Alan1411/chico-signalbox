// Kalender-Abo, Websites-Wächter, Server-Ampel und 3D-Drucker (Seiten „Server“ und „Drucker“)
import crypto from 'node:crypto';
import dns from 'node:dns';
import fs from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { route } from './router.js';
import { DATA, ROOT, lesen } from './store.js';
import { amPc, brueckeStatus } from './pc.js';
import { PC_FUNKTIONEN } from './pc-funktionen.js';
import { braucheEntsperrt } from './tresor.js';
import { melden } from './meldungen.js';
import { naechsterTermin } from '../web/fristen-modell.js';

const liesJson = (name, sonst) => {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, name), 'utf8')); } catch { return sonst; }
};
const schreibJson = (name, daten) => {
  fs.mkdirSync(DATA, { recursive: true });
  const ziel = path.join(DATA, name);
  fs.writeFileSync(`${ziel}.tmp`, JSON.stringify(daten, null, 1));
  fs.renameSync(`${ziel}.tmp`, ziel);
};
const ohneSchluessel = (req, json) => (req.sitzung?.art === 'schluessel' ? (json(403, { fehler: 'Nur mit Browser- oder App-Anmeldung' }), true) : false);

// ---------- Kalender-Abo ----------

// „2027-01-18T11:00“ ist deutsche Ortszeit → UTC
function berlinNachUtc(lokal) {
  const soll = Date.parse(`${lokal}:00Z`);
  const t = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'medium' }).format(soll);
  return new Date(soll - (Date.parse(`${t.replace(' ', 'T')}Z`) - soll));
}
const stempel = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const tag = (iso, plus = 0) => new Date(Date.parse(`${iso}T00:00:00Z`) + plus * 864e5).toISOString().slice(0, 10).replaceAll('-', '');
const icsText = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n|\r/g, '\\n');
// Zeilen höchstens 75 Bytes, Fortsetzung mit Leerzeichen
function falten(zeile) {
  const aus = [''];
  for (const z of zeile) {
    if (Buffer.byteLength(aus.at(-1) + z) > 73) aus.push(' ');
    aus[aus.length - 1] += z;
  }
  return aus.join('\r\n');
}

export function ics({ bewerbungen = [], fristen = [], projekte = [] }, jetzt = new Date()) {
  const heute = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(jetzt);
  const z = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Signalbox//DE', 'X-WR-CALNAME:Signalbox', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H'];
  const termin = (uid, titel, wann) => {
    z.push('BEGIN:VEVENT', `UID:${uid}@signalbox`, `DTSTAMP:${stempel(jetzt)}`, `SUMMARY:${icsText(titel)}`);
    if (wann.length > 10) {
      const von = berlinNachUtc(wann.slice(0, 16));
      z.push(`DTSTART:${stempel(von)}`, `DTEND:${stempel(new Date(+von + 3600e3))}`);
    } else z.push(`DTSTART;VALUE=DATE:${tag(wann)}`, `DTEND;VALUE=DATE:${tag(wann, 1)}`);
    z.push('END:VEVENT');
  };
  for (const b of bewerbungen) if (b.termin && !['Absage', 'Zurückgezogen'].includes(b.status)) termin(b.id, `Gespräch: ${b.firma}`, b.termin);
  for (const f of fristen) if (!f.fertig && f.datum) termin(f.id, `Frist: ${f.name}`, naechsterTermin(f, heute) || f.datum);
  for (const p of projekte) if (!p.archiviert) for (const a of p.aufgaben || []) if (!a.fertig && a.faellig) termin(a.id, `${a.text} (${p.name})`, a.faellig);
  z.push('END:VCALENDAR');
  return z.map(falten).join('\r\n') + '\r\n';
}

const fehlversuche = new Map(); // IP → { n, seit }
export function kalenderAnfrage(res, p, ip) {
  const f = fehlversuche.get(ip);
  if (f && Date.now() - f.seit > 600e3) fehlversuche.delete(ip);
  if (fehlversuche.get(ip)?.n >= 30) { res.writeHead(429); return res.end(); }
  const soll = liesJson('kalender.json', {}).token;
  const ist = p.match(/^\/kalender\/([\w-]{43})\.ics$/)?.[1];
  if (!soll || !ist || !crypto.timingSafeEqual(Buffer.from(ist), Buffer.from(soll))) {
    if (fehlversuche.size > 1000) fehlversuche.clear();
    const e = fehlversuche.get(ip) || { n: 0, seit: Date.now() };
    e.n++;
    fehlversuche.set(ip, e);
    res.writeHead(404);
    return res.end();
  }
  res.writeHead(200, { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' });
  res.end(ics({ bewerbungen: lesen('bewerbungen').daten.eintraege, fristen: lesen('fristen').daten.eintraege, projekte: lesen('projekte').daten.projekte }));
}

route('GET', '/api/kalender', ({ req, json }) => {
  if (braucheEntsperrt(req, json)) return;
  json(200, { token: liesJson('kalender.json', {}).token || null });
});
route('POST', '/api/kalender', async ({ req, body, json }) => {
  if (braucheEntsperrt(req, json)) return;
  const { an } = await body();
  const token = an ? crypto.randomBytes(32).toString('base64url') : null;
  schreibJson('kalender.json', { token });
  melden({ titel: an ? 'Kalender-Abo eingeschaltet' : 'Kalender-Abo ausgeschaltet', text: req.sitzung?.name || 'Browser' });
  json(200, { token });
});

// ---------- Websites-Wächter ----------

const VORGABEN = ['https://chicoweb.de', 'https://kz.chicoweb.de', 'https://chico-signalbox.cc'];
const websites = () => liesJson('websites.json', { urls: [...VORGABEN], stand: {} });

const privat = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3]]) privat.addSubnet(a, n);
for (const [a, n] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) privat.addSubnet(a, n, 'ipv6');
export const istPrivat = (ip) => privat.check(ip, net.isIPv6(ip) ? 'ipv6' : 'ipv4');

export function urlPruefen(text) {
  let u;
  try { u = new URL(String(text).trim()); } catch { throw new Error('Keine gültige Adresse'); }
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (u.protocol !== 'https:' || u.username || u.password) throw new Error('Nur https-Adressen ohne Zugangsdaten');
  if (net.isIP(host) || !host.includes('.') || /\.(local|localhost|internal|lan)$/i.test(host)) throw new Error('Keine lokalen Adressen oder IPs');
  return u.origin + (u.pathname === '/' ? '' : u.pathname);
}

// Prüft beim Verbinden selbst, wohin der Name zeigt (auch gegen DNS-Tricks); Weiterleitungen werden nicht verfolgt
const nurOeffentlich = (host, opt, fertig) => dns.lookup(host, { ...opt, all: true }, (e, liste) => {
  if (e) return fertig(e);
  if (liste.some((a) => istPrivat(a.address))) return fertig(new Error('Adresse zeigt ins private Netz'));
  return opt.all ? fertig(null, liste) : fertig(null, liste[0].address, liste[0].family);
});

export const abrufen = (url) => new Promise((ok) => {
  const r = https.get(url, { agent: false, lookup: nurOeffentlich, signal: AbortSignal.timeout(10000), headers: { 'user-agent': 'Signalbox-Waechter' } }, (res) => {
    const ablauf = Date.parse(res.socket.getPeerCertificate?.()?.valid_to) || null;
    res.destroy();
    ok({ ok: res.statusCode < 500, status: res.statusCode, ablauf });
  });
  r.on('error', (e) => ok({ ok: false, grund: e.code || e.message }));
});

export async function websitesPruefen(hole = abrufen, jetzt = Date.now()) {
  const ergebnisse = await Promise.all(websites().urls.map(async (url) => [url, await hole(url)]));
  const d = websites(); // neu lesen: die Liste kann sich inzwischen geändert haben
  for (const [url, r] of ergebnisse) {
    if (!d.urls.includes(url)) continue;
    const alt = d.stand[url] || {};
    const fehler = r.ok ? 0 : (alt.fehler || 0) + 1;
    const unten = r.ok ? false : fehler >= 2 || !!alt.unten;
    if (unten && !alt.unten) melden({ titel: 'Website nicht erreichbar', text: `${url} (${r.grund || r.status})`, art: 'angriff' });
    if (!unten && alt.unten) melden({ titel: 'Website wieder da', text: url });
    const ablauf = r.ablauf || alt.ablauf || null;
    if (ablauf && ablauf - jetzt < 14 * 864e5) melden({ titel: 'Zertifikat läuft ab', text: `${url} am ${new Date(ablauf).toLocaleDateString('de-DE')}`, art: 'limit', schluessel: `zert|${url}|${new Date(jetzt).toISOString().slice(0, 10)}` });
    d.stand[url] = { ok: r.ok, status: r.status || null, grund: r.grund || null, fehler, unten, ablauf, zeit: new Date(jetzt).toISOString() };
  }
  schreibJson('websites.json', d);
  return d;
}

route('GET', '/api/websites', ({ json }) => json(200, websites()));
route('POST', '/api/websites', async ({ req, body, json }) => {
  if (ohneSchluessel(req, json)) return;
  const { neu, weg, pruefen } = await body();
  const d = websites();
  if (neu) {
    const url = urlPruefen(neu);
    if (!d.urls.includes(url)) d.urls.push(url);
    if (d.urls.length > 20) return json(400, { fehler: 'Höchstens 20 Websites' });
  }
  if (weg) { d.urls = d.urls.filter((u) => u !== weg); delete d.stand[weg]; }
  schreibJson('websites.json', d);
  json(200, pruefen || neu ? await websitesPruefen() : d);
});

// ---------- Server-Ampel ----------

route('GET', '/api/server-status', async ({ json }) => {
  const platte = fs.statfsSync(ROOT);
  let sicherung = null;
  try {
    const o = path.join(ROOT, 'sicherungen');
    sicherung = Math.max(...fs.readdirSync(o).filter((f) => f.endsWith('.zip')).map((f) => fs.statSync(path.join(o, f)).mtimeMs));
    if (!Number.isFinite(sicherung)) sicherung = null;
  } catch {}
  let drive = null;
  try { drive = await amPc('sicherungStand', {}, 5000); } catch {}
  json(200, {
    platte: { frei: platte.bavail * platte.bsize, gesamt: platte.blocks * platte.bsize },
    ram: { frei: os.freemem(), gesamt: os.totalmem() },
    laufzeit: Math.round(os.uptime()), bruecke: brueckeStatus().verbunden, sicherung, drive,
  });
});

// ---------- 3D-Drucker (Moonraker) ----------
// Mit KZ_DRUCKER fragt der Server selbst (z. B. über Tailscale), sonst die PC-Brücke im Heimnetz
const druckerFragen = (auftrag, ms) => (process.env.KZ_DRUCKER ? PC_FUNKTIONEN.drucker(auftrag) : amPc('drucker', auftrag, ms));

route('GET', '/api/drucker', async ({ json }) => json(200, await druckerFragen({}, 8000)));
route('POST', '/api/drucker', async ({ req, body, json }) => {
  if (braucheEntsperrt(req, json)) return;
  const { aktion } = await body();
  if (!['pause', 'weiter', 'abbrechen'].includes(aktion)) return json(400, { fehler: 'Unbekannte Aktion' });
  json(200, await druckerFragen({ aktion }, 20000));
});

let druckVorher = null;
export function druckMelden(d) {
  const lief = druckVorher === 'printing' || druckVorher === 'paused';
  const text = { complete: 'Druck fertig', error: 'Druck mit Fehler abgebrochen', cancelled: 'Druck abgebrochen' }[d?.zustand];
  if (lief && text) melden({ titel: text, text: d.datei || '' });
  if (d?.zustand) druckVorher = d.zustand;
}

if (process.env.KZ_HOST && !process.env.KZ_KEIN_SCAN) {
  setInterval(() => websitesPruefen().catch((e) => console.error('Websites-Wächter:', e.message)), 10 * 60e3).unref();
  // Drucker aus, PC aus oder alte Brücke: still nichts tun
  setInterval(() => { if (process.env.KZ_DRUCKER || brueckeStatus().verbunden) druckerFragen({}, 8000).then(druckMelden).catch(() => {}); }, 60e3).unref();
}

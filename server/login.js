// Login für den Betrieb im Internet (KZ_HOST gesetzt): Passwort + 2FA (TOTP), Sitzungen und API-Schlüssel.
// Zugangsdaten liegen in data/zugang.json – nicht in DATEIEN, also nie über /api/daten oder /api/alles erreichbar.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA, id, jetzt, mitSperre, protokoll } from './store.js';
import { route, bus } from './router.js';
import { erkannt } from './waechter.js';
import { braucheEntsperrt, dauerhaftEntsperren, istDauerhaft } from './tresor.js';
import { erlaubt, abgelaufen } from './sicherheit.js';

// offene Verbindungen (z. B. PC-Brücke) widerrufener Sitzungen sollen sofort zu gehen
const widerrufen = (ids) => bus.dispatchEvent(Object.assign(new Event('widerrufen'), { ids }));

export const HOST = process.env.KZ_HOST || ''; // z. B. kz.example.com → Betrieb im Internet
export const OEFFENTLICH = !!HOST;
export const LOGIN = OEFFENTLICH || !!process.env.KZ_LOGIN; // lokal mit Anmeldung (config.json modus lokal): 2FA freiwillig
const DATEI = () => path.join(DATA, 'zugang.json');
const TAG = 24 * 60 * 60 * 1000;
const LAUFZEIT = { browser: 30 * TAG, app: 90 * TAG, schluessel: null };
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

// Fehlt die Datei → leer (kein Login möglich). Ist sie kaputt → Fehler, damit sie nie überschrieben wird.
export function zugangLesen() {
  if (!fs.existsSync(DATEI())) return { version: 1, passwort: null, totp: null, sitzungen: [] };
  return JSON.parse(fs.readFileSync(DATEI(), 'utf8'));
}
function zugangSchreiben(z) {
  fs.mkdirSync(DATA, { recursive: true });
  const tmp = `${DATEI()}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(z, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, DATEI());
}
// Lesen–Ändern–Schreiben unter einer Sperre (Server und login-einrichten.js gleichzeitig)
export const zugangAendern = (fn) => mitSperre('zugang', () => { const z = zugangLesen(); const r = fn(z); zugangSchreiben(z); return r; });

// --- Passwort ---
export function passwortHash(pw) {
  const salt = crypto.randomBytes(16);
  return { salt: salt.toString('base64'), hash: crypto.scryptSync(String(pw).normalize('NFC'), salt, 32, SCRYPT).toString('base64') };
}
export function passwortOk(pw, p) {
  if (!p?.salt || !p?.hash || typeof pw !== 'string') return false;
  const h = crypto.scryptSync(pw.normalize('NFC'), Buffer.from(p.salt, 'base64'), 32, SCRYPT);
  return crypto.timingSafeEqual(h, Buffer.from(p.hash, 'base64'));
}

// --- TOTP (RFC 6238, SHA-1, 30 s, 6 Ziffern) ---
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(buf) {
  let bits = '', out = '';
  for (const b of buf) bits += b.toString(2).padStart(8, '0');
  for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
  return out;
}
function unbase32(s) {
  let bits = '';
  for (const c of s.replace(/[\s=]/g, '').toUpperCase()) {
    const v = B32.indexOf(c);
    if (v < 0) throw new Error('Kein gültiger Base32-Schlüssel');
    bits += v.toString(2).padStart(5, '0');
  }
  const out = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}
export function totp(geheimnis, schritt) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(schritt));
  const h = crypto.createHmac('sha1', unbase32(geheimnis)).update(msg).digest();
  const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
// passender Zeitschritt (±30 s Spielraum) oder null
export function totpPruefen(geheimnis, code, zeit = Date.now()) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const s = Math.floor(zeit / 30000);
  for (const d of [0, -1, 1]) if (totp(geheimnis, s + d) === c) return s + d;
  return null;
}

// --- Sperre gegen Durchprobieren: 5 Fehlversuche in 15 Min. → 15 Min. gesperrt, pro IP (IPv6 pro /64-Netz).
// Keine globale Sperre, sonst könnten Fremde dich aussperren. Passwort + 2FA machen Raten ohnehin aussichtslos.
const FENSTER = 15 * 60 * 1000;
const versuche = new Map();
const netz = (ip) => (ip.includes(':') && !ip.startsWith('::ffff:') ? ip.split(':').slice(0, 4).join(':') : ip);
export function sperreFuer(ip, zeit = Date.now()) {
  return (versuche.get(netz(ip))?.bis || 0) > zeit;
}
export function fehlversuch(ip, zeit = Date.now()) {
  let v = versuche.get(netz(ip));
  if (!v || zeit - v.seit > FENSTER) versuche.set(netz(ip), (v = { n: 0, seit: zeit, bis: 0 }));
  if (++v.n >= 5) v.bis = zeit + FENSTER;
}
export const sperrenLoeschen = () => versuche.clear();
// Fehlversuch zählen und dem Wächter melden (die Antwort an den Browser verrät weiterhin nicht, was falsch war)
export function falscheAnmeldung(ip, passwortRichtig, wo, agent = '') {
  fehlversuch(ip);
  const detail = `${wo} · ${agent || 'ohne User-Agent'}`;
  erkannt(passwortRichtig ? 'code' : 'passwort', ip, detail);
  if (sperreFuer(ip)) erkannt('sperre', ip, detail);
}
setInterval(() => { const t = Date.now(); for (const [k, v] of versuche) if (t - v.seit > FENSTER && v.bis < t) versuche.delete(k); }, FENSTER).unref();

// Client-IP: Caddy setzt X-Forwarded-For; direkt verbundene Clients zählen mit ihrer eigenen Adresse
export function clientIp(req) {
  const direkt = req.socket.remoteAddress || '';
  if (/^(::ffff:)?127\.0\.0\.1$|^::1$/.test(direkt) && req.headers['x-forwarded-for']) return String(req.headers['x-forwarded-for']).split(',').at(-1).trim();
  return direkt;
}

// --- Sitzungen und Schlüssel (nur der SHA-256 des Tokens wird gespeichert) ---
const sha = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
export function sitzungAnlegen(z, { name, art, dauerhaft = false }) {
  const token = crypto.randomBytes(32).toString('base64url');
  const zeit = Date.now();
  z.sitzungen.push({
    id: id('s'), hash: sha(token), name: String(name || art).slice(0, 80), art, erstellt: jetzt(), zuletzt: jetzt(),
    ablauf: LAUFZEIT[art] ? new Date(zeit + LAUFZEIT[art]).toISOString() : null,
    // nur App-Sitzungen: bleiben für Terminal & Co. dauerhaft entsperrt (siehe tresor.js); der Login selbst hat Passwort + 2FA geprüft
    ...(art === 'app' && dauerhaft ? { dauerhaft: true } : {}),
  });
  return token;
}

function tokenAus(req) {
  const a = req.headers.authorization || '';
  if (a.startsWith('Bearer ')) return a.slice(7).trim();
  return /(?:^|;\s*)kz=([\w-]+)/.exec(req.headers.cookie || '')?.[1] || null;
}

// Angemeldete Sitzung zur Anfrage oder null. Verlängert Browser/App-Sitzungen höchstens einmal pro Stunde.
const finde = (z, h) => z.sitzungen.find((x) => x.hash.length === h.length && crypto.timingSafeEqual(Buffer.from(x.hash), Buffer.from(h)));
export function anmeldung(req) {
  const token = tokenAus(req);
  if (!token) return null;
  const h = sha(token);
  let s;
  try { s = finde(zugangLesen(), h); } catch { return null; } // kaputte Datei → niemand kommt rein
  if (!s) return null;
  const zeit = Date.now();
  if (abgelaufen(s)) return null;
  if (zeit - Date.parse(s.zuletzt) > 60 * 60 * 1000) {
    try {
      zugangAendern((z) => {
        const x = finde(z, h);
        if (!x) return;
        x.zuletzt = jetzt();
        if (LAUFZEIT[x.art]) x.ablauf = new Date(zeit + LAUFZEIT[x.art]).toISOString();
      });
    } catch {}
  }
  return s;
}

const cookie = (token, maxAge) => `kz=${token}; Path=/; HttpOnly; ${OEFFENTLICH ? 'Secure; ' : ''}SameSite=Strict; Max-Age=${maxAge}`;
const oeffentlich = (s) => ({ id: s.id, name: s.name, art: s.art, erstellt: s.erstellt, zuletzt: s.zuletzt, ablauf: s.ablauf, dauerhaft: istDauerhaft(s.id) });

export const cookieFuer = (token) => cookie(token, LAUFZEIT.browser / 1000);

route('POST', '/api/login', async ({ req, res, body, json }) => {
  const ip = clientIp(req);
  const gesperrt = () => json(429, { fehler: 'Zu viele Fehlversuche. Bitte 15 Minuten warten.' });
  if (sperreFuer(ip)) return gesperrt();
  const { passwort, code, name, art = 'browser', dauerhaft: dauerhaftWunsch, bruecke } = await body(4096);
  const dauerhaft = dauerhaftWunsch === true && erlaubt('dauerhaft');
  // noch einmal nach dem Einlesen: viele gleichzeitig begonnene Anfragen sollen nicht an der Sperre vorbei
  // (ab hier läuft alles synchron bis fehlversuch(), es kann sich nichts dazwischenschieben)
  if (sperreFuer(ip)) return gesperrt();
  const a = art === 'app' ? 'app' : 'browser';
  const ua = String(req.headers['user-agent'] || '');
  let pwOk = false;
  const token = zugangAendern((z) => {
    if (!z.passwort || (OEFFENTLICH && !z.totp)) return 'fehlt'; // im Internet ist 2FA Pflicht
    pwOk = passwortOk(passwort, z.passwort);
    const neueSitzung = () => sitzungAnlegen(z, { name: name || (a === 'app' ? 'App' : 'Browser'), art: a, dauerhaft: dauerhaft === true });
    if (!z.totp) return pwOk ? neueSitzung() : null;
    const schritt = pwOk ? totpPruefen(z.totp.geheimnis, code) : null;
    // derselbe Code darf nicht zweimal gelten
    if (schritt === null || schritt <= (z.totp.letzterSchritt ?? -1)) return null;
    z.totp.letzterSchritt = schritt;
    return neueSitzung();
  });
  if (token === 'fehlt') return json(503, { fehler: 'Noch nicht eingerichtet: öffne die Server-Adresse im Browser (Ersteinrichtung), dann hier anmelden.' });
  if (!token) { falscheAnmeldung(ip, pwOk, 'Login', ua); return json(401, { fehler: 'Passwort oder Code falsch' }); }
  if (a === 'app') {
    if (dauerhaft === true) {
      const s = finde(zugangLesen(), sha(token));
      if (s) dauerhaftEntsperren(s.id);
      protokoll({ wer: 'ich', text: `App angemeldet und dauerhaft entsperrt (${ip})`, art: 'system' });
    }
    // Die App auf einem PC ohne Brücke bekommt deren Schlüssel gleich mit: Passwort + 2FA sind gerade geprüft (wie beim Entsperren).
    // Nur, wenn noch keine Brücke verbunden ist, damit keine laufende verdrängt wird.
    let brueckeSchluessel;
    // (pc.js erst hier laden: pc.js importiert selbst login.js)
    if (bruecke === true && !(await import('./pc.js')).brueckeStatus().verbunden) {
      brueckeSchluessel = zugangAendern((z) => sitzungAnlegen(z, { name: 'PC-Brücke', art: 'schluessel' }));
      protokoll({ wer: 'ich', text: `Schlüssel für die PC-Brücke angelegt (${ip})`, art: 'system' });
    }
    return json(200, { ok: true, token, brueckeSchluessel });
  }
  res.setHeader('set-cookie', cookie(token, LAUFZEIT.browser / 1000));
  return json(200, { ok: true });
});

// Braucht das Anmeldeformular ein Code-Feld?
route('GET', '/api/login/art', async ({ json }) => json(200, { code: OEFFENTLICH || !!zugangLesen().totp }));

route('POST', '/api/logout', async ({ req, res, json }) => {
  const s = anmeldung(req);
  if (s) zugangAendern((z) => { z.sitzungen = z.sitzungen.filter((x) => x.id !== s.id); });
  res.setHeader('set-cookie', cookie('', 0));
  return json(200, { ok: true });
});

route('GET', '/api/zugang', async ({ req, json }) => {
  if (!LOGIN) return json(200, { lokal: true, sitzungen: [] }); // lokal mit Login gibt es Zugang und API-Schlüssel auch
  if (braucheEntsperrt(req, json)) return; // Zugang verwalten (Schlüssel, Geräte) nur entsperrt
  return json(200, { lokal: false, ich: req.sitzung?.id, sitzungen: zugangLesen().sitzungen.map(oeffentlich) });
});

// API-Schlüssel für PC-Brücke, kz.js usw. – wird nur einmal angezeigt
route('POST', '/api/zugang/schluessel', async ({ req, body, json }) => {
  if (braucheEntsperrt(req, json)) return; // ein dauerhafter API-Schlüssel ist eine Hintertür: nur entsperrt
  const { name } = await body();
  if (!String(name || '').trim()) return json(400, { fehler: 'Bitte einen Namen angeben' });
  const schluessel = zugangAendern((z) => sitzungAnlegen(z, { name: name.trim(), art: 'schluessel' }));
  return json(200, { schluessel });
});

route('POST', '/api/zugang/widerrufen', async ({ req, body, json }) => {
  if (braucheEntsperrt(req, json)) return;
  const { id: sid } = await body();
  const weg = zugangAendern((z) => {
    const vorher = z.sitzungen.length;
    z.sitzungen = z.sitzungen.filter((x) => x.id !== sid);
    return z.sitzungen.length < vorher;
  });
  if (weg) widerrufen([sid]);
  return weg ? json(200, { ok: true }) : json(404, { fehler: 'Nicht gefunden' });
});

// Einmal-Link für die App: ihr WebView bekommt damit ein Browser-Cookie (z. B. für den Remote-Desktop).
// 60 s gültig, nur einmal einlösbar, nur für App-Sitzungen. Ziel nur eine Seite der Web-App.
const einmal = new Map(); // SHA-256 des Links → { ziel, bis, name }
route('POST', '/api/zugang/weblink', async ({ req, body, json }) => {
  if (!OEFFENTLICH) return json(400, { fehler: 'Nur im Internet-Betrieb' });
  if (req.sitzung?.art !== 'app') return json(403, { fehler: 'Nur für die App' });
  const { ziel = '/' } = await body(4096);
  if (!/^\/(#\/[\w/-]*)?$/.test(String(ziel))) return json(400, { fehler: 'Ungültiges Ziel' });
  const zeit = Date.now();
  for (const [k, v] of einmal) if (v.bis < zeit) einmal.delete(k);
  const t = crypto.randomBytes(24).toString('base64url');
  einmal.set(sha(t), { ziel, bis: zeit + 60000, name: `${req.sitzung.name} (Web)` });
  console.log(`Einmal-Link ausgegeben für ${req.sitzung.name} → ${ziel}`);
  return json(200, { url: `/api/zugang/einloesen?t=${t}` });
});
route('GET', '/api/zugang/einloesen', async ({ req, url, res }) => {
  const h = sha(url.searchParams.get('t') || '');
  const e = einmal.get(h);
  einmal.delete(h);
  console.log(`Einmal-Link eingelöst: ${!e ? 'unbekannt oder schon benutzt' : e.bis < Date.now() ? 'abgelaufen' : 'ok'} (${String(req.headers['user-agent'] || '').slice(0, 60)})`);
  if (!e || e.bis < Date.now()) { res.writeHead(302, { location: '/login.html', 'cache-control': 'no-store' }); return res.end(); }
  const token = zugangAendern((z) => sitzungAnlegen(z, { name: e.name, art: 'browser' }));
  res.writeHead(302, { 'set-cookie': cookie(token, LAUFZEIT.browser / 1000), location: e.ziel, 'cache-control': 'no-store' });
  res.end();
});

// überall abmelden: alle Browser- und App-Sitzungen außer der eigenen (Schlüssel bleiben)
route('POST', '/api/zugang/alle-abmelden', async ({ req, json }) => {
  if (braucheEntsperrt(req, json)) return;
  const weg = zugangAendern((z) => {
    const bleibt = (x) => x.art === 'schluessel' || x.id === req.sitzung?.id;
    const ids = z.sitzungen.filter((x) => !bleibt(x)).map((x) => x.id);
    z.sitzungen = z.sitzungen.filter(bleibt);
    return ids;
  });
  widerrufen(weg);
  return json(200, { ok: true });
});

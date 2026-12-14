// Chat auf der Login-Seite: wer die 4-stellige PIN kennt, kann ohne Konto Nachrichten lesen und schreiben. Aus, bis eine PIN gesetzt ist.
// Eine 4-stellige PIN hat nur 10.000 Möglichkeiten, deshalb zählen Fehlversuche je Adresse und insgesamt (höchstens 30 am Tag).
// data/gaeste.json steht nicht in DATEIEN (nie in /api/alles) und in keiner Sicherung. Gäste bekommen nie mehr als diesen Chat.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { route } from './router.js';
import { DATA } from './store.js';
import { KONFIG } from './konfig.js';
import { LOGIN, anmeldung, clientIp } from './login.js';
import { braucheEntsperrt } from './tresor.js';
import { melden } from './meldungen.js';

const DATEI = path.join(DATA, 'gaeste.json');
const BEHALTEN = 500, MINUTE = 60 * 1000, STUNDE = 60 * MINUTE, TAG = 24 * STUNDE;

const lesen = () => { try { return { nachrichten: [], ...JSON.parse(fs.readFileSync(DATEI, 'utf8')) }; } catch (e) { if (e.code !== 'ENOENT') throw e; return { nachrichten: [] }; } };
const schreiben = (d) => { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(DATEI + '.neu', JSON.stringify(d), { mode: 0o600 }); fs.renameSync(DATEI + '.neu', DATEI); };
const hash = (pin, salz) => crypto.scryptSync(pin, salz, 32).toString('base64');
const an = (d = lesen()) => LOGIN && !!d.pin;

// Zähler im Speicher: true = noch erlaubt (und zählt mit)
const zaehler = new Map();
function frei(schluessel, max, zeit, zaehlen = true) {
  const jetzt = Date.now();
  const liste = (zaehler.get(schluessel) || []).filter((t) => t > jetzt - zeit);
  if (liste.length >= max) return false;
  if (zaehlen) liste.push(jetzt);
  zaehler.set(schluessel, liste);
  if (zaehler.size > 5000) zaehler.delete(zaehler.keys().next().value);
  return true;
}

const gaeste = new Map(); // Token -> läuft ab (nach PIN-Eingabe, 12 Stunden)
const istGast = (req) => (gaeste.get(String(req.headers['x-gast'] || '')) || 0) > Date.now();
const sauber = (s, max) => String(s ?? '').replace(/[\x00-\x09\x0b-\x1f​-‏‪-‮⁦-⁩]/g, '').trim().slice(0, max);
const meinName = () => KONFIG.name || 'Ich';

function anhaengen(name, text, ich) {
  const d = lesen();
  d.nachrichten.push({ id: crypto.randomBytes(6).toString('hex'), zeit: new Date().toISOString(), name, text, ...(ich && { ich: true }) });
  d.nachrichten = d.nachrichten.slice(-BEHALTEN);
  schreiben(d);
}

// ---- Öffentlich (ohne Login, siehe index.js) ----

route('GET', '/api/gaeste/status', ({ json }) => json(200, { an: an() }));

route('POST', '/api/gaeste/anmelden', async ({ req, body, json }) => {
  const d = lesen();
  if (!an(d)) return json(404, { fehler: 'Der Chat ist aus' });
  const ip = `pin ${clientIp(req)}`;
  if (!frei(ip, 5, 15 * MINUTE, false) || !frei('pin alle', 30, TAG, false)) return json(429, { fehler: 'Zu viele falsche PINs. Später noch einmal versuchen.' });
  const pin = String((await body(1000)).pin ?? '');
  const richtig = /^\d{4}$/.test(pin) && crypto.timingSafeEqual(Buffer.from(hash(pin, d.salz)), Buffer.from(d.pin));
  if (!richtig) { frei(ip, 5, 15 * MINUTE); frei('pin alle', 30, TAG); return json(403, { fehler: 'Falsche PIN' }); }
  for (const [t, bis] of gaeste) if (bis <= Date.now()) gaeste.delete(t);
  if (gaeste.size >= 500) gaeste.delete(gaeste.keys().next().value);
  const token = crypto.randomBytes(24).toString('base64url');
  gaeste.set(token, Date.now() + 12 * STUNDE);
  return json(200, { token });
});

route('GET', '/api/gaeste/liste', ({ req, json }) => {
  if (!istGast(req)) return json(403, { fehler: 'Bitte die PIN eingeben', pin: true });
  return json(200, { nachrichten: lesen().nachrichten.slice(-100) });
});

route('POST', '/api/gaeste/senden', async ({ req, body, json }) => {
  if (!istGast(req) || !an()) return json(403, { fehler: 'Bitte die PIN eingeben', pin: true });
  const b = await body(4000);
  if (b.webseite) return json(200, { ok: true }); // Falle für Bots: das Feld ist unsichtbar
  const name = sauber(b.name, 30).replace(/\n/g, ' '), text = sauber(b.text, 500).replace(/\n{3,}/g, '\n\n');
  if (!name || !text) return json(400, { fehler: 'Name und Nachricht fehlen' });
  const ich = !!(LOGIN && anmeldung(req)); // nur wer wirklich angemeldet ist, schreibt als Besitzer
  if (!ich) {
    if (name.toLowerCase() === meinName().toLowerCase()) return json(400, { fehler: 'Diesen Namen kannst du nicht benutzen' });
    const ip = clientIp(req);
    if (!frei(`kurz ${ip}`, 1, 10 * 1000)) return json(429, { fehler: 'Langsam: eine Nachricht alle 10 Sekunden' });
    if (!frei(`stunde ${ip}`, 20, STUNDE) || !frei('alle', 200, TAG)) return json(429, { fehler: 'Für jetzt sind es genug Nachrichten' });
  }
  anhaengen(ich ? meinName() : name, text, ich);
  // ohne Inhalt: die Mitteilung geht an einen externen Dienst
  if (!ich) melden({ titel: 'Neue Nachricht im Login-Chat', schluessel: `gaeste|${Math.floor(Date.now() / (10 * MINUTE))}` });
  return json(200, { ok: true });
});

// ---- Besitzer (mit Anmeldung, Ändern nur entsperrt) ----

route('GET', '/api/gaestechat', ({ req, json }) => {
  if (braucheEntsperrt(req, json)) return;
  const d = lesen();
  return json(200, { verfuegbar: LOGIN, an: an(d), nachrichten: d.nachrichten.slice(-100) });
});

route('POST', '/api/gaestechat/pin', async ({ req, body, json }) => {
  if (braucheEntsperrt(req, json)) return;
  const pin = String((await body(1000)).pin ?? '');
  if (pin && !/^\d{4}$/.test(pin)) return json(400, { fehler: 'Die PIN hat genau 4 Ziffern' });
  const d = lesen();
  if (pin) { d.salz = crypto.randomBytes(16).toString('base64'); d.pin = hash(pin, d.salz); } else { delete d.pin; delete d.salz; }
  schreiben(d);
  gaeste.clear(); // alle müssen die neue PIN eingeben
  zaehler.delete('pin alle');
  return json(200, { ok: true, an: an(d) });
});

route('POST', '/api/gaestechat/senden', async ({ req, body, json }) => {
  if (braucheEntsperrt(req, json)) return;
  const text = sauber((await body(4000)).text, 500);
  if (!text) return json(400, { fehler: 'Nachricht fehlt' });
  anhaengen(meinName(), text, true);
  return json(200, { ok: true });
});

route('POST', '/api/gaestechat/loeschen', async ({ req, body, json }) => {
  if (braucheEntsperrt(req, json)) return;
  const { id } = await body(1000);
  const d = lesen();
  d.nachrichten = id === 'alle' ? [] : d.nachrichten.filter((n) => n.id !== id);
  schreiben(d);
  return json(200, { ok: true });
});

// Chat auf der Login-Seite: wer die 4-stellige PIN kennt, kann ohne Konto Nachrichten lesen und schreiben. Aus, bis eine PIN gesetzt ist.
// Eine 4-stellige PIN hat nur 10.000 Möglichkeiten, deshalb zählen Fehlversuche je Adresse und insgesamt (höchstens 30 am Tag).
// Dateien landen im Drive unter Claude/Login-Chat; Gäste bekommen nur die, die an einer Nachricht hängen (nie einen Pfad).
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
import { speichern, sendeDatei, wegwerfen } from './dateien.js';

const DATEI = path.join(DATA, 'gaeste.json');
const ORDNER = 'Claude/Login-Chat', GB = 1024 ** 3, GAST_MAX = 5 * GB /* je Datei und alle Gäste zusammen je Tag */, BESITZER_MAX = 50 * GB, EMOJIS = ['👍', '❤', '😂', '🎉'];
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
  if (!zaehlen) return true;
  liste.push(jetzt);
  zaehler.set(schluessel, liste);
  // voll: den ältesten Adress-Zähler vergessen, nie die gemeinsamen Tagesgrenzen (sonst setzt man sie mit vielen Adressen zurück)
  if (zaehler.size > 5000) zaehler.delete([...zaehler.keys()].find((k) => !k.endsWith('alle')));
  return true;
}

const gaeste = new Map(); // Token -> läuft ab (nach PIN-Eingabe, 12 Stunden)
const istGast = (req) => (gaeste.get(String(req.headers['x-gast'] || '')) || 0) > Date.now();
const sauber = (s, max) => String(s ?? '').replace(/[\x00-\x09\x0b-\x1f​-‏‪-‮⁦-⁩]/g, '').trim().slice(0, max).toWellFormed();
const meinName = () => KONFIG.name || 'Ich';

// `von` merkt sich, welche Gast-Sitzung geschrieben oder reagiert hat (nie das Token selbst)
const kennung = (req) => crypto.createHash('sha256').update(String(req.headers['x-gast'] || '')).digest('hex').slice(0, 16);

function anhaengen({ name, text, ich, von, antwort, datei }) {
  const d = lesen();
  d.nachrichten.push({ id: crypto.randomBytes(6).toString('hex'), zeit: new Date().toISOString(), name, text,
    ...(ich && { ich: true }), ...(von && { von }), ...(d.nachrichten.some((n) => n.id === antwort) && { antwort }), ...(datei && { datei }) });
  d.nachrichten = d.nachrichten.slice(-BEHALTEN);
  schreiben(d);
}

// Was nach draußen geht: ohne Drive-Pfad und ohne Kennungen
function ansicht(alle, wer) {
  const nach = new Map(alle.map((n) => [n.id, n]));
  return alle.slice(-100).map((n) => {
    const q = nach.get(n.antwort);
    return { id: n.id, zeit: n.zeit, name: n.name, text: n.text, ich: !!n.ich, meins: wer === 'ich' ? !!n.ich : n.von === wer,
      ...(q && { antwort: { name: q.name, text: (q.text || q.datei?.name || '').slice(0, 80) } }),
      ...(n.datei && { datei: { name: n.datei.name, groesse: n.datei.groesse } }),
      reaktionen: EMOJIS.filter((e) => n.reaktionen?.[e]?.length).map((e) => ({ emoji: e, anzahl: n.reaktionen[e].length, meins: n.reaktionen[e].includes(wer) })) };
  });
}

// Reaktion an/aus
function reagieren(id, emoji, wer) {
  const d = lesen(), n = d.nachrichten.find((x) => x.id === id);
  if (!n || !EMOJIS.includes(emoji)) return false;
  const liste = n.reaktionen?.[emoji] || [];
  (n.reaktionen ||= {})[emoji] = liste.includes(wer) ? liste.filter((x) => x !== wer) : [...liste, wer].slice(-50);
  schreiben(d);
  return true;
}

// Dateiname ohne Pfad und Steuerzeichen; vorne kommen Datum und Zufall dazu, so wird nie etwas überschrieben
const dateiName = (s) => sauber(String(s ?? '').split(/[\\/]/).pop(), 100).replace(/[\n:*?"<>|]/g, '_').replace(/^\.+/, '');

// Was Gäste in den letzten 24 Stunden hochgeladen haben, schon beim Start gezählt, damit auch gleichzeitige Uploads nicht darüber kommen
// shortcut: nur im Speicher, ein Neustart zählt von vorn
let hochgeladen = [];
function platz(groesse) {
  hochgeladen = hochgeladen.filter((h) => h.zeit > Date.now() - TAG);
  if (hochgeladen.reduce((s, h) => s + h.groesse, 0) + groesse > GAST_MAX) return null;
  const h = { zeit: Date.now(), groesse };
  hochgeladen.push(h);
  return () => { hochgeladen = hochgeladen.filter((x) => x !== h); };
}

async function ablegen(req, name, max) {
  const zuGross = { status: 413, fehler: `Datei zu groß (höchstens ${max / GB} GB)` };
  if (!(Number(req.headers['content-length']) <= max)) return zuGross;
  const pfad = `${ORDNER}/${new Date().toISOString().slice(0, 10)}_${crypto.randomBytes(4).toString('hex')}_${name}`;
  try {
    const groesse = await speichern(req, pfad, max);
    return groesse === null ? zuGross : { datei: { name, groesse, pfad } };
  } catch (e) {
    console.error('Login-Chat, Datei:', e.message); // Einzelheiten gehen Gäste nichts an
    return { status: 502, fehler: 'Datei konnte nicht gespeichert werden' };
  }
}

const laden = new Map(); // Adresse -> laufende Gast-Downloads (jeder startet ein rclone)
function platzZumLaden(req, res) {
  const ip = clientIp(req);
  if ((laden.get(ip) || 0) >= 3 || [...laden.values()].reduce((s, n) => s + n, 0) >= 10) return false;
  laden.set(ip, (laden.get(ip) || 0) + 1);
  res.once('close', () => { const n = laden.get(ip) - 1; if (n) laden.set(ip, n); else laden.delete(ip); });
  return true;
}

function schicken(res, id, json) {
  const n = lesen().nachrichten.find((x) => x.id === id);
  if (!n?.datei) return json(404, { fehler: 'Nicht gefunden' });
  return sendeDatei(res, n.datei.pfad, false, (status) => json(status, { fehler: 'Datei nicht gefunden' }));
}

// ---- Öffentlich (ohne Login, siehe index.js) ----

route('GET', '/api/gaeste/status', ({ json }) => json(200, { an: an() }));

route('POST', '/api/gaeste/anmelden', async ({ req, body, json }) => {
  // erst den Rumpf lesen: zwischen Prüfen und Zählen darf kein await liegen, sonst kommen beliebig viele Versuche gleichzeitig durch
  const pin = String((await body(1000)).pin ?? '');
  const d = lesen();
  if (!an(d)) return json(404, { fehler: 'Der Chat ist aus' });
  const ip = `pin ${clientIp(req)}`;
  if (!frei(ip, 5, 15 * MINUTE, false) || !frei('pin alle', 30, TAG, false)) return json(429, { fehler: 'Zu viele falsche PINs. Später noch einmal versuchen.' });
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
  return json(200, { nachrichten: ansicht(lesen().nachrichten, kennung(req)) });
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
  anhaengen({ name: ich ? meinName() : name, text, ich, von: kennung(req), antwort: b.antwort });
  // ohne Inhalt: die Mitteilung geht an einen externen Dienst
  if (!ich) melden({ titel: 'Neue Nachricht im Login-Chat', schluessel: `gaeste|${Math.floor(Date.now() / (10 * MINUTE))}` });
  return json(200, { ok: true });
});

// Rohdaten im Body: POST /api/gaeste/datei?datei=<dateiname>&name=<gast>&antwort=<id>
route('POST', '/api/gaeste/datei', async ({ url, req, json }) => {
  if (!istGast(req) || !an()) return json(403, { fehler: 'Bitte die PIN eingeben', pin: true });
  const name = sauber(url.searchParams.get('name'), 30).replace(/\n/g, ' '), datei = dateiName(url.searchParams.get('datei'));
  if (!name || !datei) return json(400, { fehler: 'Name und Datei fehlen' });
  if (name.toLowerCase() === meinName().toLowerCase()) return json(400, { fehler: 'Diesen Namen kannst du nicht benutzen' });
  if (!frei(`datei ${clientIp(req)}`, 10, STUNDE) || !frei('dateien alle', 30, TAG)) return json(429, { fehler: 'Für jetzt sind es genug Dateien' });
  const zurueck = platz(Number(req.headers['content-length']) || 0);
  if (!zurueck) return json(429, { fehler: 'Heute ist kein Platz mehr für Dateien (höchstens 5 GB am Tag)' });
  const r = await ablegen(req, datei, GAST_MAX);
  if (!r.datei) { zurueck(); return json(r.status, { fehler: r.fehler }); }
  // während des Hochladens neue PIN oder Chat aus: nichts anhängen
  if (!istGast(req) || !an()) { await wegwerfen(r.datei.pfad); return json(403, { fehler: 'Bitte die PIN eingeben', pin: true }); }
  anhaengen({ name, text: '', von: kennung(req), antwort: url.searchParams.get('antwort'), datei: r.datei });
  melden({ titel: 'Neue Datei im Login-Chat', schluessel: `gaeste|${Math.floor(Date.now() / (10 * MINUTE))}` });
  return json(200, { ok: true });
});

// Ein Browser kann beim Herunterladen keinen Header mitschicken: dafür gibt es eine Karte, 60 Sekunden gültig, nur für diese Datei
const karten = new Map(); // Karte -> { id, bis }
route('POST', '/api/gaeste/karte', async ({ req, body, json }) => {
  if (!istGast(req) || !an()) return json(403, { fehler: 'Bitte die PIN eingeben', pin: true });
  const { id } = await body(1000);
  for (const [k, v] of karten) if (v.bis <= Date.now()) karten.delete(k);
  if (karten.size >= 500) karten.delete(karten.keys().next().value);
  const karte = crypto.randomBytes(24).toString('base64url');
  karten.set(karte, { id: String(id), bis: Date.now() + MINUTE });
  return json(200, { karte });
});

route('GET', '/api/gaeste/datei', ({ url, req, res, json }) => {
  const karte = karten.get(url.searchParams.get('karte'));
  const mitKarte = karte && karte.bis > Date.now();
  if (!an() || (!mitKarte && !istGast(req))) return json(403, { fehler: 'Bitte die PIN eingeben', pin: true });
  if (!platzZumLaden(req, res)) return json(429, { fehler: 'Zu viele Downloads gleichzeitig' });
  return schicken(res, mitKarte ? karte.id : url.searchParams.get('id'), json);
});

route('POST', '/api/gaeste/reaktion', async ({ req, body, json }) => {
  if (!istGast(req) || !an()) return json(403, { fehler: 'Bitte die PIN eingeben', pin: true });
  if (!frei(`reaktion ${clientIp(req)}`, 30, MINUTE)) return json(429, { fehler: 'Langsam' });
  const { id, emoji } = await body(1000);
  return reagieren(id, emoji, kennung(req)) ? json(200, { ok: true }) : json(400, { fehler: 'Ungültig' });
});

// nur die eigene Nachricht; eine Datei bleibt im Drive
route('POST', '/api/gaeste/loeschen', async ({ req, body, json }) => {
  if (!istGast(req) || !an()) return json(403, { fehler: 'Bitte die PIN eingeben', pin: true });
  const { id } = await body(1000), wer = kennung(req);
  const d = lesen();
  const rest = d.nachrichten.filter((n) => !(n.id === id && n.von === wer && !n.ich));
  if (rest.length === d.nachrichten.length) return json(403, { fehler: 'Das ist nicht deine Nachricht' });
  d.nachrichten = rest;
  schreiben(d);
  return json(200, { ok: true });
});

// ---- Besitzer (mit Anmeldung, Ändern nur entsperrt) ----

route('GET', '/api/gaestechat', ({ req, json }) => {
  if (braucheEntsperrt(req, json)) return;
  const d = lesen();
  return json(200, { verfuegbar: LOGIN, an: an(d), nachrichten: ansicht(d.nachrichten, 'ich') });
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
  const b = await body(4000);
  const text = sauber(b.text, 500);
  if (!text) return json(400, { fehler: 'Nachricht fehlt' });
  anhaengen({ name: meinName(), text, ich: true, antwort: b.antwort });
  return json(200, { ok: true });
});

route('POST', '/api/gaestechat/datei', async ({ url, req, json }) => {
  if (braucheEntsperrt(req, json)) return;
  const datei = dateiName(url.searchParams.get('datei'));
  if (!datei) return json(400, { fehler: 'Name und Datei fehlen' });
  const r = await ablegen(req, datei, BESITZER_MAX);
  if (!r.datei) return json(r.status, { fehler: r.fehler });
  anhaengen({ name: meinName(), text: '', ich: true, antwort: url.searchParams.get('antwort'), datei: r.datei });
  return json(200, { ok: true });
});

route('GET', '/api/gaestechat/datei', ({ url, req, res, json }) => {
  if (braucheEntsperrt(req, json)) return;
  return schicken(res, url.searchParams.get('id'), json);
});

route('POST', '/api/gaestechat/reaktion', async ({ req, body, json }) => {
  if (braucheEntsperrt(req, json)) return;
  const { id, emoji } = await body(1000);
  return reagieren(id, emoji, 'ich') ? json(200, { ok: true }) : json(400, { fehler: 'Ungültig' });
});

route('POST', '/api/gaestechat/loeschen', async ({ req, body, json }) => {
  if (braucheEntsperrt(req, json)) return;
  const { id } = await body(1000);
  const d = lesen();
  d.nachrichten = id === 'alle' ? [] : d.nachrichten.filter((n) => n.id !== id);
  schreiben(d);
  return json(200, { ok: true });
});

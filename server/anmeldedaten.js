// Anmeldedaten (Tab „Anmeldedaten“): Dienst, Link, Benutzername, Passwort, Notiz.
// - Liegt in data/anmeldedaten.json, bewusst NICHT in DATEIEN: nie über /api/alles, /api/daten oder Live-Updates.
// - Passwörter sind AES-256-GCM-verschlüsselt, Schlüssel = data/tresor.key (kommt in keine Sicherung).
//   Schützt vor Sicherungen, Kopien und neugierigen Dateilesern – nicht vor jemandem mit vollem Zugriff auf den Server.
// - Kein kz.js-Befehl, nichts für API-Schlüssel (PC-Brücke, KIs) und nur nach dem Entsperren (Passwort + 2FA noch einmal, tresor.js).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { route } from './router.js';
import { DATA, aendern, lesen, protokoll, id, jetzt } from './store.js';
import { braucheEntsperrt } from './tresor.js';
import { zugriffMelden } from './meldungen.js';
import { clientIp } from './login.js';

const DATEI = 'anmeldedaten';
const LIMIT = { dienst: 200, url: 500, benutzer: 300, notiz: 20000, passwort: 1000 };

function schluessel() {
  const p = path.join(DATA, 'tresor.key');
  let text;
  try { text = fs.readFileSync(p, 'utf8'); } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    fs.mkdirSync(DATA, { recursive: true });
    try { fs.writeFileSync(p, crypto.randomBytes(32).toString('base64') + '\n', { flag: 'wx', mode: 0o600 }); } catch (e2) { if (e2.code !== 'EEXIST') throw e2; }
    text = fs.readFileSync(p, 'utf8');
  }
  const k = Buffer.from(text.trim(), 'base64');
  if (k.length !== 32) throw new Error('data/tresor.key ist kaputt – ohne den Schlüssel sind die Passwörter nicht lesbar');
  return k;
}

function verschluesseln(klartext) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', schluessel(), iv);
  const ct = Buffer.concat([c.update(klartext, 'utf8'), c.final()]);
  return ['v1', iv, c.getAuthTag(), ct].map((t) => (Buffer.isBuffer(t) ? t.toString('base64url') : t)).join('.');
}

function entschluesseln(text) {
  const [v, iv, tag, ct] = String(text).split('.');
  if (v !== 'v1' || !ct) throw new Error('Passwort nicht lesbar (unbekanntes Format)');
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', schluessel(), Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
  } catch { throw new Error('Passwort nicht lesbar (falscher Schlüssel oder beschädigt)'); }
}

const oeffentlich = ({ passwort, ...rest }) => ({ ...rest, hatPasswort: Boolean(passwort) });

function lesenOderFehler() {
  const r = lesen(DATEI);
  if (r.fehler) throw new Error(r.fehler);
  return r.daten;
}
function finde(d, wert) {
  const e = d.eintraege.find((x) => x.id === wert);
  if (!e) throw Object.assign(new Error(`Anmeldedaten "${wert}" nicht gefunden`), { status: 404 });
  return e;
}

export const liste = () => lesenOderFehler().eintraege.map(oeffentlich);

export function speichern(x) {
  const text = (k) => {
    if (x[k] === undefined) return undefined;
    const v = String(x[k]).normalize('NFC').trim();
    if (v.length > LIMIT[k]) throw new Error(`${k} ist zu lang`);
    return v;
  };
  const felder = { dienst: text('dienst'), url: text('url'), benutzer: text('benutzer'), notiz: text('notiz') };
  // Passwort nie trimmen oder umformen. Leer/fehlend = beim Ändern unverändert lassen.
  let neuesPasswort = null;
  if (x.passwort !== undefined && x.passwort !== null && x.passwort !== '') {
    neuesPasswort = String(x.passwort);
    if (neuesPasswort.length > LIMIT.passwort) throw new Error('passwort ist zu lang');
  }
  if (!x.id && !felder.dienst) throw new Error('Dienst fehlt');
  if (x.id && felder.dienst === '') throw new Error('Dienst fehlt');
  const verschluesselt = neuesPasswort === null ? null : verschluesseln(neuesPasswort);
  const { e, neu } = aendern(DATEI, (d) => {
    const neu = !x.id;
    const e = neu
      ? { id: id('l'), dienst: '', url: '', benutzer: '', passwort: '', notiz: '', erstellt: jetzt(), aktualisiert: jetzt() }
      : finde(d, x.id);
    for (const [k, v] of Object.entries(felder)) if (v !== undefined) e[k] = v;
    if (verschluesselt) e.passwort = verschluesselt;
    e.aktualisiert = jetzt();
    if (neu) d.eintraege.push(e);
    return { e, neu };
  });
  protokoll({ wer: 'ich', text: `Anmeldedaten für „${e.dienst}“ ${neu ? 'angelegt' : 'geändert'}`, art: 'notiz' });
  return oeffentlich(e);
}

export function passwortLesen(wert) {
  const e = finde(lesenOderFehler(), wert);
  return e.passwort ? entschluesseln(e.passwort) : '';
}
const dienstVon = (wert) => { try { return finde(lesenOderFehler(), wert).dienst; } catch { return ''; } };

export function loeschen(wert) {
  const e = aendern(DATEI, (d) => {
    const e = finde(d, wert);
    d.eintraege = d.eintraege.filter((a) => a !== e);
    return e;
  });
  protokoll({ wer: 'ich', text: `Anmeldedaten für „${e.dienst}“ gelöscht`, art: 'notiz' });
  return { ok: true };
}

// Für den Zwischenablage-Wächter: ein kopiertes Passwort aus dieser Liste darf nicht im Verlauf landen.
export function istGespeichertesPasswort(text) {
  try {
    return lesenOderFehler().eintraege.some((e) => e.passwort && entschluesseln(e.passwort) === text);
  } catch { return false; }
}

// Nur entsperrt (Passwort + 2FA, tresor.js) und nie mit API-Schlüsseln (PC-Brücke, kz.js, KIs).

// Handy-Alarm (meldungen.js → ntfy): wer die Anmeldedaten öffnet, ein Passwort abruft oder einen Eintrag löscht, wird mit Gerät und IP gemeldet,
// nie mit Dienst oder Passwort. Pausen, damit die eigene Nutzung nicht nervt. Passwort-Abrufe stehen zusätzlich mit Dienstnamen im Verlauf.
const MIN = 60e3;
route('GET', '/api/anmeldedaten', ({ req, json }) => {
  if (braucheEntsperrt(req, json)) return;
  zugriffMelden(req, 'Anmeldedaten geöffnet', { schluessel: `anmeldedaten|${req.sitzung?.id}`, pause: 10 * MIN, ip: clientIp(req) });
  return json(200, { eintraege: liste() });
});
route('POST', '/api/anmeldedaten/speichern', async ({ req, body, json }) => braucheEntsperrt(req, json) || json(200, speichern(await body(1e6))));
route('POST', '/api/anmeldedaten/passwort', async ({ req, body, json }) => {
  if (braucheEntsperrt(req, json)) return;
  const { id: wert } = await body(1e5);
  const passwort = passwortLesen(wert); // unbekannte ID oder kaputter Schlüssel: Fehler, dann kein Alarm
  protokoll({ wer: 'ich', text: `Passwort abgerufen: „${dienstVon(wert)}“`, art: 'system' });
  zugriffMelden(req, 'Passwort aus den Anmeldedaten abgerufen', { schluessel: `passwort|${req.sitzung?.id}|${wert}`, pause: 2 * MIN, ip: clientIp(req) });
  return json(200, { passwort });
});
route('POST', '/api/anmeldedaten/loeschen', async ({ req, body, json }) => {
  if (braucheEntsperrt(req, json)) return;
  const ergebnis = loeschen((await body(1e5)).id);
  zugriffMelden(req, 'Anmeldedaten gelöscht', { schluessel: `loeschen|${req.sitzung?.id}`, pause: 60e3, ip: clientIp(req) });
  return json(200, ergebnis);
});

// „Speicher verbinden“: welchen Cloud-Speicher die Seite „Dateien“ zeigt. rclone kann alle, hier steht eine feste Liste mit genau den
// Feldern, die durchgereicht werden (rclone kennt Optionen, die Befehle ausführen, deshalb nie freie Schlüssel).
// Die Zugänge liegen als Remote „signalbox-…“ in der rclone.conf, die Auswahl in data/cloud.json. Ohne Auswahl gilt KZ_DRIVE bzw. „gdrive:“.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { route, bus } from './router.js';
import { DATA, ROOT, aendern, protokoll } from './store.js';
import { braucheEntsperrt } from './tresor.js';

const VPS_RCLONE = path.join(os.homedir(), '.local', 'bin', 'rclone');
export const RCLONE = process.env.KZ_RCLONE || (fs.existsSync(VPS_RCLONE) ? VPS_RCLONE : 'rclone');
const DATEI = path.join(DATA, 'cloud.json');
const LOKAL = !process.env.KZ_HOST; // Server läuft auf dem eigenen PC: rclone darf selbst den Browser öffnen

const feld = (id, name, art = 'text', pflicht = true) => ({ id, name, art, pflicht });
const benutzer = feld('user', 'Benutzername'), passwort = feld('pass', 'Passwort', 'password'), host = feld('host', 'Server-Adresse');
export const ANBIETER = {
  drive: { name: 'Google Drive', typ: 'drive', token: true, papierkorb: true, fest: { scope: 'drive' }, felder: [feld('client_id', 'Client-ID (empfohlen)', 'text', false), feld('client_secret', 'Client-Schlüssel', 'password', false)] },
  onedrive: { name: 'OneDrive', typ: 'onedrive', token: true, papierkorb: true, felder: [] },
  dropbox: { name: 'Dropbox', typ: 'dropbox', token: true, papierkorb: true, felder: [] },
  icloud: { name: 'iCloud Drive', typ: 'iclouddrive', felder: [feld('apple_id', 'Apple-ID'), feld('password', 'Apple-Passwort', 'password')] },
  nextcloud: { name: 'Nextcloud', typ: 'webdav', fest: { vendor: 'nextcloud' }, felder: [feld('url', 'WebDAV-Adresse (…/remote.php/dav/files/NAME)'), benutzer, passwort] },
  webdav: { name: 'WebDAV', typ: 'webdav', fest: { vendor: 'other' }, felder: [feld('url', 'Adresse (https://…)'), benutzer, passwort] },
  mega: { name: 'Mega', typ: 'mega', felder: [feld('user', 'E-Mail'), passwort] },
  proton: { name: 'Proton Drive', typ: 'protondrive', felder: [feld('username', 'Benutzername'), feld('password', 'Passwort', 'password'), feld('2fa', '2FA-Code', 'text', false)] },
  sftp: { name: 'SFTP (eigener Server, NAS)', typ: 'sftp', felder: [host, benutzer, passwort, feld('port', 'Port', 'text', false)] },
  smb: { name: 'Netzwerkfreigabe (SMB, NAS)', typ: 'smb', felder: [host, benutzer, passwort, feld('domain', 'Domäne', 'text', false)] },
  ftp: { name: 'FTP', typ: 'ftp', felder: [host, benutzer, passwort, feld('port', 'Port', 'text', false)] },
  s3: { name: 'S3 (AWS, Backblaze, MinIO …)', typ: 's3', fest: { provider: 'Other' }, felder: [feld('endpoint', 'Endpunkt'), feld('access_key_id', 'Zugriffsschlüssel'), feld('secret_access_key', 'Geheimer Schlüssel', 'password'), feld('region', 'Region', 'text', false)] },
  ordner: { name: 'Ordner auf dem Server-Rechner', typ: 'alias', felder: [feld('remote', 'Ordner (z. B. dein iCloud- oder OneDrive-Ordner)')] },
};

const fehler = (text, status = 400) => Object.assign(new Error(text), { status });

export function auswahl() {
  try { const d = JSON.parse(fs.readFileSync(DATEI, 'utf8')); return d.remote && ANBIETER[d.anbieter] ? d : null; } catch { return null; }
}

function rclone(args, zeit = 90000) {
  return new Promise((ok, nein) => {
    const p = spawn(RCLONE, args, { windowsHide: true });
    let aus = '', err = '';
    p.stdout.on('data', (c) => (aus += c));
    p.stderr.on('data', (c) => (err += c));
    const t = setTimeout(() => p.kill(), zeit);
    p.stdin.end();
    p.on('error', (e) => { clearTimeout(t); nein(fehler(e.code === 'ENOENT' ? 'rclone ist nicht installiert (https://rclone.org/install/)' : e.message, 503)); });
    p.on('close', (code) => {
      clearTimeout(t);
      // nur die letzte Zeile: die Meldungen nennen keine Passwörter, die Hilfe davor interessiert nicht
      if (code === 0) ok(aus); else nein(fehler(`Verbinden ging nicht: ${err.trim().split('\n').at(-1)?.replace(/^.*(NOTICE|ERROR): (Fatal error: )?/, '') || `rclone Code ${code}`}`, 502));
    });
  });
}

// Ordner nur, wenn er weder Signalbox noch Zugangsdaten enthält
export function ordnerPruefen(p) {
  if (!path.isAbsolute(p)) throw fehler('Bitte den vollen Pfad angeben');
  let echt;
  try { echt = fs.realpathSync(p); if (!fs.statSync(echt).isDirectory()) throw new Error(); } catch { throw fehler('Diesen Ordner gibt es nicht'); }
  const in_ = (a, b) => { const r = path.relative(a, b); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
  if ([os.homedir(), ROOT, DATA].some((x) => in_(echt, x)) || in_(ROOT, echt) || in_(DATA, echt) || echt.split(path.sep).some((t) => t.startsWith('.') || t.toLowerCase() === 'appdata')) {
    throw fehler('Dieser Ordner enthält Signalbox oder Zugangsdaten. Bitte einen Unterordner wählen, z. B. den Ordner deiner Cloud.');
  }
  return echt;
}

function werte(a, eingabe) {
  const aus = { ...a.fest };
  for (const f of a.felder) {
    const v = String(eingabe?.[f.id] ?? '').trim();
    if (/[\x00-\x1f]/.test(v) || v.length > 2000) throw fehler(`Ungültige Eingabe: ${f.name}`);
    if (!v && f.pflicht) throw fehler(`Bitte ausfüllen: ${f.name}`);
    if (v) aus[f.id] = v;
  }
  if (a.typ === 'alias') aus.remote = ordnerPruefen(aus.remote);
  if (a.token) {
    const roh = String(eingabe?.token ?? '');
    const json = roh.slice(roh.indexOf('{'), roh.lastIndexOf('}') + 1); // „rclone authorize“ schreibt Zeilen drumherum
    if (json) { try { aus.token = JSON.stringify(JSON.parse(json)); } catch { throw fehler('Der Zugangs-Text ist unvollständig. Bitte alles von { bis } einfügen.'); } }
    else if (!LOKAL) throw fehler('Bitte den Zugangs-Text von „rclone authorize“ einfügen');
  }
  return aus;
}

const offen = new Map(); // Vorgang -> { remote, anbieter, state, zeit } (wartet auf den 2FA-Code)

// rclone stellt Rückfragen als JSON: alles mit dem Vorschlag beantworten, nur Codes kommen zurück an die Oberfläche
async function fragen(vorgang, antwort) {
  for (let i = 0; i < 15; i++) {
    const roh = antwort.trim();
    const q = roh ? JSON.parse(roh) : {};
    if (!q.State) return fertig(vorgang);
    const o = q.Option || {};
    if (/2fa/i.test(o.Name || '') || o.IsPassword) {
      vorgang.state = q.State;
      const id = crypto.randomUUID();
      offen.set(id, vorgang);
      setTimeout(() => { if (offen.delete(id)) rclone(['config', 'delete', vorgang.remote]).catch(() => {}); }, 10 * 60 * 1000).unref();
      return { frage: { vorgang: id, text: q.Error || 'Code, den Apple oder der Anbieter dir gerade geschickt hat' } };
    }
    const fest = { config_is_local: String(LOKAL && !vorgang.mitToken), config_refresh_token: 'false', config_shared_client_id: 'true' };
    antwort = await rclone(['config', 'update', vorgang.remote, '--continue', '--state', q.State, '--result', fest[o.Name] ?? String(o.DefaultStr ?? o.Default ?? ''), '--non-interactive'], 300000);
  }
  throw fehler('Verbinden ging nicht: zu viele Rückfragen', 502);
}

async function fertig({ remote, anbieter }) {
  await rclone(['lsjson', `${remote}:`, '--max-depth', '1']); // klappt der Zugang wirklich?
  const alt = auswahl();
  speichern({ remote: `${remote}:`, anbieter, seit: new Date().toISOString() });
  if (alt) await rclone(['config', 'delete', alt.remote.replace(/:$/, '')]).catch(() => {});
  protokoll({ wer: 'ich', text: `Speicher verbunden: ${ANBIETER[anbieter].name}`, art: 'system' });
  return { ok: true };
}

// Anderer Speicher: gemerkte Ordner verwerfen und Freigabe-Links beenden (sie zeigten sonst auf gleichnamige Dateien woanders)
function speichern(d) {
  if (d) { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(DATEI, JSON.stringify(d)); } else fs.rmSync(DATEI, { force: true });
  aendern('freigaben', (f) => { f.eintraege = []; });
  bus.dispatchEvent(new Event('speicher'));
}

route('GET', '/api/cloud', ({ json }) => {
  const a = auswahl();
  return json(200, {
    aktiv: a ? { anbieter: a.anbieter, name: ANBIETER[a.anbieter].name, papierkorb: !!ANBIETER[a.anbieter].papierkorb } : null,
    lokal: LOKAL,
    anbieter: Object.entries(ANBIETER).map(([id, x]) => ({ id, name: x.name, typ: x.typ, token: !!x.token, felder: x.felder })),
  });
});

route('POST', '/api/cloud/verbinden', async ({ req, body, json }) => {
  if (braucheEntsperrt(req, json)) return;
  const b = await body();
  const a = Object.hasOwn(ANBIETER, b.anbieter) ? ANBIETER[b.anbieter] : null;
  if (!a) return json(400, { fehler: 'Unbekannter Anbieter' });
  const w = werte(a, b.felder);
  const vorgang = { remote: `signalbox-${crypto.randomBytes(4).toString('hex')}`, anbieter: b.anbieter, mitToken: !!w.token };
  try {
    const aus = await rclone(['config', 'create', vorgang.remote, a.typ, ...Object.entries(w).map(([k, v]) => `${k}=${v}`), '--obscure', '--non-interactive'], 300000);
    return json(200, await fragen(vorgang, aus));
  } catch (e) {
    await rclone(['config', 'delete', vorgang.remote]).catch(() => {});
    throw e;
  }
});

route('POST', '/api/cloud/code', async ({ req, body, json }) => {
  if (braucheEntsperrt(req, json)) return;
  const b = await body();
  const v = offen.get(b.vorgang);
  const code = String(b.code ?? '').trim();
  if (!v) return json(410, { fehler: 'Abgelaufen. Bitte noch einmal verbinden.' });
  if (!code || /[\x00-\x1f]/.test(code)) return json(400, { fehler: 'Code fehlt' });
  offen.delete(b.vorgang);
  try {
    const aus = await rclone(['config', 'update', v.remote, '--continue', '--state', v.state, '--result', code, '--non-interactive'], 180000);
    return json(200, await fragen(v, aus));
  } catch (e) {
    await rclone(['config', 'delete', v.remote]).catch(() => {});
    throw e;
  }
});

route('POST', '/api/cloud/trennen', async ({ req, json }) => {
  if (braucheEntsperrt(req, json)) return;
  const a = auswahl();
  if (a) {
    speichern(null);
    await rclone(['config', 'delete', a.remote.replace(/:$/, '')]).catch(() => {});
    protokoll({ wer: 'ich', text: `Speicher getrennt: ${ANBIETER[a.anbieter].name}`, art: 'system' });
  }
  return json(200, { ok: true });
});

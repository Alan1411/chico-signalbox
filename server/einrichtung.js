// Ersteinrichtung im Browser (und in der Windows-App über den Browser): Name, Passwort, 2FA und Module.
// Gilt nur, solange es noch kein Passwort gibt. Mit eigener Domain braucht man zusätzlich den Einmal-Code, den setup.js
// im Terminal zeigt (sonst könnte der Erste, der die Adresse öffnet, den Server übernehmen).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { route } from './router.js';
import { DATA, STANDARD, DATEIEN } from './store.js';
import { KONFIG, KONFIG_DATEI, MODULE, modulAn, pfad } from './konfig.js';
import { LOGIN, OEFFENTLICH, HOST, zugangLesen, zugangAendern, sitzungAnlegen, passwortHash, base32, totpPruefen, cookieFuer } from './login.js';

const TOKEN_DATEI = path.join(DATA, 'einrichtung.token');
export const noetig = () => LOGIN && !zugangLesen().passwort;

/** Einmal-Code für die Domain-Einrichtung (legt ihn an, falls setup.js es nicht getan hat). */
export function tokenHolen() {
  if (!OEFFENTLICH || !noetig()) return '';
  try { return fs.readFileSync(TOKEN_DATEI, 'utf8').trim(); } catch {}
  const t = crypto.randomBytes(18).toString('base64url');
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(TOKEN_DATEI, t + '\n', { mode: 0o600 });
  return t;
}
/** Zeile fürs Start-Protokoll des Servers: wo die Einrichtung ist. */
export function einrichtungsHinweis(port) {
  if (!noetig()) return '';
  const t = tokenHolen();
  return `Ersteinrichtung: ${OEFFENTLICH ? `https://${HOST}` : `http://localhost:${port}`}/einrichtung.html${t ? `?code=${t}` : ''}`;
}

const gleich = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
let fehlversuche = 0;

// Module, die die Einrichtung anbietet: ohne die, die zusätzliche Dateien/Zugänge brauchen (Praktikum-Check, Sicherung)
const wahl = () => Object.entries(MODULE).filter(([, m]) => !m.aus && (OEFFENTLICH || !m.server)).map(([id, m]) => ({ id, name: m.name, server: !!m.server, an: modulAn(id) }));

route('GET', '/api/einrichtung/status', async ({ json }) => json(200, { noetig: noetig(), domain: OEFFENTLICH, sprache: KONFIG.sprache, module: noetig() ? wahl() : [] }));

route('POST', '/api/einrichtung/2fa', async ({ json }) => {
  if (!noetig()) return json(403, { fehler: 'Schon eingerichtet' });
  const geheimnis = base32(crypto.randomBytes(20));
  return json(200, { geheimnis });
});

route('POST', '/api/einrichtung', async ({ req, res, body, json }) => {
  if (!noetig()) return json(403, { fehler: 'Schon eingerichtet' });
  if (fehlversuche >= 10) return json(429, { fehler: 'Zu viele Fehlversuche. Server neu starten.' });
  const b = await body(16384);
  if (OEFFENTLICH && !gleich(b.code || '', tokenHolen())) { fehlversuche++; return json(403, { fehler: 'Einmal-Code falsch (steht im Terminal bei setup.js)' }); }
  const passwort = String(b.passwort || '');
  if (passwort.length < 12) return json(400, { fehler: 'Das Passwort braucht mindestens 12 Zeichen.' });
  let zwei = null;
  if (OEFFENTLICH || b.geheimnis) {
    const schritt = /^[A-Z2-7]{32}$/.test(b.geheimnis || '') ? totpPruefen(b.geheimnis, String(b.zweiFaktorCode || '')) : null;
    if (schritt === null) return json(400, { fehler: 'Der 2FA-Code aus der App passt nicht (Uhrzeit am Handy prüfen).' });
    zwei = { geheimnis: b.geheimnis, letzterSchritt: schritt };
  }
  const name = String(b.name || '').trim().slice(0, 60) || 'Ich';

  // Konfiguration: nur ausgewählte Module und Pfade, alles andere bleibt
  const k = { ...KONFIG, name, sprache: b.sprache === 'de' ? 'de' : 'en' };
  k.pfade = {
    projektordner: String(b.projektordner || '').split(';').map((s) => s.trim()).filter(Boolean).slice(0, 20),
    obsidianVault: String(b.vault || '').trim(),
  };
  k.module = { ...KONFIG.module };
  for (const { id } of wahl()) if (typeof b.module?.[id] === 'boolean') k.module[id] = b.module[id];
  Object.assign(KONFIG, k); // gilt sofort; Dienste, die beim Start laufen (Wächter, Besucher, Briefing), brauchen einen Neustart
  fs.writeFileSync(KONFIG_DATEI, JSON.stringify(k, null, 2) + '\n', { mode: 0o600 });

  fs.mkdirSync(DATA, { recursive: true });
  for (const n of DATEIEN) {
    const datei = path.join(DATA, `${n}.json`);
    if (fs.existsSync(datei)) continue;
    const inhalt = structuredClone(STANDARD[n]);
    if (n === 'einstellungen') {
      inhalt.pfade.projektordner = k.pfade.projektordner.map(pfad);
      inhalt.pfade.obsidianVault = k.pfade.obsidianVault ? pfad(k.pfade.obsidianVault) : '';
      inhalt.zwischenablage.aktiv = !!k.module.zwischenablage;
      inhalt.sprache = k.sprache;
    }
    fs.writeFileSync(datei, JSON.stringify(inhalt, null, 2) + '\n', { flag: 'wx' });
  }

  // Login anlegen und gleich anmelden (ein zweiter Aufruf kommt nicht mehr durch: noetig() ist dann falsch)
  const token = zugangAendern((z) => {
    if (z.passwort) return null;
    z.version = 1; z.passwort = passwortHash(passwort); z.totp = zwei;
    return sitzungAnlegen(z, { name: 'Browser', art: 'browser' });
  });
  if (!token) return json(403, { fehler: 'Schon eingerichtet' });
  try { fs.unlinkSync(TOKEN_DATEI); } catch {}
  res.setHeader('set-cookie', cookieFuer(token));
  const neustart = OEFFENTLICH && ['waechter', 'besucher', 'briefing'].some((id) => k.module[id]);
  return json(200, { ok: true, neustart });
});

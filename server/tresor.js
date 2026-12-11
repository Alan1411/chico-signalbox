// Gemeinsamer Zustand fürs „Entsperren“ (Passwort + 2FA noch einmal, siehe entsperren.js).
// Gilt für alles, was deinen Rechner oder Geheimnisse berührt: Terminal, Remote-Desktop, Anmeldedaten, Zugang (API-Schlüssel, Geräte), Sicherungen.
// - Nur im Arbeitsspeicher, pro Sitzung, bis KZ_ENTSPERREN_IDLE_MS (Standard 15 Minuten) ohne Aktion. Neustart sperrt alles.
// - Ausnahme: Eine App-Sitzung (die Windows-App) kann dauerhaft entsperrt werden, einmal mit Passwort + 2FA (entsperren.js, login.js).
//   Das Merkmal steht in zugang.json an der Sitzung und überlebt Neustarts; es endet mit „Sperren“ oder wenn die Sitzung weg ist.
// - API-Schlüssel (PC-Brücke, kz.js, KIs) kommen hier nie durch, egal ob entsperrt.
// - Ohne KZ_HOST (lokal am PC, kein Login) gibt es nichts zu entsperren: alles ist frei.
// Absichtlich ohne Import von login.js, damit login.js diese Wächter benutzen kann, ohne dass ein Kreis entsteht.
import { bus } from './router.js';
import { erlaubt } from './sicherheit.js';

const AN = !!process.env.KZ_HOST;
export const IDLE = Number(process.env.KZ_ENTSPERREN_IDLE_MS || process.env.KZ_TERMINAL_IDLE_MS) || 15 * 60 * 1000; // KZ_TERMINAL_IDLE_MS: alter Name
const bis = new Map(); // Sitzungs-ID → bis wann (ms)
const dauerhaft = new Set(); // Sitzungs-IDs, die ohne Leerlauf entsperrt bleiben

export const istDauerhaft = (sid) => AN && dauerhaft.has(sid) && erlaubt('dauerhaft');
export const istEntsperrt = (sid) => !AN || istDauerhaft(sid) || (bis.get(sid) || 0) > Date.now();
export const entsperren = (sid) => { bis.set(sid, Date.now() + IDLE); };
export const dauerhaftEntsperren = (sid) => { dauerhaft.add(sid); bis.delete(sid); };
// Nur echte Aktionen verlängern (Eingaben, Klicks), nie reines Nachfragen nach dem Status
export const verlaengern = (sid) => { if (AN && !istDauerhaft(sid) && istEntsperrt(sid)) bis.set(sid, Date.now() + IDLE); };
export const entsperrteIds = () => [...new Set([...bis.keys(), ...dauerhaft])];

// Abgelaufene entfernen und melden (Aufrufer sperrt dann)
export function abgelaufene() {
  const jetzt = Date.now();
  const weg = [];
  for (const [sid, t] of bis) if (t <= jetzt) { bis.delete(sid); weg.push(sid); }
  return weg;
}

// Sperrt eine Sitzung und sagt es offenen Terminals und Remote-Desktops, damit sie sofort zugehen
export function sperren(sid, grund = 'Gesperrt') {
  bis.delete(sid);
  dauerhaft.delete(sid);
  bus.dispatchEvent(Object.assign(new Event('gesperrt'), { ids: [sid], grund }));
}

// Dasselbe für WebSocket-Verbindungen (Terminal, Remote-Desktop): darf diese Sitzung gerade durch?
export const darfWebSocket = (req) => !AN || !!(req.sitzung && req.sitzung.art !== 'schluessel' && istEntsperrt(req.sitzung.id));

// Wächter für Routen: true = Anfrage ist schon beantwortet (abgewiesen)
export function braucheEntsperrt(req, json, { verlaengern: laenger = true } = {}) {
  if (!AN) return false;
  if (!req.sitzung || req.sitzung.art === 'schluessel') {
    json(403, { fehler: 'Das gibt es nur mit Browser- oder App-Anmeldung, nicht mit API-Schlüsseln.' });
    return true;
  }
  if (!istEntsperrt(req.sitzung.id)) {
    json(403, { fehler: 'Gesperrt. Zum Entsperren Passwort und 2FA-Code eingeben.', gesperrt: true });
    return true;
  }
  if (laenger) verlaengern(req.sitzung.id);
  return false;
}

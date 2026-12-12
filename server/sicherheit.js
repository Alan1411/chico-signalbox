// Sicherheits-Schalter (data/sicherheit.json). Alles Heikle ist bei einer neuen Installation AUS.
// Eine Installation, in der es beim ersten Start mit diesem Stand schon Anmeldungen gibt, behält alles eingeschaltet.
// Bewusst nicht in einstellungen.json: die lässt sich mit API-Schlüsseln (kz.js, KIs) ändern. Hier schreibt nur
// POST /api/sicherheit (entsperren.js), und das verlangt das Entsperren. Ohne KZ_HOST (lokal) wirken die Schalter nicht.
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './store.js';

const AN = !!process.env.KZ_HOST;
const DATEI = path.join(DATA, 'sicherheit.json');
const NEU = { hello: false, fern: false, dauerhaft: false, appStunden: 24, ntfy: '' };
const BESTAND = { hello: true, fern: true, dauerhaft: true, appStunden: 0 };
export const STUNDEN = [0, 1, 8, 24, 168]; // 0 = Windows-App läuft nicht extra ab (nur 90 Tage ohne Nutzung)

export function sicherheit() {
  try { return { ...NEU, ...JSON.parse(fs.readFileSync(DATEI, 'utf8')) }; } catch { return { ...NEU }; }
}
export const erlaubt = (was) => !AN || sicherheit()[was] === true;

export function speichern(werte) {
  fs.mkdirSync(DATA, { recursive: true });
  const tmp = `${DATEI}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(werte, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, DATEI);
}

// Sitzung abgelaufen? Für die Windows-App zusätzlich die eingestellte Höchstdauer ab dem Anmelden.
export function abgelaufen(s) {
  if (s.ablauf && Date.parse(s.ablauf) < Date.now()) return true;
  if (s.art !== 'app' || !String(s.name).startsWith('Windows-App')) return false;
  const h = sicherheit().appStunden;
  return h > 0 && Date.now() - Date.parse(s.erstellt) > h * 3600e3;
}

// Einmal beim ersten Start festhalten, ob das eine neue oder eine bestehende Installation ist
if (AN && !fs.existsSync(DATEI)) {
  try {
    const zugang = path.join(DATA, 'zugang.json');
    const genutzt = fs.existsSync(zugang) && JSON.parse(fs.readFileSync(zugang, 'utf8')).sitzungen?.length > 0;
    speichern(genutzt ? BESTAND : NEU);
  } catch (e) { console.error('Sicherheits-Einstellungen:', e.message); } // kaputte Datei: alles bleibt aus
}

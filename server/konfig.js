// Alles Persönliche und die Betriebsart stehen in config.json (nicht in Git, angelegt von setup.js; Vorlage: config.example.json).
// Muss vor allem anderen geladen werden: modus/port/domain werden zu den Umgebungsvariablen, die der Server schon kennt.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const KONFIG_DATEI = process.env.KZ_CONFIG || path.join(ROOT, 'config.json');

function lesen() {
  // Tests dürfen nie von der Konfiguration des Rechners abhängen
  if (process.env.NODE_TEST_CONTEXT && !process.env.KZ_CONFIG) return {};
  if (!fs.existsSync(KONFIG_DATEI)) return { modus: 'lokal' }; // ohne config.json: lokal, mit Login (Ersteinrichtung im Browser)
  try { return JSON.parse(fs.readFileSync(KONFIG_DATEI, 'utf8').replace(/^﻿/, '')); } catch (e) {
    throw new Error(`${KONFIG_DATEI} ist kaputt: ${e.message}`);
  }
}
export const KONFIG = lesen();

// Eine ausdrücklich leer gesetzte Variable bleibt leer (so schaltet die PC-Brücke KZ_HOST ab)
const setze = (name, wert) => { if (wert && process.env[name] === undefined) process.env[name] = String(wert); };
setze('KZ_PORT', KONFIG.port);
if (KONFIG.modus === 'domain') setze('KZ_HOST', KONFIG.domain);
if (KONFIG.modus === 'lokal') setze('KZ_LOGIN', '1');

export const NAME = KONFIG.name || 'Ich';
/** „~/…“ in Pfaden der config.json meint den eigenen Benutzerordner. */
export const pfad = (p) => path.normalize(String(p).replace(/^~(?=[\\/]|$)/, () => process.env.USERPROFILE || process.env.HOME || ''));

// Alles außer dem Kern (Übersicht, Projekte, Eingang, Einstellungen). Fehlt der Eintrag in config.json, ist das Modul an
// (so bleibt eine bestehende Installation, wie sie ist). Ausnahme: der Praktikum-Check muss ausdrücklich eingeschaltet werden.
// server = braucht den Betrieb mit eigener Domain und wird im lokalen Modus ausgeblendet.
export const MODULE = {
  laeufe: { name: ['Läufe', 'Runs'], api: ['/api/laeufe'] },
  tokens: { name: ['Tokens', 'Tokens'], api: ['/api/tokens'] },
  statistik: { name: ['Statistiken', 'Statistics'], api: ['/api/statistik'] },
  bewerbungen: { name: ['Bewerbungen', 'Job applications'], api: [] },
  fristen: { name: ['Fristen & Abos', 'Deadlines & subscriptions'], api: [] },
  zwischenablage: { name: ['Zwischenablage & Ablage', 'Clipboard & snippets'], api: ['/api/zwischenablage'] },
  anmeldedaten: { name: ['Anmeldedaten', 'Credentials'], api: ['/api/anmeldedaten'] },
  chats: { name: ['Chats mit Claude am PC', 'Chats with Claude on the PC'], api: ['/api/chat/'] },
  dateien: { name: ['Dateien (Cloud-Speicher über rclone)', 'Files (cloud storage via rclone)'], api: ['/api/dateien', '/api/cloud', '/api/freigaben', '/t/'] },
  rdp: { name: ['Remote-Desktop', 'Remote desktop'], api: ['/api/rdp'], server: true },
  terminal: { name: ['Server-Terminal', 'Server terminal'], api: ['/api/terminal'], server: true },
  waechter: { name: ['Wächter (Angriffserkennung)', 'Guard (attack detection)'], api: ['/api/waechter'], server: true },
  besucher: { name: ['Besucher deiner Webseiten', 'Website visitors'], api: ['/api/besucher'], server: true },
  briefing: { name: ['Morgen-Meldung aufs Handy', 'Morning briefing on your phone'], api: ['/api/briefing'], server: true },
  praktikumCheck: { name: ['Praktikum-Check (liest Gmail)', 'Internship reply check (reads Gmail)'], api: [], server: true, aus: true },
  driveSicherung: { name: ['Tägliche Sicherung auf ein zweites Laufwerk', 'Daily backup to a second drive'], api: [], aus: true },
};

export const modulAn = (id, konfig = KONFIG) => (konfig.modus === 'lokal' && MODULE[id].server ? false : konfig.module?.[id] ?? !MODULE[id].aus);
export const modulGesperrt = (pfad) => Object.keys(MODULE).some((id) => !modulAn(id) && MODULE[id].api.some((a) => pfad.startsWith(a)));

const REITER = [{ id: 'r-praktikum', name: 'Praktikum' }, { id: 'r-ausbildung', name: 'Ausbildung' }, { id: 'r-minijob', name: 'Minijob' }];
export const BEWERBUNGS_REITER = KONFIG.bewerbungsReiter || REITER;

// Was die Oberflächen wissen dürfen (kommt nach der Anmeldung mit /api/alles)
export const fuerOberflaeche = () => ({
  name: KONFIG.name || 'Ich',
  module: Object.fromEntries(Object.keys(MODULE).map((id) => [id, modulAn(id)])),
});

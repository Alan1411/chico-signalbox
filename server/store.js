// Datenschicht: lesbare JSON-Dateien in data/, Backup vor jedem Schreiben,
// atomar (.tmp + rename) und mit Sperrdatei, damit App und kz.js sich nicht überschreiben.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { ORDNER, MUSTER } from './laeufe-scan.js';
import { KONFIG, BEWERBUNGS_REITER, pfad as ausKonfig } from './konfig.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = process.env.KZ_DATA ? path.resolve(process.env.KZ_DATA) : path.join(ROOT, 'data');
const BACKUP = () => path.join(DATA, 'backup');
const BACKUPS_PRO_DATEI = 20;
const VERLAUF_MAX = 5000;

export const DATEIEN = ['projekte', 'eingang', 'ablage', 'zwischenablage', 'verlauf', 'einstellungen', 'meldungen', 'bewerbungen', 'fristen', 'chats'];

const HOME = process.env.USERPROFILE || process.env.HOME || '';
const PREISE_STAND = '2026-12-20'; // hochzählen, wenn sich STANDARD.einstellungen.preise ändert
export const STANDARD = {
  anmeldedaten: { version: 1, eintraege: [] }, // nicht in DATEIEN: server/anmeldedaten.js
  freigaben: { version: 1, eintraege: [] }, // nicht in DATEIEN (enthält die geheimen Link-Token): server/teilen.js
  terminalbefehle: { version: 1, eintraege: [] }, // nicht in DATEIEN: server/terminal.js
  // reiter = die Reiter der Bewerbungen-Seite; jede Bewerbung hat `reiter` = Id oder ''. Vorgaben aus config.json (bewerbungsReiter).
  bewerbungen: { version: 1, reiter: BEWERBUNGS_REITER, eintraege: [] },
  angriffe: { version: 1, eintraege: [] }, // nicht in DATEIEN: server/waechter.js
  fristen: { version: 1, eintraege: [] }, // Fristen & Abos (web/fristen-modell.js), Grundlage des Morgen-Briefings (server/briefing.js)
  chats: { version: 1, eintraege: [] }, // Hello-Claude-Chats: Claude läuft im Hintergrund am PC (server/chats.js)
  projekte: { version: 1, projekte: [] },
  eingang: { version: 1, eintraege: [] },
  ablage: { version: 1, ordner: ['Prompts', 'Befehle', 'Snippets', 'Links'], eintraege: [] },
  zwischenablage: { version: 1, eintraege: [] },
  verlauf: { version: 1, eintraege: [] },
  meldungen: { version: 1, eintraege: [], gesendet: {} }, // für die App (server/meldungen.js)
  einstellungen: {
    version: 1,
    pfade: {
      projektordner: (KONFIG.pfade?.projektordner || [path.join(HOME, 'Documents', 'GitHub')]).map(ausKonfig),
      obsidianVault: ausKonfig(KONFIG.pfade?.obsidianVault || path.join(HOME, 'Documents', 'Obsidian Vault')),
      claudeLogs: path.join(HOME, '.claude', 'projects'),
      codexLogs: path.join(HOME, '.codex', 'sessions'),
      agyLogs: path.join(HOME, '.gemini', 'antigravity-cli'),
    },
    limits: {
      claude: { tag: null, woche: null },
      codex: { tag: null, woche: null },
      antigravity: { tag: null, woche: null },
    },
    // Preis pro 1 Mio. Tokens (Listenpreise der Anthropic-API, platform.claude.com/docs/en/about-claude/pricing, Stand PREISE_STAND).
    // Schlüssel = Modell-Anfang, der längste passende gewinnt. waehrung USD wird mit usdZuEur umgerechnet.
    // Cache schreiben = 1-h-Cache (2× Input): Claude Code schreibt nur den (in Alans Logs 0 Tokens mit 5 min).
    // Haiku 5.5: Preis bis 100k Prompt-Tokens (darüber 5×, pro Anfrage nicht unterscheidbar).
    preise: {
      'claude-fable-5-2': { input: 8, output: 40, cacheWrite: 16, cacheRead: 0.2, waehrung: 'USD' },
      'claude-fable-5-1': { input: 10, output: 50, cacheWrite: 20, cacheRead: 0.25, waehrung: 'USD' },
      'claude-fable-5': { input: 10, output: 50, cacheWrite: 20, cacheRead: 1, waehrung: 'USD' },
      'claude-opus-5-5': { input: 4, output: 20, cacheWrite: 8, cacheRead: 0.2, waehrung: 'USD' },
      'claude-opus-5': { input: 5, output: 25, cacheWrite: 10, cacheRead: 0.5, waehrung: 'USD' },
      'claude-opus-4': { input: 5, output: 25, cacheWrite: 10, cacheRead: 0.5, waehrung: 'USD' },
      'claude-opus-4-1': { input: 15, output: 75, cacheWrite: 30, cacheRead: 1.5, waehrung: 'USD' },
      'claude-opus-4-2025': { input: 15, output: 75, cacheWrite: 30, cacheRead: 1.5, waehrung: 'USD' },
      'claude-sonnet-5-5': { input: 2, output: 10, cacheWrite: 4, cacheRead: 0.1, waehrung: 'USD' },
      'claude-sonnet-5': { input: 2, output: 10, cacheWrite: 4, cacheRead: 0.2, waehrung: 'USD' },
      'claude-sonnet-4': { input: 3, output: 15, cacheWrite: 6, cacheRead: 0.3, waehrung: 'USD' },
      'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheWrite: 0.2, cacheRead: 0.01, waehrung: 'USD' },
      'claude-haiku-4-5': { input: 1, output: 5, cacheWrite: 2, cacheRead: 0.1, waehrung: 'USD' },
    },
    usdZuEur: 0.86,
    zwischenablage: {
      aktiv: true,
      max: 1000,
      ausgeschlosseneApps: ['KeePass.exe', 'KeePassXC.exe', '1Password.exe', 'Bitwarden.exe', 'Dashlane.exe', 'LastPass.exe'],
    },
    theme: 'dunkel',
    farben: {},
    vpsClaude: 'pcAus', // aus | pcAus | immer – wann Claude auf dem VPS den Eingang abarbeitet
    laeufe: { ordner: ORDNER, muster: MUSTER },
    briefing: { aktiv: true, uhrzeit: '07:30' }, // Morgen-Briefing aufs Handy (Europe/Berlin), nur auf dem Internet-Server
  },
};

const klon = (o) => JSON.parse(JSON.stringify(o));
const pfad = (name) => path.join(DATA, `${name}.json`);

// Ältere Daten nannten „den Menschen“ intern anders: einmalig auf `ich` umstellen (Kopie in data/backup/, danach nichts mehr zu tun)
for (const name of [...DATEIEN, 'verlauf-archiv']) {
  const datei = pfad(name);
  try {
    const text = fs.readFileSync(datei, 'utf8');
    const alt = String.fromCharCode(97, 108, 97, 110); // der alte Schlüssel
    if (!text.includes(`"${alt}"`)) continue;
    fs.mkdirSync(path.join(DATA, 'backup'), { recursive: true });
    fs.writeFileSync(path.join(DATA, 'backup', `${name}.vor-umstellung.json`), text);
    fs.writeFileSync(datei, text.replaceAll(`"${alt}"`, '"ich"'));
  } catch { /* Datei fehlt noch */ }
}

export function id(praefix) {
  return `${praefix}-${crypto.randomBytes(4).toString('hex').slice(0, 6)}`;
}
export const jetzt = () => new Date().toISOString();

function schlaf(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// Liest eine Datei. Kaputt oder fehlend → Standardwerte + Fehlertext, nie ein Absturz.
export function lesen(name) {
  const p = pfad(name);
  if (!fs.existsSync(p)) return { daten: klon(STANDARD[name]), fehler: null };
  let text;
  for (let i = 0; ; i++) {
    try { text = fs.readFileSync(p, 'utf8'); break; } catch (e) {
      if (i > 5) return { daten: klon(STANDARD[name]), fehler: `${name}.json nicht lesbar: ${e.message}` };
      schlaf(30);
    }
  }
  try {
    const daten = JSON.parse(text.replace(/^﻿/, ''));
    if (typeof daten !== 'object' || daten === null || Array.isArray(daten)) throw new Error('kein Objekt');
    // fehlende Felder aus dem Standard ergänzen (z. B. neue Einstellungen)
    for (const [k, v] of Object.entries(STANDARD[name])) {
      if (!(k in daten)) daten[k] = klon(v);
      // Listen müssen Listen sein, sonst gilt die Datei als kaputt (und wird nicht überschrieben)
      else if (Array.isArray(v) && !Array.isArray(daten[k])) throw new Error(`„${k}“ ist keine Liste`);
    }
    if (name === 'einstellungen') for (const k of ['pfade', 'limits', 'zwischenablage', 'laeufe', 'briefing'])
      daten[k] = { ...klon(STANDARD.einstellungen[k]), ...daten[k] };
    // neue Standardpreise einmal übernehmen; eigene Einträge (andere Modelle) bleiben
    if (name === 'einstellungen' && daten.preiseStand !== PREISE_STAND) {
      daten.preise = { ...daten.preise, ...klon(STANDARD.einstellungen.preise) };
      daten.preiseStand = PREISE_STAND;
    }
    return { daten, fehler: null };
  } catch (e) {
    return { daten: klon(STANDARD[name]), fehler: `${name}.json ist kaputt (${e.message}). Letzte Sicherung liegt in data/backup/.` };
  }
}

function sichern(name) {
  const p = pfad(name);
  if (!fs.existsSync(p)) return;
  fs.mkdirSync(BACKUP(), { recursive: true });
  const stempel = `${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(2).toString('hex')}`;
  fs.copyFileSync(p, path.join(BACKUP(), `${name}.${stempel}.json`));
  const alte = fs.readdirSync(BACKUP()).filter((f) => f.startsWith(`${name}.`)).sort();
  for (const f of alte.slice(0, Math.max(0, alte.length - BACKUPS_PRO_DATEI))) fs.rmSync(path.join(BACKUP(), f), { force: true });
}

function schreibenRoh(name, daten) {
  fs.mkdirSync(DATA, { recursive: true });
  sichern(name);
  const p = pfad(name);
  const tmp = `${p}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(daten, null, 2) + '\n', 'utf8');
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, p); return; } catch (e) {
      // Windows: Ziel kurz von einem Leser offen → kurz warten
      if (i > 20) { fs.rmSync(tmp, { force: true }); throw e; }
      schlaf(25);
    }
  }
}

// Sperrdatei pro Datei: lesen-ändern-schreiben läuft nie gleichzeitig (App + kz.js).
export function mitSperre(name, fn) {
  fs.mkdirSync(DATA, { recursive: true });
  const sperre = path.join(DATA, `.${name}.lock`);
  for (let i = 0; ; i++) {
    try { fs.writeFileSync(sperre, String(process.pid), { flag: 'wx' }); break; } catch {
      try { if (Date.now() - fs.statSync(sperre).mtimeMs > 5000) { fs.rmSync(sperre, { force: true }); continue; } } catch {}
      if (i > 400) throw new Error(`${name}.json ist gesperrt`);
      schlaf(10);
    }
  }
  try { return fn(); } finally { fs.rmSync(sperre, { force: true }); }
}

export const letzteEigeneSchreibzeit = {};

// Ändert eine Datei sicher. fn bekommt die Daten und ändert sie direkt; Rückgabewert wird durchgereicht.
export function aendern(name, fn) {
  return mitSperre(name, () => {
    const { daten, fehler } = lesen(name);
    // kaputte Datei nicht mit leeren Standardwerten überschreiben
    if (fehler && fs.existsSync(pfad(name))) throw new Error(fehler);
    const ergebnis = fn(daten);
    schreibenRoh(name, daten);
    letzteEigeneSchreibzeit[name] = Date.now();
    return ergebnis;
  });
}

export function protokoll({ wer = 'ich', text, projekt = null, art = 'system', daten = null }) {
  const eintrag = { id: id('v'), zeit: jetzt(), wer, text, projekt, art };
  if (daten) eintrag.daten = daten;
  // Die eigentliche Änderung ist schon gespeichert: ein Verlaufsfehler darf sie nicht als gescheitert melden
  try {
    aendern('verlauf', (v) => {
      v.eintraege.push(eintrag);
      // ältere Einträge ins Archiv, damit verlauf.json klein bleibt
      if (v.eintraege.length > VERLAUF_MAX) {
        const ap = path.join(DATA, 'verlauf-archiv.json');
        let archiv = { version: 1, eintraege: [] };
        if (fs.existsSync(ap)) archiv = JSON.parse(fs.readFileSync(ap, 'utf8')); // kaputtes Archiv → Fehler, nicht überschreiben
        archiv.eintraege.push(...v.eintraege.splice(0, v.eintraege.length - VERLAUF_MAX));
        fs.writeFileSync(ap + '.tmp', JSON.stringify(archiv, null, 2));
        fs.renameSync(ap + '.tmp', ap);
      }
    });
  } catch (e) {
    console.error(`Verlaufseintrag nicht gespeichert (${e.message}): ${text}`);
  }
  return eintrag;
}

// Ganze Datei ersetzen (z. B. beim Wiederherstellen), mit Sperre und Sicherung
export function ersetzen(name, daten) {
  mitSperre(name, () => { schreibenRoh(name, daten); letzteEigeneSchreibzeit[name] = 0; });
}

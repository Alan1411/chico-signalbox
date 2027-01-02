// Logs: Server und PC-Brücke schreiben den ganzen Ablauf in cache/logs/<name>.log: Start, Anfragen mit Dauer, Verbindungen,
// alles von der Konsole, Fehler, Abstürze, Ende.
// Überlebt Neustarts (cache/server.log und cache/bruecke.log beginnen bei jedem Start neu). Höchstens 2 × 5 MB je Datei.
// Geheimnisse und der Benutzerordner werden vor dem Schreiben entfernt, Anfrage-Parameter und Inhalte nie mitgeschrieben.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { format } from 'node:util';
import { ROOT, DATA } from './store.js';

export const ORDNER = process.env.KZ_DATA ? path.join(DATA, 'logs') : path.join(ROOT, 'cache', 'logs');
const MAX = 5 * 1024 * 1024;
const HEIM = new RegExp(os.homedir().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\\|\//g, '(?:\\\\{1,2}|/)'), 'gi');

/** Geheimnisse raus: Bearer-Token, Passwort-Angaben, Zugangsdaten in Adressen, geheime Links, lange Zufallszeichenfolgen, Mailadressen. */
export const saeubern = (text) => String(text)
  .replace(HEIM, '~')
  .replace(/\b(bearer|basic)\s+\S+/gi, '$1 […]')
  .replace(/((?:passwor[dt]|kennwort|secret|token|schluessel|schlüssel|api[-_]?key)["']?\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s,;&}]+)/gi, '$1[…]')
  .replace(/(\/\/)[^/\s:@]+:[^/\s@]+@/g, '$1[…]@')
  .replace(/\/(t|h|kalender)\/[\w-]{16,}/g, '/$1/[…]')
  .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[Mail]')
  .replace(/(?=[\w-]*\d)[\w-]{32,}/g, '[…]');

let datei = null;
let letzte = '';
let letzteZeit = 0;
let gleiche = 0;

export function notieren(stufe, text) {
  if (!datei) return;
  const sauber = saeubern(text).slice(0, 8000).replace(/\r?\n/g, '\n    '); // eine Meldung kann keine fremde Zeile vortäuschen
  const jetzt = Date.now();
  // dieselbe Meldung (z. B. „Keine Verbindung“) höchstens einmal pro Minute
  if (sauber === letzte && jetzt - letzteZeit < 60000) { gleiche++; return; }
  const vorher = gleiche ? `    (${gleiche}× wiederholt)\n` : '';
  [letzte, letzteZeit, gleiche] = [sauber, jetzt, 0];
  try {
    if (fs.statSync(datei, { throwIfNoEntry: false })?.size > MAX) fs.renameSync(datei, datei.replace(/\.log$/, '.alt.log'));
    fs.appendFileSync(datei, `${vorher}${new Date(jetzt).toISOString()} ${stufe.padEnd(6)} ${sauber}\n`, { mode: 0o600 });
  } catch { /* Platte voll oder gesperrt: das Loggen darf nie etwas kaputt machen */ }
}

// Was im Takt kommt, steht nur ab und zu im Log
const gesehen = new Map();
export function selten(schluessel, ms) {
  const jetzt = Date.now();
  if (jetzt - (gesehen.get(schluessel) ?? -Infinity) < ms) return false;
  if (gesehen.size > 1000) gesehen.clear();
  gesehen.set(schluessel, jetzt);
  return true;
}

/** Fehler mit Aufrufstapel, wenn es ein Programmfehler ist; eine erwartete Meldung (new Error('…')) bleibt eine Zeile. */
export const fehlerText = (e) => (e?.constructor === Error || !e?.stack ? String(e?.message ?? e) : e.stack);

export function logStarten(name) {
  try { fs.mkdirSync(ORDNER, { recursive: true, mode: 0o700 }); } catch { return; }
  datei = path.join(ORDNER, `${name}.log`);
  for (const [art, stufe] of [['log', 'info'], ['info', 'info'], ['warn', 'warn'], ['error', 'FEHLER']]) {
    const original = console[art].bind(console);
    console[art] = (...a) => { original(...a); notieren(stufe, format(...a)); };
  }
  process.on('uncaughtExceptionMonitor', (e) => notieren('ABSTURZ', e?.stack || e)); // der Absturz selbst läuft normal weiter
  process.on('exit', (code) => notieren('info', `Ende: ${name}${code ? ` (Code ${code})` : ''}`)); // fehlt die Zeile: hart beendet
  notieren('info', `Start: ${name}, Version ${version()}, Node ${process.versions.node}, ${process.platform} ${os.release()} ${process.arch}`);
}

export function version() {
  for (const [d, muster] of [['VERSION', /(.+)/], ['windows-app/Cargo.toml', /^version = "(.+)"/m]]) {
    try { return muster.exec(fs.readFileSync(path.join(ROOT, d), 'utf8'))[1].trim(); } catch { /* nächste Quelle */ }
  }
  return '?';
}

/** Alle Logs dieses Ordners als ein Text (je Datei das Ende), zum Herunterladen. */
export function alleLogs() {
  let namen = [];
  try { namen = fs.readdirSync(ORDNER).filter((n) => n.endsWith('.log')).sort(); } catch { /* noch keine */ }
  const teile = namen.map((n) => `===== ${n} =====\n${fs.readFileSync(path.join(ORDNER, n), 'utf8').slice(-MAX)}`);
  return `Chico Signalbox ${version()}, Node ${process.versions.node}, ${process.platform} ${os.release()}, ${new Date().toISOString()}\n\n${teile.join('\n')}`;
}

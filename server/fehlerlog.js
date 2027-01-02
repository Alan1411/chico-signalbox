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

const STUFEN = { debug: 'DEBUG', info: 'INFO', warn: 'WARN', FEHLER: 'ERROR', ABSTURZ: 'FATAL' };
let name = '';
/** Ortszeit mit Abstand zu UTC, gleich wie in der App: so lassen sich die Logs mehrerer Rechner nebeneinanderlegen */
function zeitstempel(d) {
  const z = (n, l = 2) => String(n).padStart(l, '0');
  const o = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}.${z(d.getMilliseconds(), 3)} ${o < 0 ? '-' : '+'}${z(Math.trunc(Math.abs(o) / 60))}:${z(Math.abs(o) % 60)}`;
}

/** Eine Zeile: Zeit, Stufe, Programm[Prozess], Teil, Text */
export function notieren(stufe, text, teil = 'main') {
  if (!datei) return;
  const sauber = saeubern(text).slice(0, 8000).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, (c) => (c === '\r' ? c : '')).replace(/\r?\n/g, '\n    '); // eine Meldung kann keine fremde Zeile vortäuschen
  const jetzt = Date.now();
  // dieselbe Meldung (z. B. „Keine Verbindung“) höchstens einmal pro Minute
  if (sauber === letzte && jetzt - letzteZeit < 60000) { gleiche++; return; }
  const vorher = gleiche ? `    (${gleiche}× wiederholt)\n` : '';
  [letzte, letzteZeit, gleiche] = [sauber, jetzt, 0];
  try {
    if (fs.statSync(datei, { throwIfNoEntry: false })?.size > MAX) fs.renameSync(datei, datei.replace(/\.log$/, '.alt.log'));
    fs.appendFileSync(datei, `${vorher}${zeitstempel(new Date(jetzt))} ${(STUFEN[stufe] || stufe).padEnd(5)} ${name}[${process.pid}] ${teil.padEnd(8)} ${sauber}\n`, { mode: 0o600 });
  } catch { /* Platte voll oder gesperrt: das Loggen darf nie etwas kaputt machen */ }
}

/** Fehler mit Aufrufstapel, wenn es ein Programmfehler ist; eine erwartete Meldung (new Error('…')) bleibt eine Zeile. */
export const fehlerText = (e) => (e?.constructor === Error || !e?.stack ? String(e?.message ?? e) : e.stack);

export function logStarten(programm) {
  name = programm;
  try { fs.mkdirSync(ORDNER, { recursive: true, mode: 0o700 }); } catch { return; }
  datei = path.join(ORDNER, `${name}.log`);
  for (const [art, stufe] of [['log', 'info'], ['info', 'info'], ['warn', 'warn'], ['error', 'FEHLER']]) {
    const original = console[art].bind(console);
    console[art] = (...a) => { original(...a); notieren(stufe, format(...a).replace(/^\d+\.\d+\.\d{4}, [\d:]+\s+/, '')); }; // die PC-Brücke setzt selbst eine Zeit davor
  }
  process.on('uncaughtExceptionMonitor', (e) => notieren('ABSTURZ', e?.stack || e)); // der Absturz selbst läuft normal weiter
  process.on('exit', (code) => notieren('info', `Ende: ${name}${code ? ` (Code ${code})` : ''}`)); // fehlt die Zeile: hart beendet
  const gb = (n) => (n / 2 ** 30).toFixed(1);
  notieren('info', `Start: ${name}, Version ${version()}, Node ${process.versions.node}, ${process.platform} ${os.release()} ${process.arch}`);
  notieren('info', `${os.cpus().length} Kerne (${os.cpus()[0]?.model.trim() || '?'}), Speicher ${gb(os.freemem())} von ${gb(os.totalmem())} GB frei, Rechner an seit ${Math.round(os.uptime() / 3600)} h, Zeitzone ${Intl.DateTimeFormat().resolvedOptions().timeZone}`, 'system');
  // Lebenszeichen: zeigt Speicherlecks und wann ein Programm verschwunden ist
  setInterval(() => notieren('debug', `läuft seit ${Math.round(process.uptime() / 60)} min, Speicher ${Math.round(process.memoryUsage().rss / 2 ** 20)} MB`, 'system'), 300000).unref();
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

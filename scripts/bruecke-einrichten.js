#!/usr/bin/env node
// PC-Brücke einrichten / Set up the PC bridge.
//   node scripts/bruecke-einrichten.js [--sprache de|en]
//   --auto: ohne Fragen (Windows-App), Werte aus KZ_SERVER, KZ_SCHLUESSEL und KZ_AUTOSTART=1
// Verbindet diesen PC mit deiner Chico Signalbox (lokal oder auf dem Server): Adresse und API-Schlüssel prüfen,
// in .env speichern, auf Wunsch Autostart einrichten und die Brücke starten. Mehrfach ausführbar.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import readline from 'node:readline';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { autostartUnix, startenOhneDienst, weckenUnix } from './bruecke-unix.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENV = path.join(ROOT, '.env');
const sprache = process.argv.includes('--sprache') ? process.argv[process.argv.indexOf('--sprache') + 1] : '';
const EN = sprache !== 'de';
const AUTO = process.argv.includes('--auto');
const T = (de, en) => (EN ? en : de);

const TTY = !!process.stdin.isTTY;
let stumm = false;
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: TTY });
const schreibe = rl._writeToOutput?.bind(rl);
if (schreibe) rl._writeToOutput = (s) => { if (!stumm) schreibe(s); };
const zeilen = [], wartende = [];
let ende = false;
rl.on('line', (z) => (wartende.length ? wartende.shift()(z) : zeilen.push(z)));
rl.on('close', () => { ende = true; for (const w of wartende.splice(0)) w(null); });
const zeile = () => (zeilen.length ? Promise.resolve(zeilen.shift()) : ende ? Promise.resolve(null) : new Promise((ok) => wartende.push(ok)));
async function frage(text, vorgabe = '') {
  process.stdout.write(`${text}${vorgabe ? ` [${vorgabe}]` : ''}: `);
  const z = await zeile();
  if (!TTY) process.stdout.write('\n');
  return (z ?? '').trim() || vorgabe;
}
async function jaNein(text, vorgabe = false) {
  const a = (await frage(`${text} (${vorgabe ? T('J/n', 'Y/n') : T('j/N', 'y/N')})`)).toLowerCase();
  return a ? /^(j|y)/.test(a) : vorgabe;
}
async function geheim(text) {
  process.stdout.write(`${text}: `);
  stumm = true;
  const z = await zeile();
  stumm = false;
  process.stdout.write('\n');
  return (z ?? '').trim();
}
const abbruch = (text) => { console.error(`\n${text}`); process.exit(1); };

// Windows: Verknüpfung im Autostart-Ordner, startet Brücke und Zwischenablage-Wächter ohne Fenster bei jeder Anmeldung
function autostartAnlegen(port) {
  const node = process.execPath;
  const q = (s) => `""${s}""`;
  const vbs = ['Set s = CreateObject("WScript.Shell")', `s.CurrentDirectory = "${ROOT}"`,
    `s.Run "${q(node)} ${q(path.join(ROOT, 'scripts', 'bruecke.js'))}", 0`,
    `s.Run "powershell -NoProfile -STA -ExecutionPolicy Bypass -File ${q(path.join(ROOT, 'scripts', 'zwischenablage.ps1'))} -Port ${port}", 0`];
  const datei = path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Chico-Signalbox-Bruecke.vbs');
  fs.writeFileSync(datei, '﻿' + vbs.join('\r\n') + '\r\n', 'utf16le');
  console.log(T(`✓ Autostart angelegt: ${datei}`, `✓ Autostart created: ${datei}`));
}

// die App legt damit den Autostart einer schon eingerichteten Brücke nach
if (process.argv.includes('--nur-autostart')) {
  const env = fs.existsSync(ENV) ? fs.readFileSync(ENV, 'utf8') : '';
  if (env && process.platform === 'win32') autostartAnlegen(Number(/^KZ_PORT=(\d+)/m.exec(env)?.[1] || 4321));
  process.exit(0);
}

// Linux/macOS: die App startet so eine eingerichtete Brücke, die gerade nicht läuft
if (process.argv.includes('--wecken')) {
  const env = fs.existsSync(ENV) ? fs.readFileSync(ENV, 'utf8') : '';
  if (env && process.platform !== 'win32') await weckenUnix(ROOT, Number(/^KZ_PORT=(\d+)/m.exec(env)?.[1] || 4321));
  process.exit(0);
}

// bestehende .env lesen (andere Zeilen bleiben)
const alt = {};
if (fs.existsSync(ENV)) for (const z of fs.readFileSync(ENV, 'utf8').split(/\r?\n/)) { const m = z.match(/^\s*([A-Z_]+)\s*=\s*(.*)$/); if (m) alt[m[1]] = m[2]; }

const frei = (port) => new Promise((ok) => { const s = net.createServer().once('error', () => ok(false)).listen(port, '127.0.0.1', () => s.close(() => ok(true))); });

console.log(T('\nPC-Brücke einrichten\n', '\nSet up the PC bridge\n'));
console.log(T('Du brauchst die Adresse deiner Chico Signalbox und einen API-Schlüssel\n(im Browser: Einstellungen → Zugang → neuen Schlüssel anlegen, oder bei der Einrichtung auf dem Server).\n',
  'You need the address of your Chico Signalbox and an API key\n(in the browser: Settings → Access → create a new key, or during setup on the server).\n'));

let server = (AUTO ? process.env.KZ_SERVER || '' : await frage(T('Adresse (z. B. https://kz.example.com oder http://localhost:4400)', 'Address (e.g. https://kz.example.com or http://localhost:4400)'), alt.KZ_SERVER || '')).replace(/\/+$/, '');
if (!/^https?:\/\/[^\s/]+/.test(server)) abbruch(T('Das ist keine gültige Adresse (mit http:// oder https://).', 'That is not a valid address (with http:// or https://).'));
let schluessel = AUTO ? process.env.KZ_SCHLUESSEL : await geheim(T(`API-Schlüssel${alt.KZ_SCHLUESSEL ? ' (leer = bisherigen behalten)' : ''}`, `API key${alt.KZ_SCHLUESSEL ? ' (empty = keep the current one)' : ''}`));
if (!schluessel) schluessel = alt.KZ_SCHLUESSEL || '';
if (!schluessel) abbruch(T('Ohne Schlüssel geht es nicht.', 'It does not work without a key.'));

// Prüfen: Erreichbarkeit und Schlüssel
try {
  const r = await fetch(`${server}/api/alles`, { headers: { authorization: `Bearer ${schluessel}` }, signal: AbortSignal.timeout(15000) });
  if (r.status === 401 || r.status === 403) abbruch(T('Der Server ist erreichbar, aber der Schlüssel wird nicht angenommen. Nichts gespeichert.', 'The server is reachable, but the key is not accepted. Nothing saved.'));
  if (!r.ok) abbruch(T(`Der Server antwortet mit Fehler ${r.status}. Nichts gespeichert.`, `The server answers with error ${r.status}. Nothing saved.`));
  console.log(T('✓ Verbindung und Schlüssel passen', '✓ Connection and key are fine'));
} catch (e) {
  abbruch(T(`Server nicht erreichbar (${e.cause?.code || e.message}). Nichts gespeichert.`, `Server not reachable (${e.cause?.code || e.message}). Nothing saved.`));
}

// Die Brücke lauscht lokal für den Zwischenablage-Wächter; läuft dort schon etwas anderes, anderen Port nehmen
let port = Number(alt.KZ_PORT || 4321);
if (AUTO && alt.KZ_SERVER && process.platform === 'win32') spawnSync('cmd.exe', ['/c', '.\\stop.bat'], { cwd: ROOT, stdio: 'ignore', windowsHide: true });
if (AUTO) {
  if (!alt.KZ_SERVER) while (port < 4330 && !(await frei(port))) port++;
} else if (!(await frei(port)) && !alt.KZ_PORT) {
  const vorschlag = [4322, 4323, 4324, 4325].find((p) => p !== port) || 4322;
  console.log(T(`Port ${port} ist auf diesem PC schon belegt (vielleicht läuft hier schon eine Chico Signalbox).`, `Port ${port} is already in use on this PC (maybe another Chico Signalbox is running).`));
  port = Number(await frage(T('Anderer Port für die Brücke', 'Other port for the bridge'), String(vorschlag)));
}
if (!(port >= 1024 && port <= 65535)) abbruch(T('Der Port muss zwischen 1024 und 65535 liegen.', 'The port must be between 1024 and 65535.'));

// .env schreiben (andere Einträge bleiben)
const neu = { ...alt, KZ_SERVER: server, KZ_SCHLUESSEL: schluessel };
if (port !== 4321 || alt.KZ_PORT) neu.KZ_PORT = String(port);
fs.writeFileSync(ENV, Object.entries(neu).map(([k, v]) => `${k}=${v}`).join('\n') + '\n', { mode: 0o600 });
console.log(T(`✓ Gespeichert: ${ENV}`, `✓ Saved: ${ENV}`));

const node = process.execPath;
if (process.platform === 'win32') {
  if (AUTO ? process.env.KZ_AUTOSTART === '1' : await jaNein(T('\nBrücke beim Anmelden automatisch starten?', '\nStart the bridge automatically at login?'), false)) {
    autostartAnlegen(port);
  }
  if (AUTO ? process.env.KZ_START !== '0' : await jaNein(T('Brücke jetzt starten?', 'Start the bridge now?'), true)) {
    // nicht „detached“: dann hätte cmd keine Konsole und jedes PowerShell darin ein eigenes sichtbares Fenster.
    // Brücke und Wächter startet start.bat selbst als eigene Prozesse, sie laufen weiter.
    spawnSync('cmd.exe', ['/c', '.\\start.bat'], { cwd: ROOT, stdio: 'ignore', windowsHide: true });
    console.log(T('✓ Gestartet (start.bat). Beenden mit stop.bat. Log: cache\\bruecke.log', '✓ Started (start.bat). Stop with stop.bat. Log: cache\\bruecke.log'));
  } else console.log(T('Später starten: start.bat doppelklicken.', 'Start later: double-click start.bat.'));
} else {
  const dienst = (AUTO ? process.env.KZ_AUTOSTART === '1' : await jaNein(T('\nBrücke beim Anmelden automatisch starten?', '\nStart the bridge automatically at login?'), false)) && autostartUnix(ROOT);
  if (dienst) console.log(T(`✓ Autostart angelegt und gestartet: ${dienst}`, `✓ Autostart created and started: ${dienst}`));
  else if (AUTO ? process.env.KZ_START !== '0' : await jaNein(T('Brücke jetzt starten?', 'Start the bridge now?'), true)) {
    startenOhneDienst(ROOT);
    console.log(T('✓ Gestartet. Log: cache/bruecke.log', '✓ Started. Log: cache/bruecke.log'));
  } else console.log(T('Später starten:  node scripts/bruecke.js', 'Start later:  node scripts/bruecke.js'));
  console.log(T('(Token-Zahlen gehen überall; Zwischenablage und PC-Funktionen sind für Windows gedacht.)', '(Token counts work everywhere; clipboard and PC functions are meant for Windows.)'));
}
rl.close();
process.exit(0);

#!/usr/bin/env node
// Der Befehl `signalbox` auf dem Server: help, info, health, update, restart, stop, logs, uninstall.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { KONFIG } from '../server/konfig.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIENST = 'chico-signalbox';
const LOGS = process.env.KZ_DATA ? path.join(process.env.KZ_DATA, 'logs') : path.join(ROOT, 'cache', 'logs'); // wie server/fehlerlog.js
const T = (de, en) => (KONFIG.sprache === 'de' ? de : en);

// Damit man überall `signalbox update` tippen kann
export function befehlAnlegen(heim = os.homedir()) {
  const datei = path.join(heim, '.local', 'bin', 'signalbox');
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  fs.writeFileSync(datei, `#!/bin/sh\nexec "${process.execPath}" "${path.join(ROOT, 'scripts', 'signalbox.js')}" "$@"\n`, { mode: 0o755 });
  return datei;
}

// Laufende Server genau dieses Ordners (ohne Dienst gestartet), nie die einer anderen Installation
export function serverProzesse(proc = '/proc', ordner = ROOT) {
  let ids = [];
  try { ids = fs.readdirSync(proc).filter((n) => /^\d+$/.test(n)); } catch { return []; }
  return ids.filter((id) => {
    try {
      return fs.realpathSync(path.join(proc, id, 'cwd')) === fs.realpathSync(ordner) && fs.readFileSync(path.join(proc, id, 'cmdline'), 'utf8').split('\0').includes('server/index.js');
    } catch { return false; } // fremder Prozess oder gerade beendet
  }).map(Number);
}

const warten = (ms) => new Promise((r) => setTimeout(r, ms));
const lebt = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const dienst = (...args) => spawnSync('systemctl', ['--user', ...args, DIENST], { stdio: 'ignore' }).status === 0;

// Alles von dieser Installation entfernen, auch die Daten. Der Befehl und der Dienst nur, wenn sie zu diesem Ordner gehören.
export function entfernen(ordner = ROOT, heim = os.homedir()) {
  if (!['setup.js', 'server/index.js'].every((f) => fs.existsSync(path.join(ordner, f)))) throw new Error(T(`Das sieht nicht nach Signalbox aus: ${ordner}`, `This does not look like Signalbox: ${ordner}`));
  for (const [datei, inhalt] of [
    [path.join(heim, '.local', 'bin', 'signalbox'), path.join(ordner, 'scripts', 'signalbox.js')],
    [path.join(heim, '.config', 'systemd', 'user', `${DIENST}.service`), `WorkingDirectory=${ordner}\n`],
  ]) if (fs.existsSync(datei) && fs.readFileSync(datei, 'utf8').includes(inhalt)) fs.rmSync(datei);
  fs.rmSync(ordner, { recursive: true, force: true });
}

async function uninstall() {
  if (process.platform !== 'linux') throw new Error(T('Unter Windows: Einstellungen → Apps → Chico Signalbox → Deinstallieren.', 'On Windows: Settings → Apps → Chico Signalbox → Uninstall.'));
  console.log(T(`Das löscht den Server und ALLE Daten in ${ROOT}. Das lässt sich nicht rückgängig machen.`, `This deletes the server and ALL data in ${ROOT}. It cannot be undone.`));
  const frage = readline.createInterface({ input: process.stdin, output: process.stdout });
  const antwort = await frage.question(T('Zum Löschen "ja" tippen: ', 'Type "yes" to delete: '));
  frage.close();
  if (antwort.trim().toLowerCase() !== T('ja', 'yes')) return console.log(T('Abgebrochen, nichts gelöscht.', 'Cancelled, nothing deleted.'));
  const einheit = path.join(os.homedir(), '.config', 'systemd', 'user', `${DIENST}.service`);
  const unser = fs.existsSync(einheit) && fs.readFileSync(einheit, 'utf8').includes(`WorkingDirectory=${ROOT}\n`);
  if (unser) dienst('disable', '--now');
  for (const pid of serverProzesse()) try { process.kill(pid); } catch { /* schon weg */ }
  entfernen();
  if (unser) spawnSync('systemctl', ['--user', 'daemon-reload'], { stdio: 'ignore' });
  console.log(T('✓ Entfernt. Falls du eine Domain eingerichtet hast: deren Block in /etc/caddy/Caddyfile selbst löschen (sudo).', '✓ Removed. If you set up a domain, delete its block in /etc/caddy/Caddyfile yourself (sudo).'));
}

async function neuStarten() {
  if (dienst('is-active') || dienst('is-enabled')) {
    if (!dienst('restart')) throw new Error(T(`Der Dienst startet nicht: journalctl --user -u ${DIENST} -n 30`, `The service does not start: journalctl --user -u ${DIENST} -n 30`));
    return;
  }
  const alte = serverProzesse();
  for (const pid of alte) try { process.kill(pid); } catch { /* schon weg */ }
  for (let i = 0; i < 50 && alte.some(lebt); i++) await warten(100);
  const log = path.join(ROOT, 'server.log');
  const ausgabe = fs.openSync(log, 'w');
  const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, detached: true, stdio: ['ignore', ausgabe, ausgabe], windowsHide: true });
  server.unref();
  for (let i = 0; i < 40; i++) {
    await warten(250);
    if (server.exitCode !== null) break;
    if (fs.readFileSync(log, 'utf8').includes('http://localhost:')) return;
  }
  throw new Error(T('Der Server startet nicht:\n', 'The server does not start:\n') + fs.readFileSync(log, 'utf8').slice(-1500));
}

const port = () => Number(process.env.KZ_PORT || KONFIG.port || 4321);
const adresse = () => (KONFIG.modus === 'domain' && KONFIG.domain ? `https://${KONFIG.domain}` : `http://localhost:${port()}`);
const git = (...args) => spawnSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', timeout: 20000 });
const antwortet = async (url) => { try { await fetch(url, { signal: AbortSignal.timeout(5000), redirect: 'manual' }); return true; } catch { return false; } };

export function hilfe() {
  return [
    ['help', T('diese Übersicht', 'this overview')],
    ['info', T('Version, Adresse, Ordner', 'version, address, folder')],
    ['health', T('prüft, ob alles läuft', 'checks that everything works')],
    ['update', T('neuen Stand holen und neu starten', 'get the latest version and restart')],
    ['restart', T('Server (neu) starten', 'start or restart the server')],
    ['stop', T('Server beenden', 'stop the server')],
    ['logs', T('die letzten Meldungen des Servers', 'latest server messages')],
    ['uninstall', T('alles löschen, auch die Daten', 'delete everything, including data')],
  ].map(([b, text]) => `  signalbox ${b.padEnd(10)} ${text}`).join('\n');
}

export function info() {
  const paket = fs.readFileSync(path.join(ROOT, 'windows-app', 'Cargo.toml'), 'utf8');
  return [
    ['Version', `${/^version = "(.+)"/m.exec(paket)?.[1] || '?'} (${git('log', '-1', '--format=%h, %cs').stdout?.trim() || T('ohne git', 'no git')})`],
    [T('Adresse', 'Address'), adresse()],
    ['Port', port()],
    [T('Ordner', 'Folder'), ROOT],
    [T('Daten', 'Data'), process.env.KZ_DATA || path.join(ROOT, 'data')],
    [T('Start', 'Started by'), dienst('is-active') ? `systemd (${DIENST})` : serverProzesse().length ? T('von Hand', 'hand') : T('läuft nicht', 'not running')],
    ['Node.js', process.versions.node],
  ].map(([k, v]) => `  ${String(k).padEnd(12)} ${v}`).join('\n');
}

// Jede Zeile: [ok | warnung | fehler, Text]
export async function pruefungen() {
  const [haupt, neben] = process.versions.node.split('.').map(Number);
  const daten = process.env.KZ_DATA || path.join(ROOT, 'data');
  const liste = [[haupt * 100 + neben >= 2205 ? 'ok' : 'fehler', `Node.js ${process.versions.node}`]];
  const laeuft = await antwortet(`http://127.0.0.1:${port()}/login.html`);
  liste.push([laeuft ? 'ok' : 'fehler', laeuft ? T(`Server antwortet auf Port ${port()}`, `Server answers on port ${port()}`) : T(`Server antwortet nicht auf Port ${port()}: signalbox restart`, `Server does not answer on port ${port()}: signalbox restart`)]);
  if (KONFIG.modus === 'domain' && KONFIG.domain) {
    const da = await antwortet(`${adresse()}/login.html`);
    liste.push([da ? 'ok' : 'fehler', da ? T(`${adresse()} ist erreichbar`, `${adresse()} is reachable`) : T(`${adresse()} ist nicht erreichbar (DNS, Caddy, Firewall)`, `${adresse()} is not reachable (DNS, Caddy, firewall)`)]);
  }
  try { fs.accessSync(daten, fs.constants.W_OK); liste.push(['ok', T('Datenordner beschreibbar', 'Data folder is writable')]); }
  catch { liste.push(['warnung', T('Datenordner fehlt noch oder ist nicht beschreibbar', 'Data folder is missing or not writable')]); }
  if (process.platform === 'linux' && !dienst('is-enabled')) liste.push(['warnung', T('Startet nach einem Neustart des Servers nicht von selbst', 'Will not start by itself after the server reboots')]);
  const zurueck = git('fetch', '-q').status === 0 ? Number(git('rev-list', '--count', 'HEAD..@{u}').stdout) : NaN;
  if (Number.isNaN(zurueck)) liste.push(['warnung', T('Konnte nicht nach Updates sehen', 'Could not check for updates')]);
  else liste.push(zurueck ? ['warnung', T(`${zurueck} Änderungen verfügbar: signalbox update`, `${zurueck} changes available: signalbox update`)] : ['ok', T('Aktuell', 'Up to date')]);
  return liste;
}

async function health() {
  const liste = await pruefungen();
  for (const [art, text] of liste) console.log(`  ${{ ok: '✓', warnung: '!', fehler: '✗' }[art]} ${text}`);
  if (liste.some(([art]) => art === 'fehler')) process.exitCode = 1;
}

function stop() {
  if (dienst('is-active')) dienst('stop');
  for (const pid of serverProzesse()) try { process.kill(pid); } catch { /* schon weg */ }
  console.log(T('✓ Server beendet.', '✓ Server stopped.'));
}

async function restart() {
  await neuStarten();
  console.log(T('✓ Server läuft.', '✓ Server is running.'));
}

function logs() {
  console.log(T(`Alle Logs, auch von früher: ${LOGS}\n`, `All logs, including older ones: ${LOGS}\n`));
  if (dienst('is-active')) return spawnSync('journalctl', ['--user', '-u', DIENST, '-n', '50', '--no-pager'], { stdio: 'inherit' });
  try { console.log(fs.readFileSync(path.join(ROOT, 'server.log'), 'utf8').split('\n').slice(-50).join('\n')); }
  catch { console.log(T('Noch keine Meldungen (server.log fehlt).', 'No messages yet (server.log is missing).')); }
}

async function update() {
  console.log(T('Hole den neuen Stand …', 'Fetching the latest version …'));
  if (spawnSync('git', ['-C', ROOT, 'pull', '--ff-only'], { stdio: 'inherit' }).status !== 0) throw new Error(T('git pull ging nicht, es wurde nichts geändert.', 'git pull failed, nothing was changed.'));
  if (process.platform === 'linux') befehlAnlegen();
  console.log(T('Starte den Server neu …', 'Restarting the server …'));
  await neuStarten();
  console.log(T('✓ Fertig. Die Windows-App meldet sich, wenn es für sie ein Update gibt.', '✓ Done. The Windows app will tell you if there is an update for it.'));
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const befehl = (process.argv[2] || 'help').replace(/^-+/, '');
  const was = { help: () => console.log(hilfe()), info: () => console.log(info()), health, update, restart, stop, logs, uninstall }[befehl];
  if (!was) { console.log(hilfe()); process.exit(1); }
  try { await was(); } catch (e) { console.error(`✗ ${e.message}`); process.exit(1); }
}

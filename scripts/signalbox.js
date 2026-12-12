#!/usr/bin/env node
// `signalbox update`: neuen Stand von GitHub holen (samt Windows-App, siehe server/app-update.js) und den Server neu starten.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { KONFIG } from '../server/konfig.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIENST = 'chico-signalbox';
const T = (de, en) => (KONFIG.sprache === 'en' ? en : de);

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

async function update() {
  console.log(T('Hole den neuen Stand …', 'Fetching the latest version …'));
  if (spawnSync('git', ['-C', ROOT, 'pull', '--ff-only'], { stdio: 'inherit' }).status !== 0) throw new Error(T('git pull ging nicht, es wurde nichts geändert.', 'git pull failed, nothing was changed.'));
  if (process.platform === 'linux') befehlAnlegen();
  console.log(T('Starte den Server neu …', 'Restarting the server …'));
  await neuStarten();
  console.log(T('✓ Fertig. Die Windows-App meldet sich, wenn es für sie ein Update gibt.', '✓ Done. The Windows app will tell you if there is an update for it.'));
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const was = { update, uninstall }[process.argv[2]];
  if (!was) { console.log('signalbox update | uninstall'); process.exit(process.argv[2] ? 1 : 0); }
  await was().catch((e) => { console.error(`✗ ${e.message}`); process.exit(1); });
}

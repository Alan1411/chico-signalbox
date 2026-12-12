#!/usr/bin/env node
// `signalbox update`: neuen Stand von GitHub holen (samt Windows-App, siehe server/app-update.js) und den Server neu starten.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
  if (process.argv[2] !== 'update') { console.log('signalbox update'); process.exit(process.argv[2] ? 1 : 0); }
  await update().catch((e) => { console.error(`✗ ${e.message}`); process.exit(1); });
}

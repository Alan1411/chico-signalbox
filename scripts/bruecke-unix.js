// Autostart der Brücke unter Linux (systemd-Benutzerdienst) und macOS (LaunchAgent). Windows macht bruecke-einrichten.js selbst.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Was angelegt und ausgeführt wird, ohne etwas zu tun (für die Tests). */
export function plan(plattform, heim, node, ordner) {
  const skript = path.posix.join(ordner, 'scripts', 'bruecke.js');
  const log = path.posix.join(ordner, 'cache', 'bruecke.log');
  if (plattform === 'darwin') {
    const datei = path.posix.join(heim, 'Library', 'LaunchAgents', 'cc.chico-signalbox.bruecke.plist');
    return {
      datei,
      inhalt: `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>\n<key>Label</key><string>cc.chico-signalbox.bruecke</string>\n<key>ProgramArguments</key><array><string>${xml(node)}</string><string>${xml(skript)}</string></array>\n<key>RunAtLoad</key><true/>\n<key>KeepAlive</key><true/>\n<key>StandardOutPath</key><string>${xml(log)}</string>\n<key>StandardErrorPath</key><string>${xml(log)}</string>\n</dict></plist>\n`,
      neu: [['launchctl', 'unload', datei], ['launchctl', 'load', '-w', datei]],
      wecken: [['launchctl', 'load', '-w', datei]],
    };
  }
  const name = 'chico-signalbox-bruecke';
  return {
    datei: path.posix.join(heim, '.config', 'systemd', 'user', `${name}.service`),
    inhalt: `[Unit]\nDescription=Chico Signalbox PC bridge\n\n[Service]\nWorkingDirectory=${ordner}\nExecStart="${node}" "${skript}"\nRestart=always\nRestartSec=10\nStandardOutput=append:${log}\nStandardError=append:${log}\n\n[Install]\nWantedBy=default.target\n`,
    neu: [['systemctl', '--user', 'daemon-reload'], ['systemctl', '--user', 'enable', name], ['systemctl', '--user', 'restart', name]],
    wecken: [['systemctl', '--user', 'start', name]],
  };
}

const lauf = ([befehl, ...args]) => spawnSync(befehl, args, { stdio: 'ignore' }).status === 0;

/** Brücke einmal ohne Autostart im Hintergrund starten. */
export function startenOhneDienst(ordner) {
  fs.mkdirSync(path.join(ordner, 'cache'), { recursive: true });
  const log = fs.openSync(path.join(ordner, 'cache', 'bruecke.log'), 'a');
  spawn(process.execPath, ['scripts/bruecke.js'], { cwd: ordner, detached: true, stdio: ['ignore', log, log] }).unref();
  fs.closeSync(log);
}

/** Autostart anlegen und die Brücke (neu) starten. false = kein systemd/launchd, dann selbst starten. */
export function autostartUnix(ordner) {
  const p = plan(process.platform, os.homedir(), process.execPath, ordner);
  fs.mkdirSync(path.dirname(p.datei), { recursive: true });
  fs.mkdirSync(path.join(ordner, 'cache'), { recursive: true });
  fs.writeFileSync(p.datei, p.inhalt);
  // das erste „unload“ unter macOS schlägt fehl, wenn noch nichts geladen ist: es zählt der letzte Befehl
  return p.neu.map(lauf).at(-1) ? p.datei : false;
}

/** Eine eingerichtete Brücke starten, falls sie nicht läuft. */
export async function weckenUnix(ordner, port) {
  const p = plan(process.platform, os.homedir(), process.execPath, ordner);
  if (fs.existsSync(p.datei)) { p.wecken.forEach(lauf); return; }
  const laeuft = await new Promise((ok) => { const s = net.connect(port, '127.0.0.1', () => { s.destroy(); ok(true); }).on('error', () => ok(false)); });
  if (!laeuft) startenOhneDienst(ordner);
}

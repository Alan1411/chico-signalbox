// Ende der lokalen Einrichtung: Server im Hintergrund starten (außer es lauscht schon etwas) und den Browser öffnen.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const lauscht = (port) => new Promise((ok) => { const s = net.connect(port, '127.0.0.1', () => { s.destroy(); ok(true); }).on('error', () => ok(false)); });

function browser(url) {
  const [befehl, ...args] = process.platform === 'win32' ? ['rundll32', 'url.dll,FileProtocolHandler'] : [process.platform === 'darwin' ? 'open' : 'xdg-open'];
  spawn(befehl, [...args, url], { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); // ohne Oberfläche bleibt der Link im Terminal
}

/** true = der Server antwortet (dann ist auch der Browser offen). */
export async function starten(ordner, port, url, oeffnen = browser) {
  if (!(await lauscht(port))) {
    fs.mkdirSync(path.join(ordner, 'cache'), { recursive: true });
    const log = fs.openSync(path.join(ordner, 'cache', 'server.log'), 'a');
    spawn(process.execPath, ['server/index.js'], { cwd: ordner, detached: true, windowsHide: true, stdio: ['ignore', log, log] }).unref();
    fs.closeSync(log);
    for (let i = 0; i < 100 && !(await lauscht(port)); i++) await new Promise((ok) => setTimeout(ok, 100));
    if (!(await lauscht(port))) return false;
  }
  oeffnen(url);
  return true;
}

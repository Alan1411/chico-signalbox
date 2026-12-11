import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { rdpTunnelStarten } from '../scripts/rdp-tunnel.js';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

// Nur Existenzprüfung: diese Quelldatei vertritt den Schlüssel, kein echtes SSH wird gestartet.
const schluessel = fileURLToPath(import.meta.url);
const umgebung = { KZ_RDP_TUNNEL: 'nutzer@vps.test', KZ_RDP_SCHLUESSEL: schluessel };
function fake() {
  const prozess = new EventEmitter();
  prozess.stdout = new EventEmitter(); prozess.stderr = new EventEmitter(); prozess.gekillt = false;
  prozess.kill = () => { prozess.gekillt = true; prozess.emit('close', null, 'SIGTERM'); };
  return prozess;
}

test('RDP-SSH: nur Windows, nur bei Konfiguration und vorhandener Schlüsseldatei', () => {
  for (const [plattform, env] of [['linux', umgebung], ['win32', {}], ['win32', { ...umgebung, KZ_RDP_SCHLUESSEL: 'gibt-es-nicht' }], ['win32', { ...umgebung, KZ_RDP_TUNNEL: '-oProxyCommand=foo' }]]) {
    const status = {};
    const stop = rdpTunnelStarten(status, () => {}, { plattform, umgebung: env, starten: () => assert.fail('SSH darf nicht starten') });
    assert.equal(status.rdpTunnel.aktiv, false); stop();
  }
});

test('RDP-SSH: Argumente, fensterlos, Status, Log, Backoff bis 60 s und Aufräumen', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 100000 });
  const aufrufe = [], prozesse = [], logs = [], status = {};
  const stop = rdpTunnelStarten(status, (s) => logs.push(s), { plattform: 'win32', umgebung,
    starten: (...args) => { aufrufe.push(args); const p = fake(); prozesse.push(p); return p; },
  });
  t.after(stop);
  assert.deepEqual(aufrufe[0], ['ssh.exe', ['-N', '-T', '-i', schluessel, '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=30',
    '-o', 'ServerAliveCountMax=3', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'BatchMode=yes', '-R', '127.0.0.1:13389:127.0.0.1:3389', 'nutzer@vps.test'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }]);
  assert.equal(status.rdpTunnel.aktiv, true);
  prozesse[0].emit('spawn'); assert.equal(status.rdpTunnel.laeuft, true);
  prozesse[0].stderr.emit('data', Buffer.from('Testausgabe'));
  assert.ok(logs.some((x) => x.includes('Testausgabe')));
  for (const warte of [5000, 10000, 20000, 40000, 60000, 60000]) {
    prozesse.at(-1).emit('close', 255, null);
    assert.equal(status.rdpTunnel.laeuft, false);
    const vorher = aufrufe.length;
    t.mock.timers.tick(warte - 1); assert.equal(aufrufe.length, vorher);
    t.mock.timers.tick(1); assert.equal(aufrufe.length, vorher + 1);
    prozesse.at(-1).emit('spawn');
  }
  // Nach einer stabilen Minute wieder nur fünf Sekunden warten.
  t.mock.timers.tick(60000); prozesse.at(-1).emit('close', 255, null);
  const vorher = aufrufe.length; t.mock.timers.tick(5000); assert.equal(aufrufe.length, vorher + 1);
  const letzter = prozesse.at(-1); stop();
  assert.equal(letzter.gekillt, true);
  assert.equal(status.rdpTunnel.laeuft, false); assert.equal(status.rdpTunnel.neuerVersuch, null);
  t.mock.timers.tick(120000); assert.equal(aufrufe.length, vorher + 1);
});

test('RDP-SSH: Spawn-Fehler startet genau einen Wiederholungsversuch; Stop löscht Timer', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const prozesse = [], status = {};
  const stop = rdpTunnelStarten(status, () => {}, { plattform: 'win32', umgebung,
    starten: () => { const p = fake(); prozesse.push(p); return p; },
  });
  prozesse[0].emit('error', Object.assign(new Error('fehlt'), { code: 'ENOENT' }));
  prozesse[0].emit('close', -1, null);
  t.mock.timers.tick(5000); assert.equal(prozesse.length, 2);
  prozesse[1].emit('close', 255, null); stop();
  t.mock.timers.tick(120000); assert.equal(prozesse.length, 2);
});

test('stop.bat beendet den Node-Prozess samt SSH-Kindprozess', () => {
  const skript = fs.readFileSync(new URL('../stop.bat', import.meta.url), 'utf8');
  assert.match(skript, /taskkill \/PID \$p \/T \/F/);
});

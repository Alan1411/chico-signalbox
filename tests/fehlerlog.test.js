// Fehler-Logs (server/fehlerlog.js): immer an, ohne Geheimnisse, nur entsperrt abrufbar, Abstürze landen darin.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { once } from 'node:events';
import { spawn, spawnSync } from 'node:child_process';
import { base32, totp, passwortHash } from '../server/login.js';
import { saeubern } from '../server/fehlerlog.js';

const ROOT = path.join(import.meta.dirname, '..');
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const neuerOrdner = (t) => { const o = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-log-')); t.after(() => fs.rmSync(o, { recursive: true, force: true })); return o; };

test('Geheimnisse, Mailadressen und der Benutzerordner kommen nicht ins Log', () => {
  const geheim = 'Ab3'.repeat(14);
  for (const s of [`Bearer ${geheim}`, `passwort: ${geheim}`, `"token":"${geheim}"`, `/t/${geheim}`, `https://nutzer:${geheim}@server/x`, geheim, `password=kurz`, `Passwort: "zwei worte"`])
    assert.doesNotMatch(saeubern(s), /Ab3Ab3|kurz|worte/, s);
  assert.equal(saeubern('an max@beispiel.de'), 'an [Mail]');
  assert.equal(saeubern(path.join(os.homedir(), 'x.txt')), `~${path.sep}x.txt`);
  assert.equal(saeubern("ENOENT: no such file, open 'data/projekte.json' (code: 'ENOENT')"), "ENOENT: no such file, open 'data/projekte.json' (code: 'ENOENT')");
});

// eigener Prozess, denn logStarten hängt sich an die Konsole
const lauf = (ordner, code) => spawnSync(process.execPath, ['--input-type=module', '-e', `import { logStarten } from './server/fehlerlog.js'; logStarten('test'); ${code}`], { cwd: ROOT, env: { ...process.env, KZ_DATA: ordner }, encoding: 'utf8' });

test('Absturz und Konsole stehen im Log, Wiederholungen nur einmal, volle Datei wird gewechselt', (t) => {
  const ordner = neuerOrdner(t);
  const datei = path.join(ordner, 'logs', 'test.log');
  const r = lauf(ordner, `for (let i = 0; i < 5; i++) console.error('Keine Verbindung'); console.log('weiter\\nFALSCH'); setTimeout(() => { throw new TypeError('kaputt'); }, 5);`);
  assert.notEqual(r.status, 0, 'der Absturz bleibt ein Absturz');
  assert.match(r.stderr, /Keine Verbindung/);
  const log = fs.readFileSync(datei, 'utf8');
  assert.match(log, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3} [+-]\d\d:\d\d INFO  test\[\d+\] main     Start: test, Version \d/);
  assert.equal(log.match(/Keine Verbindung/g).length, 1);
  assert.match(log, /4× wiederholt/);
  assert.match(log, /\n {4}FALSCH/);
  assert.match(log, /FATAL test\[\d+\] main     TypeError: kaputt\n {4} +at /);
  assert.match(log, /Ende: test \(Code 1\)/);
  fs.appendFileSync(datei, 'x'.repeat(5.1 * 1024 * 1024));
  lauf(ordner, '');
  assert.ok(fs.statSync(datei).size < 1000);
  assert.ok(fs.existsSync(path.join(ordner, 'logs', 'test.alt.log')));
});

test('Server: fehlgeschlagene Anfragen ohne Parameter, Browser-Fehler, Abruf nur entsperrt und nie mit API-Schlüssel', { timeout: 30000 }, async (t) => {
  const ordner = neuerOrdner(t);
  const geheimnis = base32(crypto.randomBytes(20));
  const zuletzt = new Date().toISOString();
  fs.writeFileSync(path.join(ordner, 'zugang.json'), JSON.stringify({ version: 1, passwort: passwortHash('log-passwort'), totp: { geheimnis, letzterSchritt: -1 }, sitzungen: [
    { id: 's-b', art: 'browser', hash: sha('browser'), zuletzt, ablauf: null }, { id: 's-k', art: 'schluessel', hash: sha('schluessel'), zuletzt, ablauf: null }] }));
  const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, KZ_DATA: ordner, KZ_CACHE: path.join(ordner, 'tokens.json'), KZ_PORT: '0', KZ_HOST: 'kz.test', KZ_KEIN_SCAN: '1' } });
  t.after(async () => { const zu = once(server, 'exit'); server.kill(); await zu; });
  let aus = '', port;
  for await (const c of server.stdout) { aus += c; if ((port = /localhost:(\d+)/.exec(aus)?.[1])) break; }
  const ruf = (pfad, token, body) => fetch(`http://127.0.0.1:${port}${pfad}`, { method: body ? 'POST' : 'GET', headers: { ...(token && { authorization: `Bearer ${token}` }), 'content-type': 'application/json' }, body: body && JSON.stringify(body) });

  assert.equal((await ruf('/api/aktion?geheim=parameter', 'browser', { typ: 'gibtesnicht', daten: { text: 'privater Inhalt' } })).status, 400);
  assert.equal((await ruf('/api/aktion', 'browser', { typ: 'aufgabe.neu', daten: { text: 'privater Inhalt' } })).status, 400);
  assert.equal((await ruf('/api/aktion', 'browser', { typ: 'projekt.neu', daten: { name: 'privater Inhalt' } })).status, 200);
  assert.equal((await ruf('/api/kz', 'schluessel', { argv: ['verlauf', 'privater Inhalt'] })).status, 200);
  for (let i = 0; i < 3; i++) await ruf('/api/alles', 'browser');
  await ruf('/api/alles', 'schluessel');
  for (let i = 0; i < 80; i++) await ruf('/api/geheimerscan', null);
  assert.equal((await ruf('/api/fehlerlog', null, { text: 'x' })).status, 401);
  assert.equal((await ruf('/api/fehlerlog', 'browser', { text: 'TypeError: weg', seite: 'tokens' })).status, 200);
  assert.equal((await ruf('/api/fehlerlog', 'browser')).status, 403, 'erst entsperren');
  assert.equal((await ruf('/api/fehlerlog', 'schluessel')).status, 403);
  await ruf('/api/entsperren', 'browser', { passwort: 'log-passwort', code: totp(geheimnis, Math.floor(Date.now() / 30000)) });
  assert.equal((await ruf('/api/fehlerlog', 'schluessel')).status, 403);
  const r = await ruf('/api/fehlerlog', 'browser');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition'), /attachment; filename="signalbox-logs-/);
  const text = await r.text();
  assert.match(text, /WARN  server\[\d+\] http     #\w+ POST \/api\/aktion \(gibtesnicht\) 400 \d+ms [\d.]+KB Browser \| /);
  assert.match(text, /ERROR server\[\d+\] browser  tokens: TypeError: weg/);
  assert.match(text, /Betrieb: Internet, Module: /);
  assert.match(text, /POST \/api\/aktion \(projekt\.neu\) 200 \d+ms [\d.]+KB Browser\n/);
  assert.match(text, /POST \/api\/kz \(kz verlauf\) 200 \d+ms [\d.]+KB API-Schlüssel\n/);
  assert.equal(text.match(/GET \/api\/alles 200/g).length, 4, 'jede Anfrage eine Zeile');
  const fremd = text.match(/ohne Anmeldung/g).length;
  assert.ok(fremd >= 50 && fremd <= 60, `Fremde gebremst: ${fremd}`);
  assert.doesNotMatch(text, /parameter|privater Inhalt|log-passwort/);
});

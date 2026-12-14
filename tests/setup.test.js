// Frische lokale Installation in einem leeren Ordner: setup.js, Start, Login, leere Seiten laden.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PASSWORT = 'nur-ein-testpasswort';

const freierPort = () => new Promise((ok) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); });
});

test('frische lokale Installation: einrichten, starten, anmelden, leere Seiten laden', { timeout: 90000 }, async (t) => {
  const ziel = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-neu-'));
  let server = null;
  // erst den Server beenden, dann löschen (unter Windows hält er den Ordner fest)
  t.after(async () => {
    if (server && server.exitCode === null) await new Promise((ok) => { server.once('exit', ok); server.kill(); });
    fs.rmSync(ziel, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  // nur was auch in einem frischen Klon wäre: keine data/, keine config.json, keine .env
  for (const teil of ['server', 'web', 'vendor', 'scripts', 'setup.js', 'kz.js', 'package.json']) {
    fs.cpSync(path.join(ROOT, teil), path.join(ziel, teil), { recursive: true });
  }
  const env = { ...process.env, KZ_CONFIG: path.join(ziel, 'config.json'), HOME: ziel, USERPROFILE: ziel, APPDATA: ziel };
  for (const n of ['KZ_DATA', 'KZ_HOST', 'KZ_PORT', 'KZ_LOGIN', 'KZ_VAULT', 'KZ_SERVER', 'KZ_SCHLUESSEL']) delete env[n];

  const port = await freierPort();
  const einrichten = (antworten, ...args) => spawnSync(process.execPath, ['setup.js', ...args], { cwd: ziel, env, input: antworten.join('\n') + '\n', encoding: 'utf8', timeout: 30000 });
  // Im Terminal nur Port und Autostart; alles andere kommt im Browser
  const r = einrichten([String(port), 'n'], '--modus', 'lokal', '--sprache', 'de');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /einrichtung\.html/);
  const konfig = JSON.parse(fs.readFileSync(env.KZ_CONFIG, 'utf8'));
  assert.equal(konfig.modus, 'lokal');
  assert.equal(konfig.port, port);
  assert.equal(fs.existsSync(path.join(ziel, 'data', 'zugang.json')), false, 'Login entsteht erst im Browser');

  server = spawn(process.execPath, ['server/index.js'], { cwd: ziel, env: { ...env, KZ_KEIN_SCAN: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  server.stdout.on('data', (d) => { log += d; });
  server.stderr.on('data', (d) => { log += d; });

  const basis = `http://localhost:${port}`;
  let bereit = false;
  for (let i = 0; i < 100 && !bereit; i++) {
    bereit = await fetch(`${basis}/login.html`).then((x) => x.ok, () => false);
    if (!bereit) await new Promise((ok) => setTimeout(ok, 100));
  }
  assert.ok(bereit, `Server startet nicht:\n${log}`);

  assert.equal((await fetch(`${basis}/api/alles`)).status, 401, 'ohne Anmeldung keine Daten');
  const status = await (await fetch(`${basis}/api/einrichtung/status`)).json();
  assert.equal(status.noetig, true);
  assert.equal(status.domain, false);
  assert.ok(!status.module.some((m) => m.id === 'terminal'), 'Server-Module gibt es lokal nicht');
  assert.equal((await fetch(`${basis}/einrichtung.html`)).status, 200);
  const senden = (b) => fetch(`${basis}/api/einrichtung`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: basis }, body: JSON.stringify(b) });
  assert.equal((await senden({ name: 'Testperson', passwort: 'kurz' })).status, 400, 'zu kurzes Passwort');
  const ein = await senden({ name: 'Testperson', passwort: PASSWORT, module: { tokens: true, chats: false } });
  assert.equal(ein.status, 200, await ein.clone().text());
  const cookie = ein.headers.get('set-cookie').split(';')[0];
  assert.equal((await senden({ name: 'Zweiter', passwort: PASSWORT + 'x' })).status, 403, 'nur einmal');
  assert.deepEqual(await (await fetch(`${basis}/api/login/art`)).json(), { code: false });
  const login = await fetch(`${basis}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: basis }, body: JSON.stringify({ passwort: PASSWORT }) });
  assert.equal(login.status, 200, await login.clone().text());
  const hole = (p) => fetch(basis + p, { headers: { Cookie: cookie } });

  const alles = await (await hole('/api/alles')).json();
  assert.equal(alles.konfig.name, 'Testperson');
  assert.equal(alles.konfig.module.terminal, false);
  assert.equal(alles.konfig.module.chats, false);
  assert.equal(JSON.parse(fs.readFileSync(env.KZ_CONFIG, 'utf8')).name, 'Testperson');
  assert.equal(alles.projekte.fehler, null);
  assert.deepEqual(alles.projekte.daten.projekte, []);
  assert.deepEqual(alles.eingang.daten.eintraege, []);

  // die Seite, ihr Code und die Seiten-Module
  for (const p of ['/', '/app.js', '/app.css', ...fs.readdirSync(path.join(ziel, 'web', 'seiten')).map((d) => `/seiten/${d}`)]) {
    assert.equal((await hole(p)).status, 200, p);
  }
  // Neuladen: unveränderte Dateien kommen als 304 ohne Inhalt, eine geänderte wieder ganz
  const etag = (await hole('/app.js')).headers.get('etag');
  assert.match(etag, /^"[0-9a-z]+-[0-9a-z]+"$/);
  const nochmal = (marke) => fetch(basis + '/app.js', { headers: { Cookie: cookie, 'If-None-Match': marke } });
  const gleich = await nochmal(`"x", W/${etag}`);
  assert.equal(gleich.status, 304);
  assert.equal(await gleich.text(), '');
  fs.appendFileSync(path.join(ziel, 'web', 'app.js'), '\n// geändert\n');
  assert.equal((await nochmal(etag)).status, 200);
  assert.equal((await hole('/api/fristen/gibtsnicht')).status, 404);
  assert.equal((await hole('/api/terminal/befehle')).status, 404, 'Server-Modul ist lokal aus');
});

test('Ersteinrichtung mit Domain: Einmal-Code und 2FA sind Pflicht', { timeout: 60000 }, async (t) => {
  const { totp } = await import('../server/login.js');
  const ziel = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-dom-'));
  let server = null;
  t.after(async () => {
    if (server && server.exitCode === null) await new Promise((ok) => { server.once('exit', ok); server.kill(); });
    fs.rmSync(ziel, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  for (const teil of ['server', 'web', 'vendor', 'scripts', 'kz.js', 'package.json']) fs.cpSync(path.join(ROOT, teil), path.join(ziel, teil), { recursive: true });
  const port = await freierPort();
  const konfigDatei = path.join(ziel, 'config.json');
  fs.writeFileSync(konfigDatei, JSON.stringify({ modus: 'domain', domain: 'kz.test', port }));
  const env = { ...process.env, KZ_CONFIG: konfigDatei, KZ_KEIN_SCAN: '1' };
  for (const n of ['KZ_DATA', 'KZ_HOST', 'KZ_PORT', 'KZ_LOGIN']) delete env[n];
  server = spawn(process.execPath, ['server/index.js'], { cwd: ziel, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  server.stdout.on('data', (d) => { log += d; });
  server.stderr.on('data', (d) => { log += d; });
  const aufruf = (p, body) => fetch(`http://127.0.0.1:${port}${p}`, { method: body ? 'POST' : 'GET', headers: { Host: 'kz.test', 'Content-Type': 'application/json', Origin: 'https://kz.test' }, body: body && JSON.stringify(body) });
  let bereit = false;
  for (let i = 0; i < 100 && !bereit; i++) { bereit = await aufruf('/api/einrichtung/status').then((x) => x.ok, () => false); if (!bereit) await new Promise((ok) => setTimeout(ok, 100)); }
  assert.ok(bereit, log);
  const code = /einrichtung\.html\?code=([\w-]+)/.exec(log)?.[1];
  assert.ok(code, `Der Server zeigt den Einmal-Code beim Start:\n${log}`);
  const { geheimnis } = await (await aufruf('/api/einrichtung/2fa', {})).json();
  const gut = { name: 'T', passwort: PASSWORT, code, geheimnis, zweiFaktorCode: totp(geheimnis, Math.floor(Date.now() / 30000)) };
  assert.equal((await aufruf('/api/einrichtung', { ...gut, code: 'falsch' })).status, 403, 'falscher Einmal-Code');
  assert.equal((await aufruf('/api/einrichtung', { ...gut, zweiFaktorCode: '000000', geheimnis })).status, 400, 'falscher 2FA-Code');
  assert.equal((await aufruf('/api/einrichtung', { name: 'T', passwort: PASSWORT, code })).status, 400, 'ohne 2FA');
  const ok = await aufruf('/api/einrichtung', gut);
  assert.equal(ok.status, 200, await ok.clone().text());
  assert.match(ok.headers.get('set-cookie'), /Secure/);
  assert.equal(fs.existsSync(path.join(ziel, 'data', 'einrichtung.token')), false, 'Einmal-Code ist verbraucht');
});

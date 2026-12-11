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
  // Name, Projektordner, Vault, Port, 8 Module (Vorgabe), Passwort zweimal, kein 2FA, kein Autostart
  const r = einrichten(['Testperson', '', '', String(port), '', '', '', '', '', '', '', '', '', PASSWORT, PASSWORT, 'n', 'n'], '--modus', 'lokal', '--sprache', 'de');
  assert.equal(r.status, 0, r.stdout + r.stderr);

  const konfig = JSON.parse(fs.readFileSync(env.KZ_CONFIG, 'utf8'));
  assert.equal(konfig.modus, 'lokal');
  assert.equal(konfig.name, 'Testperson');
  assert.equal(konfig.module.tokens, true);
  assert.equal(konfig.module.chats, false);
  assert.equal(konfig.module.terminal, undefined, 'Server-Module werden lokal nicht abgefragt');
  const projekte = path.join(ziel, 'data', 'projekte.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(projekte, 'utf8')).projekte, []);

  // noch einmal: Daten und Login bleiben
  const vorher = fs.readFileSync(path.join(ziel, 'data', 'zugang.json'), 'utf8');
  fs.writeFileSync(projekte, JSON.stringify({ version: 1, projekte: [{ id: 'bleibt', name: 'Bleibt', aufgaben: [] }] }));
  const zweiter = einrichten([], '--modus', 'lokal'); // alles Vorgabe
  assert.equal(zweiter.status, 0, zweiter.stdout + zweiter.stderr);
  assert.match(fs.readFileSync(projekte, 'utf8'), /Bleibt/);
  assert.equal(fs.readFileSync(path.join(ziel, 'data', 'zugang.json'), 'utf8'), vorher);
  assert.equal(JSON.parse(fs.readFileSync(env.KZ_CONFIG, 'utf8')).name, 'Testperson');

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
  assert.deepEqual(await (await fetch(`${basis}/api/login/art`)).json(), { code: false });
  const login = await fetch(`${basis}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: basis }, body: JSON.stringify({ passwort: PASSWORT }) });
  assert.equal(login.status, 200, await login.clone().text());
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const hole = (p) => fetch(basis + p, { headers: { Cookie: cookie } });

  const alles = await (await hole('/api/alles')).json();
  assert.equal(alles.konfig.name, 'Testperson');
  assert.equal(alles.konfig.module.terminal, false);
  assert.equal(alles.projekte.fehler, null);
  assert.deepEqual(alles.projekte.daten.projekte.map((x) => x.name), ['Bleibt']);
  assert.deepEqual(alles.eingang.daten.eintraege, []);

  // die Seite, ihr Code und die Seiten-Module
  for (const p of ['/', '/app.js', '/app.css', ...fs.readdirSync(path.join(ziel, 'web', 'seiten')).map((d) => `/seiten/${d}`)]) {
    assert.equal((await hole(p)).status, 200, p);
  }
  assert.equal((await hole('/api/fristen/gibtsnicht')).status, 404);
  assert.equal((await hole('/api/terminal/befehle')).status, 404, 'Server-Modul ist lokal aus');
});

// Das gemeinsame „Entsperren“ (Passwort + 2FA noch einmal): Zugang (API-Schlüssel, Geräte) und Sicherungen sind gesperrt,
// bis entsperrt wird; API-Schlüssel kommen nie durch; Leerlauf sperrt wieder; lokal ohne Login gibt es nichts zu sperren.
// Terminal, Remote-Desktop und Anmeldedaten haben ihre eigenen Tests (terminal.test.js, rdp.test.js, anmeldedaten.test.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { base32, totp, passwortHash } from '../server/login.js';
import { lokalerOrdner } from '../server/pc-funktionen.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const schlaf = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const schritt = () => Math.floor(Date.now() / 30000);

async function starten(t, { host = 'kz.test', env = {} } = {}) {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-tresor-'));
  const geheimnis = base32(crypto.randomBytes(20));
  const jetzt = new Date().toISOString();
  fs.writeFileSync(path.join(ordner, 'zugang.json'), JSON.stringify({ version: 1, passwort: passwortHash('tresor-passwort'), totp: { geheimnis, letzterSchritt: -1 }, sitzungen: [
    { id: 's-b', art: 'browser', hash: sha('browser'), zuletzt: jetzt, ablauf: null },
    { id: 's-a', art: 'app', hash: sha('app'), zuletzt: jetzt, ablauf: null },
    { id: 's-k', art: 'schluessel', hash: sha('schluessel'), zuletzt: jetzt, ablauf: null },
  ] }));
  let server, port;
  const hoch = async () => {
    server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, KZ_DATA: ordner, KZ_CACHE: path.join(ordner, 'tokens.json'), KZ_PORT: '0', KZ_HOST: host, KZ_KEIN_SCAN: '1', ...env } });
    let ausgabe = '';
    server.stdout.on('data', (c) => { ausgabe += c; });
    server.stderr.on('data', (c) => { ausgabe += c; });
    port = undefined;
    for (let i = 0; i < 200 && !port; i++) { port = /läuft auf http:\/\/localhost:(\d+)/.exec(ausgabe)?.[1]; if (!port) await schlaf(25); }
    if (!port) throw new Error(`Server startet nicht: ${ausgabe}`);
  };
  await hoch();
  t.after(async () => { if (server.exitCode === null) { const zu = once(server, 'exit'); server.kill(); await zu; } fs.rmSync(ordner, { recursive: true, force: true }); });
  const neustart = async () => { const zu = once(server, 'exit'); server.kill(); await zu; await hoch(); };
  const anfrage = (pfad, { methode = 'GET', body, token } = {}) => new Promise((ok, nein) => {
    const daten = body === undefined ? null : JSON.stringify(body);
    const r = http.request({ host: '127.0.0.1', port: Number(port), path: pfad, method: methode, headers: { host: `127.0.0.1:${port}`, ...(token ? { authorization: `Bearer ${token}` } : {}), ...(daten ? { 'content-type': 'application/json' } : {}) } }, (res) => {
      let text = ''; res.on('data', (c) => (text += c));
      res.on('end', () => { let json = null; try { json = JSON.parse(text); } catch {} ok({ status: res.statusCode, json, text }); });
    });
    r.on('error', nein); r.end(daten);
  });
  const entsperren = (token = 'browser', s = schritt()) => anfrage('/api/entsperren', { methode: 'POST', token, body: { passwort: 'tresor-passwort', code: totp(geheimnis, s) } });
  return { anfrage, entsperren, ordner, geheimnis, neustart };
}

// Alles, was gesperrt sein muss, mit der Art der Anfrage
const GESCHUETZT = [
  ['GET', '/api/zugang'],
  ['POST', '/api/zugang/schluessel', { name: 'Hintertür' }],
  ['POST', '/api/zugang/widerrufen', { id: 's-a' }],
  ['POST', '/api/zugang/alle-abmelden', {}],
  ['POST', '/api/sichern', {}],
  ['GET', '/api/sicherungen'],
  ['GET', '/api/sicherung/gibt-es-nicht.zip'],
  ['POST', '/api/sicherung-hochladen', { name: 'x.zip', dataUrl: 'data:application/zip;base64,AAAA' }],
  ['POST', '/api/wiederherstellen', { name: 'gibt-es-nicht.zip' }],
];

test('Gesperrt: Zugang und Sicherungen nur nach Entsperren, API-Schlüssel nie', { timeout: 30000 }, async (t) => {
  const u = await starten(t);
  const f = (token) => async (m, p, body) => u.anfrage(p, { methode: m, token, body });
  for (const [m, p, body] of GESCHUETZT) {
    assert.equal((await f(undefined)(m, p, body)).status, 401, `${p} ohne Anmeldung`);
    const schluessel = await f('schluessel')(m, p, body);
    assert.equal(schluessel.status, 403, `${p} mit API-Schlüssel`);
    assert.ok(!schluessel.json.gesperrt, `${p}: Schlüssel bekommen keinen Hinweis zum Entsperren`);
    const browser = await f('browser')(m, p, body);
    assert.equal(browser.status, 403, `${p} gesperrt`);
    assert.equal(browser.json.gesperrt, true, `${p} sagt „gesperrt“`);
  }
  // Schlüssel können weder entsperren noch den Stand erfragen; auch entsperrte Browser-Sitzungen ändern nichts daran
  assert.equal((await u.anfrage('/api/entsperren/status', { token: 'schluessel' })).status, 403);
  assert.equal((await u.entsperren('schluessel')).status, 403);
  assert.equal((await u.anfrage('/api/sperren', { methode: 'POST', token: 'schluessel', body: {} })).status, 403);
  assert.equal((await u.anfrage('/api/entsperren/status', { token: 'browser' })).json.entsperrt, false);

  // falsches Passwort und falscher Code entsperren nichts
  assert.equal((await u.anfrage('/api/entsperren', { methode: 'POST', token: 'browser', body: { passwort: 'falsch', code: totp(u.geheimnis, schritt()) } })).status, 403);
  assert.equal((await u.anfrage('/api/entsperren', { methode: 'POST', token: 'browser', body: { passwort: 'tresor-passwort', code: '000000' } })).status, 403);
  assert.equal((await u.anfrage('/api/sicherungen', { token: 'browser' })).status, 403);

  // entsperrt: nur diese Sitzung, und die anderen bleiben zu
  assert.equal((await u.entsperren('browser', schritt())).status, 200);
  assert.equal((await u.anfrage('/api/sicherungen', { token: 'browser' })).status, 200);
  assert.equal((await u.anfrage('/api/zugang', { token: 'browser' })).status, 200);
  assert.equal((await u.anfrage('/api/sicherungen', { token: 'app' })).status, 403);
  assert.equal((await u.anfrage('/api/sicherungen', { token: 'schluessel' })).status, 403);
  const neu = await u.anfrage('/api/zugang/schluessel', { methode: 'POST', token: 'browser', body: { name: 'Neuer Schlüssel' } });
  assert.equal(neu.status, 200);
  assert.ok(neu.json.schluessel);
  // der Schlüssel darf alles Normale, aber auch jetzt kein Zugang und keine Sicherungen
  assert.equal((await u.anfrage('/api/daten/projekte', { token: neu.json.schluessel })).status, 200);
  assert.equal((await u.anfrage('/api/zugang/schluessel', { methode: 'POST', token: neu.json.schluessel, body: { name: 'Kette' } })).status, 403);
  assert.equal((await u.anfrage('/api/sicherungen', { token: neu.json.schluessel })).status, 403);

  // Sperren (jetzt sperren) wirkt sofort; mit demselben Code geht es nicht noch einmal
  assert.equal((await u.anfrage('/api/sperren', { methode: 'POST', token: 'browser', body: {} })).status, 200);
  assert.equal((await u.anfrage('/api/sicherungen', { token: 'browser' })).status, 403);
  assert.equal((await u.entsperren('browser', schritt())).status, 403);
  assert.equal((await u.entsperren('browser', schritt() + 1)).status, 200);
  assert.equal((await u.anfrage('/api/sicherungen', { token: 'browser' })).status, 200);

  // alles Übrige bleibt ohne Entsperren erreichbar (Projekte, Eingang …), sonst wäre die App unbenutzbar
  assert.equal((await u.anfrage('/api/daten/projekte', { token: 'app' })).status, 200);
  assert.equal((await u.anfrage('/api/logout', { methode: 'POST', token: 'app', body: {} })).status, 200);
  // Verlauf nennt Entsperren und Fehlversuche, nie das Passwort
  const verlauf = fs.readFileSync(path.join(u.ordner, 'verlauf.json'), 'utf8');
  assert.match(verlauf, /Entsperrt \(/);
  assert.match(verlauf, /Entsperren fehlgeschlagen/);
  assert.ok(!verlauf.includes('tresor-passwort'));
});

test('Leerlauf sperrt wieder; nur Aktionen verlängern, das Abfragen des Stands nicht', { timeout: 30000 }, async (t) => {
  const u = await starten(t, { env: { KZ_ENTSPERREN_IDLE_MS: '1500' } });
  assert.equal((await u.entsperren()).status, 200);
  // 2,4 Sekunden lang alle 0,4 s eine echte Aktion: bleibt entsperrt, obwohl 1,5 s Leerlauf längst um wären
  for (let i = 0; i < 6; i++) {
    await schlaf(400);
    assert.equal((await u.anfrage('/api/sicherungen', { token: 'browser' })).status, 200, `Aktion ${i}`);
  }
  // nur noch den Stand erfragen (so macht es die Oberfläche alle 15 s): das hält nicht wach
  const ende = Date.now() + 3500;
  let gesperrt = false;
  while (Date.now() < ende && !gesperrt) {
    await schlaf(300);
    gesperrt = (await u.anfrage('/api/entsperren/status', { token: 'browser' })).json.entsperrt === false;
  }
  assert.ok(gesperrt, 'nach Leerlauf wieder gesperrt');
  assert.equal((await u.anfrage('/api/sicherungen', { token: 'browser' })).status, 403);
  // und die Abmeldung einer Sitzung nimmt ihr die Entsperrung sofort
  assert.equal((await u.entsperren('browser', schritt() + 1)).status, 200);
  const z = JSON.parse(fs.readFileSync(path.join(u.ordner, 'zugang.json'), 'utf8'));
  z.sitzungen = z.sitzungen.filter((s) => s.id !== 's-b');
  fs.writeFileSync(path.join(u.ordner, 'zugang.json'), JSON.stringify(z));
  assert.equal((await u.anfrage('/api/sicherungen', { token: 'browser' })).status, 401);
});

test('App-Sitzung: einmal dauerhaft entsperren, danach nie wieder; Browser und Schlüssel bleiben wie sie sind', { timeout: 40000 }, async (t) => {
  const u = await starten(t, { env: { KZ_ENTSPERREN_IDLE_MS: '1500' } });
  const status = (token) => u.anfrage('/api/entsperren/status', { token }).then((r) => r.json);
  const zugang = () => JSON.parse(fs.readFileSync(path.join(u.ordner, 'zugang.json'), 'utf8')).sitzungen;
  const dauer = (token, s) => u.anfrage('/api/entsperren', { methode: 'POST', token, body: { passwort: 'tresor-passwort', code: totp(u.geheimnis, s), dauerhaft: true } });

  // Ohne „dauerhaft“ bleibt auch die App bei der Leerlauf-Frist; die App fragt vorher nur den Stand
  assert.deepEqual([(await status('app')).entsperrt, (await status('app')).dauerhaft], [false, false]);
  // Der Browser darf „dauerhaft“ nicht bekommen: es wird wie ein normales Entsperren behandelt
  const b = await dauer('browser', schritt() - 1);
  assert.equal(b.status, 200);
  assert.equal(b.json.dauerhaft, false);
  assert.equal((await status('browser')).dauerhaft, false);
  // API-Schlüssel kommen nie durch, auch nicht mit „dauerhaft“
  assert.equal((await dauer('schluessel', schritt())).status, 403);
  assert.ok(!zugang().find((s) => s.id === 's-k').dauerhaft);

  // App: einmal Passwort + 2FA, dann bleibt es offen, auch weit über die Leerlauf-Frist hinaus und ohne jede Aktion
  const a = await dauer('app', schritt());
  assert.equal(a.status, 200);
  assert.equal(a.json.dauerhaft, true);
  assert.deepEqual([(await status('app')).entsperrt, (await status('app')).dauerhaft], [true, true]);
  assert.equal(zugang().find((s) => s.id === 's-a').dauerhaft, true);
  assert.ok(!zugang().find((s) => s.id === 's-b').dauerhaft);
  await schlaf(3800); // mehr als das Doppelte der Frist, der Browser ist längst wieder zu
  assert.equal((await u.anfrage('/api/sicherungen', { token: 'app' })).status, 200);
  assert.equal((await status('app')).entsperrt, true);
  assert.equal((await status('browser')).entsperrt, false);
  assert.equal((await u.anfrage('/api/sicherungen', { token: 'browser' })).status, 403);

  // überlebt einen Neustart des Servers (der Browser nicht: er war schon vorher wieder gesperrt)
  await u.neustart();
  assert.deepEqual([(await status('app')).entsperrt, (await status('app')).dauerhaft], [true, true]);
  assert.equal((await u.anfrage('/api/zugang', { token: 'app' })).json.sitzungen.find((s) => s.id === 's-a').dauerhaft, true);

  // „Sperren“ nimmt die Dauer-Entsperrung zurück, auch für den nächsten Neustart; dann braucht es wieder Passwort + 2FA
  assert.equal((await u.anfrage('/api/sperren', { methode: 'POST', token: 'app', body: {} })).status, 200);
  assert.deepEqual([(await status('app')).entsperrt, (await status('app')).dauerhaft], [false, false]);
  assert.ok(!zugang().find((s) => s.id === 's-a').dauerhaft);
  assert.equal((await u.anfrage('/api/sicherungen', { token: 'app' })).status, 403);
  await u.neustart();
  assert.equal((await status('app')).entsperrt, false);
  const wieder = await dauer('app', schritt() + 1);
  assert.equal(wieder.status, 200);
  assert.equal((await status('app')).dauerhaft, true);

  // eine abgemeldete Sitzung verliert alles: die Sitzung ist weg, also 401
  const z = JSON.parse(fs.readFileSync(path.join(u.ordner, 'zugang.json'), 'utf8'));
  z.sitzungen = z.sitzungen.filter((s) => s.id !== 's-a');
  fs.writeFileSync(path.join(u.ordner, 'zugang.json'), JSON.stringify(z));
  assert.equal((await u.anfrage('/api/sicherungen', { token: 'app' })).status, 401);
  // ein von Hand gesetztes „dauerhaft“ an einer Browser-Sitzung gilt nach einem Neustart nicht
  z.sitzungen.find((s) => s.id === 's-b').dauerhaft = true;
  fs.writeFileSync(path.join(u.ordner, 'zugang.json'), JSON.stringify(z));
  await u.neustart();
  assert.equal((await status('browser')).entsperrt, false);
  const verlauf = fs.readFileSync(path.join(u.ordner, 'verlauf.json'), 'utf8');
  assert.match(verlauf, /Dauerhaft entsperrt/);
  assert.match(verlauf, /Dauer-Entsperrung zurückgenommen/);
  assert.ok(!verlauf.includes('tresor-passwort'));
});

test('Anmeldung der App mit „dauerhaft“: gleich entsperrt; ohne bleibt es gesperrt; der Browser bekommt es nicht', { timeout: 30000 }, async (t) => {
  const u = await starten(t);
  const login = (body, s) => u.anfrage('/api/login', { methode: 'POST', body: { passwort: 'tresor-passwort', code: totp(u.geheimnis, s), ...body } });
  const normal = await login({ art: 'app', name: 'Windows-App (Test)' }, schritt() - 1);
  assert.equal(normal.status, 200);
  const status = (token) => u.anfrage('/api/entsperren/status', { token }).then((r) => r.json);
  assert.deepEqual([(await status(normal.json.token)).entsperrt, (await status(normal.json.token)).dauerhaft], [false, false]);
  const dauer = await login({ art: 'app', name: 'Windows-App (Test)', dauerhaft: true }, schritt());
  assert.equal(dauer.status, 200);
  assert.deepEqual([(await status(dauer.json.token)).entsperrt, (await status(dauer.json.token)).dauerhaft], [true, true]);
  assert.equal((await u.anfrage('/api/sicherungen', { token: dauer.json.token })).status, 200);
  assert.equal((await u.anfrage('/api/sicherungen', { token: normal.json.token })).status, 403); // die andere Sitzung bleibt zu
  // beides steht im Zugang, und nur die Sitzung mit „dauerhaft“ trägt das Merkmal
  const liste = (await u.anfrage('/api/zugang', { token: dauer.json.token })).json.sitzungen;
  assert.equal(liste.filter((s) => s.dauerhaft).length, 1);
  // ein Browser-Login mit „dauerhaft“ schreibt nichts in die Sitzung
  const browser = await login({ art: 'browser', dauerhaft: true }, schritt() + 1);
  assert.equal(browser.status, 200);
  const sitzungen = JSON.parse(fs.readFileSync(path.join(u.ordner, 'zugang.json'), 'utf8')).sitzungen;
  assert.equal(sitzungen.filter((s) => s.dauerhaft).length, 1);
  assert.equal(sitzungen.find((s) => s.dauerhaft).art, 'app');
});

test('Lokal am PC ohne Login gibt es nichts zu entsperren', { timeout: 20000 }, async (t) => {
  const u = await starten(t, { host: '' });
  const s = await u.anfrage('/api/entsperren/status');
  assert.deepEqual([s.json.verfuegbar, s.json.entsperrt], [false, true]);
  assert.equal((await u.anfrage('/api/sicherungen')).status, 200);
  assert.equal((await u.anfrage('/api/entsperren', { methode: 'POST', body: { passwort: 'x', code: '123456' } })).status, 404);
  assert.equal((await u.anfrage('/api/sperren', { methode: 'POST', body: {} })).status, 200);
});

test('PC-Ordner: keine Netzwerkpfade (cmd sucht Programme zuerst im aktuellen Ordner)', () => {
  for (const p of ['\\\\evil\\share', '\\\\evil\\share\\projekt', '//evil/share', '\\/evil/share']) assert.throws(() => lokalerOrdner(p), /Netzwerkpfade/, p);
  for (const p of ['C:\\Users\\Name\\Documents\\GitHub\\kommandozentrale-v2', 'E:\\spiele\\projekt', 'Y:\\Claude', '/home/name/projekt', '', null, undefined]) assert.equal(lokalerOrdner(p), p);
});

// Login für den Internet-Betrieb: TOTP nach RFC 6238, Passwort, Sperre und der echte Server mit KZ_HOST.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { base32, totp, totpPruefen, passwortHash, passwortOk, fehlversuch, sperreFuer, sperrenLoeschen } from '../server/login.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('TOTP stimmt mit den Testwerten aus RFC 6238 überein', () => {
  const g = base32(Buffer.from('12345678901234567890'));
  assert.equal(g, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  // RFC: 8 Ziffern 94287082 bei T=59 s → letzte 6 Ziffern
  assert.equal(totp(g, Math.floor(59 / 30)), '287082');
  assert.equal(totp(g, Math.floor(1111111109 / 30)), '081804');
  assert.equal(totpPruefen(g, '287 082', 59_000), 1);
  assert.equal(totpPruefen(g, '287082', 59_000 + 30_000), 1); // 30 s Spielraum
  assert.equal(totpPruefen(g, '287082', 59_000 + 90_000), null);
  assert.equal(totpPruefen(g, 'abc', 59_000), null);
});

test('Passwort: richtig, falsch, Umlaute in anderer Unicode-Form', () => {
  const h = passwortHash('Grüße-und-mehr-123');
  assert.ok(passwortOk('Grüße-und-mehr-123', h));
  assert.ok(passwortOk('Grüße-und-mehr-123', h)); // NFD
  assert.ok(!passwortOk('falsch', h));
  assert.ok(!passwortOk(undefined, h));
  assert.ok(!passwortOk('x', null));
});

test('Sperre nach 5 Fehlversuchen pro IP, andere IPs nicht betroffen', () => {
  sperrenLoeschen();
  const t = 1_000_000;
  for (let i = 0; i < 4; i++) fehlversuch('1.1.1.1', t);
  assert.ok(!sperreFuer('1.1.1.1', t));
  fehlversuch('1.1.1.1', t);
  assert.ok(sperreFuer('1.1.1.1', t));
  assert.ok(!sperreFuer('2.2.2.2', t));
  assert.ok(!sperreFuer('1.1.1.1', t + 16 * 60 * 1000));
  sperrenLoeschen();
});

// --- echter Server ---
function anfrage(port, pfad, { methode = 'GET', host = 'kz.test', body, headers = {} } = {}) {
  return new Promise((ok, fehler) => {
    const daten = body === undefined ? null : JSON.stringify(body);
    const r = http.request({ host: '127.0.0.1', port, path: pfad, method: methode, headers: { host, ...(daten ? { 'content-type': 'application/json' } : {}), ...headers } }, (res) => {
      let t = '';
      res.on('data', (c) => (t += c));
      res.on('end', () => { let j = null; try { j = JSON.parse(t); } catch {} ok({ status: res.statusCode, headers: res.headers, json: j, text: t }); });
    });
    r.on('error', fehler);
    r.end(daten);
  });
}

async function serverStarten(data, port) {
  const p = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, KZ_DATA: data, KZ_PORT: String(port), KZ_HOST: 'kz.test', KZ_KEIN_SCAN: '1', KZ_CACHE: path.join(data, 'tokens-cache.json') }, stdio: 'pipe' });
  for (let i = 0; i < 100; i++) {
    try { await anfrage(port, '/login.html'); return p; } catch { await new Promise((r) => setTimeout(r, 50)); }
  }
  p.kill();
  throw new Error('Server startet nicht');
}

test('Server mit KZ_HOST: ohne Login nichts, mit Login alles, Code nur einmal', async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-login-'));
  const port = 4400 + Math.floor(Math.random() * 500);
  const geheimnis = base32(Buffer.from('abcdefghijklmnopqrst'));
  fs.writeFileSync(path.join(data, 'zugang.json'), JSON.stringify({ version: 1, passwort: passwortHash('richtig-richtig'), totp: { geheimnis, letzterSchritt: -1 }, sitzungen: [] }));
  const srv = await serverStarten(data, port);
  try {
    // fremder Host → 403, Daten ohne Login → 401, Login-Seite und Oberfläche sind frei
    assert.equal((await anfrage(port, '/api/alles', { host: 'boese.example' })).status, 403);
    assert.equal((await anfrage(port, '/api/alles')).status, 401);
    assert.equal((await anfrage(port, '/api/daten/zugang')).status, 401);
    assert.equal((await anfrage(port, '/anhaenge/x.png')).status, 401);
    assert.equal((await anfrage(port, '/login.html')).status, 200);

    // Login mit dem Code des vorigen Zeitschritts, damit für das Entsperren (aktueller Schritt) und die App (nächster) je ein frischer bleibt
    const code = totp(geheimnis, Math.floor(Date.now() / 30000) - 1);
    assert.equal((await anfrage(port, '/api/login', { methode: 'POST', body: { passwort: 'falsch', code } })).status, 401);
    // fremder Ursprung darf sich nicht anmelden
    assert.equal((await anfrage(port, '/api/login', { methode: 'POST', body: { passwort: 'richtig-richtig', code }, headers: { origin: 'https://boese.example' } })).status, 403);

    const ok = await anfrage(port, '/api/login', { methode: 'POST', body: { passwort: 'richtig-richtig', code }, headers: { origin: 'https://kz.test' } });
    assert.equal(ok.status, 200);
    const keks = ok.headers['set-cookie'][0];
    assert.match(keks, /HttpOnly/);
    assert.match(keks, /Secure/);
    assert.match(keks, /SameSite=Strict/);
    const cookie = keks.split(';')[0];
    const alles = await anfrage(port, '/api/alles', { headers: { cookie } });
    assert.equal(alles.status, 200);
    assert.ok(!('zugang' in alles.json));
    assert.equal((await anfrage(port, '/api/daten/zugang', { headers: { cookie } })).status, 404);

    // derselbe Code ein zweites Mal → abgelehnt (App-Login)
    assert.equal((await anfrage(port, '/api/login', { methode: 'POST', body: { passwort: 'richtig-richtig', code, art: 'app' } })).status, 401);

    // API-Schlüssel anlegen ist eine Hintertür: erst nach dem Entsperren (Passwort + 2FA noch einmal)
    assert.equal((await anfrage(port, '/api/zugang/schluessel', { methode: 'POST', body: { name: 'Zu früh' }, headers: { cookie } })).json.gesperrt, true);
    assert.equal((await anfrage(port, '/api/zugang', { headers: { cookie } })).status, 403);
    const entsperrt = await anfrage(port, '/api/entsperren', { methode: 'POST', body: { passwort: 'richtig-richtig', code: totp(geheimnis, Math.floor(Date.now() / 30000)) }, headers: { cookie } });
    assert.equal(entsperrt.status, 200, JSON.stringify(entsperrt.json));

    // API-Schlüssel anlegen, damit zugreifen, widerrufen
    const s = await anfrage(port, '/api/zugang/schluessel', { methode: 'POST', body: { name: 'PC-Brücke' }, headers: { cookie } });
    const auth = { authorization: `Bearer ${s.json.schluessel}` };
    assert.equal((await anfrage(port, '/api/daten/projekte', { headers: auth })).status, 200);
    const liste = (await anfrage(port, '/api/zugang', { headers: { cookie } })).json.sitzungen;
    assert.ok(liste.every((x) => !('hash' in x)));
    const sid = liste.find((x) => x.art === 'schluessel').id;
    await anfrage(port, '/api/zugang/widerrufen', { methode: 'POST', body: { id: sid }, headers: { cookie } });
    assert.equal((await anfrage(port, '/api/daten/projekte', { headers: auth })).status, 401);

    // kz im Netz-Modus: über /api/kz und als echter Prozess mit KZ_SERVER
    const k = await anfrage(port, '/api/kz', { methode: 'POST', body: { argv: ['eingang', 'neu', 'Vom Handy'], wer: 'ich' }, headers: { cookie } });
    assert.match(k.json.ausgabe, /Im Eingang/);
    const s2 = await anfrage(port, '/api/zugang/schluessel', { methode: 'POST', body: { name: 'kz-Test' }, headers: { cookie } });
    const env = { ...process.env, KZ_SERVER: `http://127.0.0.1:${port}`, KZ_SCHLUESSEL: s2.json.schluessel, KZ_WER: 'codex' };
    delete env.KZ_DATA;
    const aus = await new Promise((ok) => { let t = ''; const p = spawn(process.execPath, ['kz.js', 'eingang', 'liste'], { cwd: ROOT, env }); p.stdout.on('data', (c) => (t += c)); p.on('close', (c) => ok({ c, t })); });
    assert.equal(aus.c, 0);
    assert.match(aus.t, /Vom Handy/);
    const eingang = JSON.parse(fs.readFileSync(path.join(data, 'eingang.json'), 'utf8')).eintraege;
    assert.equal(eingang[0].text, 'Vom Handy');

    // Einmal-Link für die App: nur App-Sitzungen, nur eigene Seiten als Ziel, nur einmal einlösbar
    const appCode = totp(geheimnis, Math.floor(Date.now() / 30000) + 1); // nächster Zeitschritt (der aktuelle ist verbraucht)
    const app = await anfrage(port, '/api/login', { methode: 'POST', body: { passwort: 'richtig-richtig', code: appCode, art: 'app', bruecke: true } });
    assert.equal(app.status, 200, JSON.stringify(app.json));
    // noch keine Brücke verbunden: die App bekommt ihren Schlüssel gleich mit, und er geht
    assert.equal((await anfrage(port, '/api/alles', { headers: { authorization: `Bearer ${app.json.brueckeSchluessel}` } })).status, 200);
    const appAuth = { authorization: `Bearer ${app.json.token}` };
    assert.equal((await anfrage(port, '/api/zugang/weblink', { methode: 'POST', body: { ziel: '/#/rdp' }, headers: { cookie } })).status, 403);
    assert.equal((await anfrage(port, '/api/zugang/weblink', { methode: 'POST', body: { ziel: 'https://boese.example' }, headers: appAuth })).status, 400);
    const wl = await anfrage(port, '/api/zugang/weblink', { methode: 'POST', body: { ziel: '/#/rdp' }, headers: appAuth });
    assert.match(wl.json.url, /^\/api\/zugang\/einloesen\?t=[\w-]+$/);
    const ein = await anfrage(port, wl.json.url);
    assert.equal(ein.status, 302);
    assert.equal(ein.headers.location, '/#/rdp');
    const webCookie = ein.headers['set-cookie'][0].split(';')[0];
    assert.equal((await anfrage(port, '/api/alles', { headers: { cookie: webCookie } })).status, 200);
    const nochmal = await anfrage(port, wl.json.url);
    assert.equal(nochmal.headers.location, '/login.html');
    assert.equal(nochmal.headers['set-cookie'], undefined);

    // Login-Anfrage über 4 KB wird abgewiesen
    assert.equal((await anfrage(port, '/api/login', { methode: 'POST', body: { passwort: 'x'.repeat(5000), code } })).status, 400);

    // abmelden → Cookie gilt nicht mehr
    await anfrage(port, '/api/logout', { methode: 'POST', headers: { cookie } });
    assert.equal((await anfrage(port, '/api/alles', { headers: { cookie } })).status, 401);
    // Zugangsdatei nur für den Besitzer lesbar (unter Linux)
    if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(data, 'zugang.json')).mode & 0o077, 0);
  } finally {
    srv.kill();
    fs.rmSync(data, { recursive: true, force: true });
  }
});

test('Server mit KZ_HOST: 5 falsche Logins → gesperrt (429)', async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-login-'));
  const port = 4900 + Math.floor(Math.random() * 500);
  fs.writeFileSync(path.join(data, 'zugang.json'), JSON.stringify({ version: 1, passwort: passwortHash('richtig-richtig'), totp: { geheimnis: base32(Buffer.alloc(20, 1)), letzterSchritt: -1 }, sitzungen: [] }));
  const srv = await serverStarten(data, port);
  try {
    for (let i = 0; i < 5; i++) assert.equal((await anfrage(port, '/api/login', { methode: 'POST', body: { passwort: 'x', code: '000000' } })).status, 401);
    assert.equal((await anfrage(port, '/api/login', { methode: 'POST', body: { passwort: 'richtig-richtig', code: '000000' } })).status, 429);
  } finally {
    srv.kill();
    fs.rmSync(data, { recursive: true, force: true });
  }
});

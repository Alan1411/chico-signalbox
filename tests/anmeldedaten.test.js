// Tab „Anmeldedaten“: verschlüsselt gespeichert, Passwörter nie in Listen/Verlauf/Zwischenablage, nicht für API-Schlüssel.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-anmeldedaten-'));
process.env.KZ_DATA = tmp;
const { liste, speichern, passwortLesen, loeschen, istGespeichertesPasswort } = await import('../server/anmeldedaten.js');
const { lesen, DATEIEN } = await import('../server/store.js');
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const rohdatei = () => fs.readFileSync(path.join(tmp, 'anmeldedaten.json'), 'utf8');

test('Speichern: Passwort verschlüsselt, Liste ohne Passwort, Lesen gibt es unverändert zurück', () => {
  assert.ok(!DATEIEN.includes('anmeldedaten'), 'darf nicht über /api/alles ausgeliefert werden');
  assert.deepEqual(liste(), []);
  const pw = '  Gehe1m-äöü € 🔑 ';
  const e = speichern({ dienst: ' GitHub ', url: 'https://github.com/login', benutzer: 'ich@example.org', passwort: pw, notiz: 'Zeile 1\nZeile 2' });
  assert.equal(e.dienst, 'GitHub');
  assert.equal(e.hatPasswort, true);
  assert.ok(!('passwort' in e));
  assert.ok(!('passwort' in liste()[0]));
  assert.equal(passwortLesen(e.id), pw); // Leerzeichen und Sonderzeichen bleiben erhalten
  assert.ok(!rohdatei().includes('Gehe1m'), 'Klartext in der Datei');
  assert.match(JSON.parse(rohdatei()).eintraege[0].passwort, /^v1\.[\w-]+\.[\w-]+\.[\w-]+$/);
  assert.equal(Buffer.from(fs.readFileSync(path.join(tmp, 'tresor.key'), 'utf8').trim(), 'base64').length, 32);
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(tmp, 'tresor.key')).mode & 0o077, 0);
  loeschen(e.id);
});

test('Ändern: ohne Passwort bleibt es, mit Passwort wird es ersetzt; ohne Passwort anlegen geht', () => {
  const e = speichern({ dienst: 'Steam', passwort: 'eins' });
  speichern({ id: e.id, benutzer: 'ich', notiz: 'neu' });
  assert.equal(passwortLesen(e.id), 'eins');
  speichern({ id: e.id, passwort: '' });
  assert.equal(passwortLesen(e.id), 'eins');
  speichern({ id: e.id, passwort: 'zwei' });
  assert.equal(passwortLesen(e.id), 'zwei');
  const l = liste().find((x) => x.id === e.id);
  assert.equal(l.benutzer, 'ich');
  assert.equal(l.notiz, 'neu');
  const ohne = speichern({ dienst: 'Nur Link', url: 'https://example.org' });
  assert.equal(ohne.hatPasswort, false);
  assert.equal(passwortLesen(ohne.id), '');
  loeschen(e.id);
  loeschen(ohne.id);
});

test('Prüfung: Dienst Pflicht, Längen, unbekannte ID; ungültige Eingaben ändern die Datei nicht', () => {
  const e = speichern({ dienst: 'Test', passwort: 'x' });
  const vorher = rohdatei();
  assert.throws(() => speichern({ dienst: '  ' }), /Dienst fehlt/);
  assert.throws(() => speichern({ id: e.id, dienst: '' }), /Dienst fehlt/);
  assert.throws(() => speichern({ dienst: 'x'.repeat(201) }), /zu lang/);
  assert.throws(() => speichern({ id: e.id, passwort: 'x'.repeat(1001) }), /zu lang/);
  assert.throws(() => speichern({ id: 'l-gibtsnicht', dienst: 'a' }), (err) => err.status === 404);
  assert.throws(() => passwortLesen('l-gibtsnicht'), (err) => err.status === 404);
  assert.throws(() => loeschen('l-gibtsnicht'), /nicht gefunden/);
  assert.equal(rohdatei(), vorher);
  loeschen(e.id);
});

test('Verlauf nennt den Dienst, aber nie ein Passwort; Backups sind verschlüsselt', () => {
  const e = speichern({ dienst: 'Verlauf-Test', benutzer: 'nutzer-geheim', passwort: 'SuperGeheim!42' });
  speichern({ id: e.id, passwort: 'NochGeheimer!43' });
  loeschen(e.id);
  const v = JSON.stringify(lesen('verlauf').daten.eintraege);
  assert.match(v, /Anmeldedaten für „Verlauf-Test“ angelegt/);
  assert.match(v, /geändert/);
  assert.match(v, /gelöscht/);
  assert.ok(!v.includes('Geheim') && !v.includes('geheim'));
  const dir = path.join(tmp, 'backup');
  const kopien = fs.readdirSync(dir).filter((f) => f.startsWith('anmeldedaten.'));
  assert.ok(kopien.length > 0);
  for (const f of kopien) assert.ok(!fs.readFileSync(path.join(dir, f), 'utf8').includes('Geheim'));
});

test('Zwischenablage-Wächter erkennt gespeicherte Passwörter', () => {
  const e = speichern({ dienst: 'Zw', passwort: 'Kopiert-123' });
  assert.equal(istGespeichertesPasswort('Kopiert-123'), true);
  assert.equal(istGespeichertesPasswort('kopiert-123'), false);
  assert.equal(istGespeichertesPasswort(undefined), false);
  assert.equal(istGespeichertesPasswort(''), false);
  loeschen(e.id);
  assert.equal(istGespeichertesPasswort('Kopiert-123'), false);
});

test('Manipuliertes Passwort oder fehlender Schlüssel: klarer Fehler statt Müll; kaputte Datei bleibt unangetastet', () => {
  const e = speichern({ dienst: 'Kaputt', passwort: 'abc' });
  const d = JSON.parse(rohdatei());
  const teile = d.eintraege[0].passwort.split('.');
  teile[3] = Buffer.from('manipuliert').toString('base64url');
  d.eintraege[0].passwort = teile.join('.');
  fs.writeFileSync(path.join(tmp, 'anmeldedaten.json'), JSON.stringify(d));
  assert.throws(() => passwortLesen(e.id), /nicht lesbar/);
  assert.equal(istGespeichertesPasswort('abc'), false);

  fs.writeFileSync(path.join(tmp, 'anmeldedaten.json'), '{kaputt');
  assert.throws(() => liste(), /kaputt/);
  assert.throws(() => speichern({ dienst: 'Neu' }), /kaputt/);
  assert.equal(rohdatei(), '{kaputt');
  fs.rmSync(path.join(tmp, 'anmeldedaten.json'));

  const schluessel = fs.readFileSync(path.join(tmp, 'tresor.key'), 'utf8');
  fs.writeFileSync(path.join(tmp, 'tresor.key'), 'zu-kurz');
  assert.throws(() => speichern({ dienst: 'X', passwort: 'y' }), /tresor\.key/);
  fs.writeFileSync(path.join(tmp, 'tresor.key'), schluessel);
});

// --- echter Server im Internet-Betrieb: Browser-Sitzung ja, API-Schlüssel nein, nie über /api/alles ---
function anfrage(port, pfad, { methode = 'GET', body, headers = {} } = {}) {
  return new Promise((ok, fehler) => {
    const daten = body === undefined ? null : JSON.stringify(body);
    const r = http.request({ host: '127.0.0.1', port, path: pfad, method: methode, headers: { host: 'kz.test', ...(daten ? { 'content-type': 'application/json' } : {}), ...headers } }, (res) => {
      let t = '';
      res.on('data', (c) => (t += c));
      res.on('end', () => { let j = null; try { j = JSON.parse(t); } catch {} ok({ status: res.statusCode, json: j, text: t }); });
    });
    r.on('error', fehler);
    r.end(daten);
  });
}

test('Server: Browser-Sitzung darf, API-Schlüssel und Fremde nicht; Passwort steht nirgends sonst; Zwischenablage ignoriert es', async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-anmeldedaten-srv-'));
  const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
  const jetzt = new Date().toISOString();
  const { base32, totp, passwortHash } = await import('../server/login.js'); // erst jetzt: ein früherer Import würde KZ_DATA vor dem Setzen lesen
  const geheimnis = base32(crypto.randomBytes(20));
  fs.writeFileSync(path.join(data, 'zugang.json'), JSON.stringify({ version: 1, passwort: passwortHash('tresor-test-passwort'), totp: { geheimnis, letzterSchritt: -1 }, sitzungen: [
    { id: 's-b', art: 'browser', hash: sha('browser-token'), zuletzt: jetzt, ablauf: null },
    { id: 's-k', art: 'schluessel', hash: sha('schluessel-token'), zuletzt: jetzt, ablauf: null },
  ] }));
  const port = 5100 + Math.floor(Math.random() * 400);
  const srv = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, stdio: 'ignore', env: { ...process.env, KZ_DATA: data, KZ_PORT: String(port), KZ_HOST: 'kz.test', KZ_KEIN_SCAN: '1', KZ_CACHE: path.join(data, 'c.json') } });
  const browser = { cookie: 'kz=browser-token' };
  const schluessel = { authorization: 'Bearer schluessel-token' };
  try {
    for (let i = 0; i < 100; i++) { try { await anfrage(port, '/login.html'); break; } catch { await new Promise((r) => setTimeout(r, 50)); } }
    assert.equal((await anfrage(port, '/api/anmeldedaten')).status, 401);
    assert.equal((await anfrage(port, '/api/anmeldedaten', { headers: schluessel })).status, 403);
    assert.equal((await anfrage(port, '/api/anmeldedaten/speichern', { methode: 'POST', body: { dienst: 'Böse', passwort: 'x' }, headers: schluessel })).status, 403);

    // Gesperrt kommt auch eine gültige Browser-Sitzung nicht an die Passwörter; erst Passwort + 2FA noch einmal
    const gesperrt = await anfrage(port, '/api/anmeldedaten', { headers: browser });
    assert.equal(gesperrt.status, 403);
    assert.equal(gesperrt.json.gesperrt, true);
    assert.equal((await anfrage(port, '/api/anmeldedaten/passwort', { methode: 'POST', body: { id: 'l-egal' }, headers: browser })).status, 403);
    assert.equal((await anfrage(port, '/api/anmeldedaten/speichern', { methode: 'POST', body: { dienst: 'Zu früh', passwort: 'x' }, headers: browser })).status, 403);
    const entsperrt = await anfrage(port, '/api/entsperren', { methode: 'POST', body: { passwort: 'tresor-test-passwort', code: totp(geheimnis, Math.floor(Date.now() / 30000)) }, headers: browser });
    assert.equal(entsperrt.status, 200);

    const neu = await anfrage(port, '/api/anmeldedaten/speichern', { methode: 'POST', body: { dienst: 'Server-Test', benutzer: 'ich', passwort: 'Nur-Im-Tresor-99' }, headers: browser });
    assert.equal(neu.status, 200);
    assert.ok(!neu.text.includes('Nur-Im-Tresor'));
    const l = await anfrage(port, '/api/anmeldedaten', { headers: browser });
    assert.equal(l.json.eintraege.length, 1);
    assert.ok(!l.text.includes('Nur-Im-Tresor'));
    assert.equal((await anfrage(port, '/api/anmeldedaten/passwort', { methode: 'POST', body: { id: neu.json.id }, headers: schluessel })).status, 403);
    assert.equal((await anfrage(port, '/api/anmeldedaten/passwort', { methode: 'POST', body: { id: neu.json.id }, headers: browser })).json.passwort, 'Nur-Im-Tresor-99');
    assert.equal((await anfrage(port, '/api/anmeldedaten/passwort', { methode: 'POST', body: { id: 'l-nix' }, headers: browser })).status, 404);

    // nie in den allgemeinen Daten-Routen und nicht über kz.js
    assert.equal((await anfrage(port, '/api/daten/anmeldedaten', { headers: browser })).status, 404);
    const alles = await anfrage(port, '/api/alles', { headers: browser });
    assert.ok(!('anmeldedaten' in alles.json) && !alles.text.includes('Nur-Im-Tresor') && !alles.text.includes('hatPasswort')); // im Verlauf steht nur der Dienstname
    assert.equal((await anfrage(port, '/api/kz', { methode: 'POST', body: { argv: ['anmeldedaten', 'liste'] }, headers: schluessel })).status, 400);

    // Zwischenablage-Wächter: das Passwort wird nicht gespeichert, anderer Text schon
    assert.equal((await anfrage(port, '/api/zwischenablage', { methode: 'POST', body: { text: 'Nur-Im-Tresor-99', app: 'chrome.exe' }, headers: schluessel })).json.ignoriert, 'passwort');
    await anfrage(port, '/api/zwischenablage', { methode: 'POST', body: { text: 'Harmloser Text', app: 'chrome.exe' }, headers: schluessel });
    const zw = fs.readFileSync(path.join(data, 'zwischenablage.json'), 'utf8');
    assert.ok(zw.includes('Harmloser Text') && !zw.includes('Nur-Im-Tresor'));

    assert.equal((await anfrage(port, '/api/anmeldedaten/loeschen', { methode: 'POST', body: { id: neu.json.id }, headers: browser })).status, 200);
    assert.equal((await anfrage(port, '/api/anmeldedaten', { headers: browser })).json.eintraege.length, 0);

    // Handy-Alarm: Öffnen, Passwort-Abruf und Löschen werden mit Gerät und IP gemeldet, mit Pause (zweimal Öffnen = einmal Alarm),
    // abgewiesene und fehlgeschlagene Anfragen gar nicht, und nie mit Dienst oder Passwort
    const alarme = JSON.parse(fs.readFileSync(path.join(data, 'meldungen.json'), 'utf8')).eintraege;
    assert.deepEqual(alarme.map((m) => m.titel), ['Anmeldedaten geöffnet', 'Passwort aus den Anmeldedaten abgerufen', 'Anmeldedaten gelöscht']);
    for (const m of alarme) assert.match(m.text, /^Browser · IP \S+$/);
    const alarmText = JSON.stringify(alarme);
    assert.ok(!alarmText.includes('Server-Test') && !alarmText.includes('Nur-Im-Tresor') && !alarmText.includes('ich'));
    // der Passwort-Abruf steht im Verlauf (mit Dienstnamen, ohne Passwort)
    const verlauf = fs.readFileSync(path.join(data, 'verlauf.json'), 'utf8');
    assert.match(verlauf, /Passwort abgerufen: „Server-Test“/);
    assert.ok(!verlauf.includes('Nur-Im-Tresor'));
  } finally { srv.kill(); fs.rmSync(data, { recursive: true, force: true }); }
});

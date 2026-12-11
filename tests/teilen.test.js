// Freigabe-Links und Originalqualität im Eingang: echter Server, lokaler Ordner statt Google Drive (KZ_DRIVE), rclone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KANDIDATEN = [process.env.KZ_RCLONE, path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links', 'rclone.exe'), path.join(os.homedir(), '.local', 'bin', 'rclone'), 'rclone'];
const RCLONE = KANDIDATEN.find((k) => k && !spawnSync(k, ['version'], { stdio: 'ignore' }).error);

async function starten(tmp, extra = {}) {
  const port = 7200 + Math.floor(Math.random() * 600); // nicht 65xx–66xx: fetch sperrt dort einige Ports (6566, 6665–6669, 6697)
  const srv = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, stdio: 'ignore',
    env: { ...process.env, KZ_DATA: path.join(tmp, 'data'), KZ_PORT: String(port), KZ_KEIN_SCAN: '1', KZ_CACHE: path.join(tmp, 'c.json'), KZ_DRIVE: path.join(tmp, 'drive'), KZ_RCLONE: RCLONE || '', KZ_HOST: '', ...extra } });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) { try { await fetch(url + '/'); break; } catch { await new Promise((r) => setTimeout(r, 50)); } }
  const post = (p, body) => fetch(url + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, json: await r.json() }));
  return { srv, url, post, stop: async () => { srv.kill(); await new Promise((r) => setTimeout(r, 200)); fs.rmSync(tmp, { recursive: true, force: true }); } };
}

test('Freigabe-Links: anlegen, öffentlich laden (Original), ablaufen, zurückziehen, Token raten', { skip: !RCLONE && 'rclone nicht installiert' }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-teilen-'));
  const drive = path.join(tmp, 'drive');
  fs.mkdirSync(path.join(drive, 'Urlaub', 'Tag 2'), { recursive: true });
  const foto = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7) % 256)); // „Original“: muss Byte für Byte ankommen
  fs.writeFileSync(path.join(drive, 'Urlaub', 'IMG_0001.HEIC'), foto);
  fs.writeFileSync(path.join(drive, 'Urlaub', 'Tag 2', 'seite.html'), '<script>alert(1)</script>');
  fs.writeFileSync(path.join(drive, 'Urlaub', 'halb.png.kz-upload-1-2'), 'unfertig');
  fs.writeFileSync(path.join(drive, 'geheim.txt'), 'nicht geteilt');
  fs.writeFileSync(path.join(drive, 'brief.pdf'), 'PDF-Inhalt');
  const s = await starten(tmp);
  try {
    // Anlegen: Ordner und Datei; Unbekanntes und „ganzes Drive“ gehen nicht
    const o = await s.post('/api/freigaben', { pfad: 'Urlaub', tage: 3 });
    assert.equal(o.status, 200);
    assert.equal(o.json.ordner, true);
    assert.match(o.json.token, /^[A-Za-z0-9_-]{43}$/);
    const tage = (Date.parse(o.json.bis) - Date.now()) / 86400000;
    assert.ok(tage > 2.99 && tage < 3.01, `Ablauf in ${tage} Tagen`);
    assert.equal((await s.post('/api/freigaben', { pfad: 'gibtsnicht' })).status, 404);
    assert.equal((await s.post('/api/freigaben', { pfad: '' })).status, 400);
    assert.equal((await s.post('/api/freigaben', { pfad: '../x' })).status, 400);
    const d = await s.post('/api/freigaben', { pfad: 'brief.pdf', tage: 500 }); // höchstens 90 Tage
    assert.equal(d.json.ordner, false);
    assert.ok((Date.parse(d.json.bis) - Date.now()) / 86400000 <= 90.01);

    // Öffentlich (ohne Anmeldung, nur mit Token): Seite, Liste, Download im Original
    const seite = await fetch(`${s.url}/t/${o.json.token}`);
    assert.equal(seite.status, 200);
    assert.match(await seite.text(), /teilen\.js/);
    assert.equal(seite.headers.get('x-robots-tag'), 'noindex, nofollow');
    const info = await (await fetch(`${s.url}/t/${o.json.token}/info`)).json();
    assert.deepEqual(info.dateien.map((x) => x.rel), ['IMG_0001.HEIC', 'Tag 2/seite.html']); // halbe Uploads zählen nicht
    assert.equal(info.dateien[0].groesse, foto.length);
    assert.equal(info.name, 'Urlaub');
    const dl = await fetch(`${s.url}/t/${o.json.token}/d?datei=IMG_0001.HEIC`);
    assert.equal(dl.status, 200);
    assert.match(dl.headers.get('content-disposition'), /^attachment; filename\*=UTF-8''IMG_0001\.HEIC/);
    assert.deepEqual(Buffer.from(await dl.arrayBuffer()), foto);
    // HTML nur als Download in der Sandbox, auch wenn „ansehen“ verlangt wird
    const html = await fetch(`${s.url}/t/${o.json.token}/d?ansehen=1&datei=${encodeURIComponent('Tag 2/seite.html')}`);
    assert.match(html.headers.get('content-disposition'), /^attachment/);
    assert.equal(html.headers.get('content-security-policy'), 'sandbox');
    // nichts außerhalb des geteilten Ordners
    assert.equal((await fetch(`${s.url}/t/${o.json.token}/d?datei=${encodeURIComponent('../geheim.txt')}`)).status, 400);
    assert.equal((await fetch(`${s.url}/t/${o.json.token}/d?datei=gibtsnicht.jpg`)).status, 404);
    assert.equal((await fetch(`${s.url}/t/${o.json.token}/d`)).status, 400);
    // Einzeldatei: ignoriert, was der Aufrufer als „datei“ schickt
    const pdf = await fetch(`${s.url}/t/${d.json.token}/d?ansehen=1&datei=${encodeURIComponent('../geheim.txt')}`);
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    assert.equal(await pdf.text(), 'PDF-Inhalt');

    // Liste für dich: Abrufe werden gezählt, die Datei mit den Tokens steht nicht in /api/alles
    const liste = (await (await fetch(s.url + '/api/freigaben')).json()).eintraege;
    assert.equal(liste.find((x) => x.id === o.json.id).downloads, 2); // HEIC + seite.html (die Fehlversuche zählen nicht)
    assert.equal(liste.find((x) => x.id === d.json.id).downloads, 1);
    assert.equal(JSON.stringify(await (await fetch(s.url + '/api/alles')).json()).includes(o.json.token), false);

    // Token raten: falsche Token 404, nach 30 Fehlversuchen gesperrt, richtiger Token wird dann auch gesperrt (gleiche IP)
    const falsch = 'A'.repeat(43);
    assert.equal((await fetch(`${s.url}/t/${falsch}/info`)).status, 404);
    assert.equal((await fetch(`${s.url}/t/kurz/info`)).status, 404);
    for (let i = 0; i < 30; i++) await fetch(`${s.url}/t/${falsch}/info`);
    assert.equal((await fetch(`${s.url}/t/${falsch}/info`)).status, 429);
    assert.equal((await fetch(`${s.url}/t/${o.json.token}/info`)).status, 429);

    // Zurückziehen
    assert.equal((await s.post('/api/freigaben/loeschen', { id: d.json.id })).status, 200);
    assert.equal((await s.post('/api/freigaben/loeschen', { id: d.json.id })).status, 404);
  } finally { await s.stop(); }
});

test('Freigabe-Links: abgelaufen = 410, in der Liste steht er noch', { skip: !RCLONE && 'rclone nicht installiert' }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-teilen2-'));
  fs.mkdirSync(path.join(tmp, 'drive'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'drive', 'a.txt'), 'A');
  const s = await starten(tmp);
  try {
    const e = (await s.post('/api/freigaben', { pfad: 'a.txt' })).json;
    // Ablaufdatum in der Datei in die Vergangenheit schieben
    const datei = path.join(tmp, 'data', 'freigaben.json');
    const daten = JSON.parse(fs.readFileSync(datei, 'utf8'));
    daten.eintraege[0].bis = new Date(Date.now() - 1000).toISOString();
    fs.writeFileSync(datei, JSON.stringify(daten));
    const r = await fetch(`${s.url}/t/${e.token}/info`);
    assert.equal(r.status, 410);
    assert.match((await r.json()).fehler, /abgelaufen/);
    assert.equal((await fetch(`${s.url}/t/${e.token}/d`)).status, 410);
    const liste = (await (await fetch(s.url + '/api/freigaben')).json()).eintraege;
    assert.equal(liste[0].abgelaufen, true);
  } finally { await s.stop(); }
});

test('Eingang in Originalqualität: beliebige Datei, Name bleibt, nur Bilder inline, nichts außerhalb von anhaenge/', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-anhang-'));
  const s = await starten(tmp);
  try {
    const hochladen = (name, inhalt) => fetch(`${s.url}/api/anhang/roh?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: inhalt });
    const heic = Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * 13) % 256));
    const r = await hochladen('IMG_1234.HEIC', heic);
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.match(j.pfad, /^anhaenge\/datei-[0-9a-f]{6}-IMG_1234\.HEIC$/);
    assert.equal(j.name, 'IMG_1234.HEIC');
    assert.equal(j.groesse, heic.length);
    assert.deepEqual(fs.readFileSync(path.join(tmp, 'data', j.pfad)), heic); // Byte für Byte, nicht umgerechnet

    // gefährliche Namen werden zu harmlosen Dateinamen im Ordner anhaenge/
    const bos = await (await hochladen('..\\..\\evil/../.env', 'x')).json();
    assert.match(bos.pfad, /^anhaenge\/datei-[0-9a-f]{6}-[^/\\]+$/);
    assert.equal(bos.name, 'env');
    assert.equal((await hochladen('leer.txt', '')).status, 400);

    // Anzeigen: HTML nur als Download in der Sandbox, echte Bilder inline
    const h = await (await hochladen('seite.html', '<script>alert(1)</script>')).json();
    const geladen = await fetch(`${s.url}/${h.pfad}`);
    assert.match(geladen.headers.get('content-disposition'), /^attachment/);
    assert.equal(geladen.headers.get('content-type'), 'application/octet-stream');
    assert.equal(geladen.headers.get('x-content-type-options'), 'nosniff');
    const png = await (await hochladen('bild.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]))).json();
    const bild = await fetch(`${s.url}/${png.pfad}`);
    assert.equal(bild.headers.get('content-type'), 'image/png');
    assert.equal(bild.headers.get('content-disposition'), null);

    // Eingang nimmt solche Anhänge, aber keine fremden Pfade
    assert.equal((await s.post('/api/aktion', { typ: 'eingang.neu', daten: { text: 'Foto', anhaenge: [j.pfad] } })).status, 200);
    assert.equal((await s.post('/api/aktion', { typ: 'eingang.neu', daten: { text: 'böse', anhaenge: ['anhaenge/../.env'] } })).status, 400);
    assert.equal((await s.post('/api/aktion', { typ: 'eingang.neu', daten: { text: 'böse', anhaenge: ['../zugang.json'] } })).status, 400);
    assert.equal((await s.post('/api/aktion', { typ: 'eingang.neu', daten: { text: 'böse', anhaenge: ['anhaenge/a/b'] } })).status, 400);
  } finally { await s.stop(); }
});

test('Internet-Betrieb: Liste nur mit Anmeldung, API-Schlüssel (KIs) dürfen nichts teilen, der Link selbst ist öffentlich, Alarm aufs Handy', { skip: !RCLONE && 'rclone nicht installiert' }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-teilen4-'));
  fs.mkdirSync(path.join(tmp, 'drive'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'data'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'drive', 'a.txt'), 'AAA');
  const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
  const jetzt = new Date().toISOString();
  fs.writeFileSync(path.join(tmp, 'data', 'zugang.json'), JSON.stringify({ version: 1, passwort: 'unbenutzt', totp: { geheimnis: 'AAAA', letzterSchritt: -1 }, sitzungen: [
    { id: 's-app', art: 'app', name: 'Windows-App (Test)', hash: sha('app-token'), erstellt: jetzt, zuletzt: jetzt, ablauf: null },
    { id: 's-key', art: 'schluessel', name: 'PC-Brücke', hash: sha('key-token'), erstellt: jetzt, zuletzt: jetzt, ablauf: null }] }));
  const s = await starten(tmp, { KZ_HOST: 'kz.test' });
  try {
    const mit = (token, p, body) => fetch(s.url + p, { method: body ? 'POST' : 'GET', headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    assert.equal((await mit(null, '/api/freigaben')).status, 401);
    assert.equal((await mit(null, '/api/freigaben', { pfad: 'a.txt' })).status, 401);
    assert.equal((await mit('key-token', '/api/freigaben', { pfad: 'a.txt' })).status, 403); // KIs und die PC-Brücke dürfen nichts veröffentlichen
    assert.equal((await mit('key-token', '/api/freigaben')).status, 403);
    const r = await mit('app-token', '/api/freigaben', { pfad: 'a.txt', tage: 1 });
    assert.equal(r.status, 200);
    const e = await r.json();
    // der Link selbst braucht keine Anmeldung
    const dl = await mit(null, `/t/${e.token}/d`);
    assert.equal(dl.status, 200);
    assert.equal(await dl.text(), 'AAA');
    assert.equal(dl.headers.get('referrer-policy'), 'no-referrer');
    // Alarm: Titel, Dateiname, Gerät – nie der Token
    const m = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'meldungen.json'), 'utf8')).eintraege.at(-1);
    assert.equal(m.titel, 'Freigabe-Link angelegt');
    assert.match(m.text, /a\.txt · Windows-App \(Test\) · IP /);
    assert.equal(JSON.stringify(m).includes(e.token), false);
    const verlauf = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'verlauf.json'), 'utf8')).eintraege.map((v) => v.text).join('\n');
    assert.match(verlauf, /Freigabe-Link angelegt: „a\.txt“/);
    assert.equal(verlauf.includes(e.token), false);
  } finally { await s.stop(); }
});

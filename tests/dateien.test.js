// Dateimanager über rclone: mit einem lokalen Ordner statt Google Drive (KZ_DRIVE), echter Server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { relPfad } from '../server/dateien.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KANDIDATEN = [process.env.KZ_RCLONE, path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links', 'rclone.exe'), path.join(os.homedir(), '.local', 'bin', 'rclone'), 'rclone'];
const RCLONE = KANDIDATEN.find((k) => k && !spawnSync(k, ['version'], { stdio: 'ignore' }).error);

test('Pfade: kein „..“, keine Steuerzeichen, Backslashes werden zu /', () => {
  assert.equal(relPfad('/a/b/'), 'a/b');
  assert.equal(relPfad('a\\b\\c.txt'), 'a/b/c.txt');
  assert.equal(relPfad(''), '');
  assert.throws(() => relPfad('a/../b'), /Ungültig/);
  assert.throws(() => relPfad('a/\u0001'), /Ungültig/);
});

test('Dateimanager: Liste, Hochladen, Laden, Ordner, Umbenennen, Löschen', { skip: !RCLONE && 'rclone nicht installiert' }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-dateien-'));
  const drive = path.join(tmp, 'drive');
  fs.mkdirSync(path.join(drive, 'Fotos'), { recursive: true });
  fs.writeFileSync(path.join(drive, 'notiz.txt'), 'Hallo Drive');
  fs.writeFileSync(path.join(drive, 'seite.html'), '<script>alert(1)</script>');
  const port = 6100 + Math.floor(Math.random() * 400);
  const srv = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, stdio: 'ignore',
    env: { ...process.env, KZ_DATA: path.join(tmp, 'data'), KZ_PORT: String(port), KZ_KEIN_SCAN: '1', KZ_CACHE: path.join(tmp, 'c.json'), KZ_DRIVE: drive, KZ_RCLONE: RCLONE, KZ_HOST: '' } });
  const url = `http://127.0.0.1:${port}`;
  const holen = (p, opt) => fetch(url + p, opt);
  const post = (p, body) => holen(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, json: await r.json() }));
  try {
    for (let i = 0; i < 100; i++) { try { await holen('/'); break; } catch { await new Promise((r) => setTimeout(r, 50)); } }

    const l = await (await holen('/api/dateien')).json();
    assert.deepEqual(l.eintraege.map((e) => [e.name, e.ordner]), [['Fotos', true], ['notiz.txt', false], ['seite.html', false]]);

    // Hochladen in einen Unterordner (Zwischenname wird umbenannt, bleibt nicht liegen)
    const bild = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const h = await holen('/api/dateien/hochladen?pfad=Fotos&name=' + encodeURIComponent('Bild ä.png'), { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: bild });
    assert.equal(h.status, 200);
    assert.deepEqual(fs.readdirSync(path.join(drive, 'Fotos')), ['Bild ä.png']);
    assert.deepEqual(fs.readFileSync(path.join(drive, 'Fotos', 'Bild ä.png')), bild);

    // Laden: Bild inline, HTML nur als Download, immer in der Sandbox
    const b = await holen('/api/dateien/laden?inline=1&pfad=' + encodeURIComponent('Fotos/Bild ä.png'));
    assert.equal(b.headers.get('content-type'), 'image/png');
    assert.match(b.headers.get('content-disposition'), /^inline/);
    assert.deepEqual(Buffer.from(await b.arrayBuffer()), bild);
    const s = await holen('/api/dateien/laden?inline=1&pfad=seite.html');
    assert.match(s.headers.get('content-disposition'), /^attachment/);
    assert.equal(s.headers.get('content-security-policy'), 'sandbox');
    assert.equal((await holen('/api/dateien/laden?pfad=gibtsnicht.txt')).status, 404);
    assert.equal((await holen('/api/dateien?pfad=..%2F..')).status, 400);

    // Ordner, Umbenennen (nicht überschreiben), Löschen
    assert.equal((await post('/api/dateien/ordner', { pfad: 'Neu' })).status, 200);
    assert.ok(fs.statSync(path.join(drive, 'Neu')).isDirectory());
    assert.equal((await post('/api/dateien/umbenennen', { von: 'notiz.txt', nach: 'seite.html' })).status, 409);
    assert.equal((await post('/api/dateien/umbenennen', { von: 'notiz.txt', nach: 'Neu/notiz2.txt' })).status, 200);
    assert.equal(fs.readFileSync(path.join(drive, 'Neu', 'notiz2.txt'), 'utf8'), 'Hallo Drive');
    assert.equal(fs.readFileSync(path.join(drive, 'seite.html'), 'utf8'), '<script>alert(1)</script>'); // die 409 hat nichts überschrieben

    // Verschieben: ein Ordner samt Inhalt in einen anderen, nie in sich selbst; beide Ordner zeigen es sofort
    const namenIn = async (p) => (await (await holen('/api/dateien?pfad=' + encodeURIComponent(p))).json()).eintraege.map((e) => e.name);
    assert.equal((await post('/api/dateien/ordner', { pfad: 'Ablage' })).status, 200);
    assert.deepEqual(await namenIn('Ablage'), []);
    assert.ok((await namenIn('')).includes('Neu'));
    assert.equal((await post('/api/dateien/umbenennen', { von: 'Neu', nach: 'Neu/Unter/Neu' })).status, 400);
    assert.equal((await post('/api/dateien/umbenennen', { von: 'Neu', nach: 'Ablage/Neu' })).status, 200);
    assert.equal(fs.readFileSync(path.join(drive, 'Ablage', 'Neu', 'notiz2.txt'), 'utf8'), 'Hallo Drive');
    assert.equal(fs.existsSync(path.join(drive, 'Neu')), false);
    assert.deepEqual(await namenIn('Ablage'), ['Neu']);
    assert.ok(!(await namenIn('')).includes('Neu'));
    assert.equal((await post('/api/dateien/umbenennen', { von: 'seite.html', nach: 'Ablage/Neu/seite.html' })).status, 200);
    assert.deepEqual(await namenIn('Ablage/Neu'), ['notiz2.txt', 'seite.html']);
    assert.equal((await post('/api/dateien/umbenennen', { von: 'gibtsnicht.txt', nach: 'Ablage/x.txt' })).status, 404);
    assert.equal((await post('/api/dateien/loeschen', { pfad: 'Ablage', ordner: true })).status, 200);
    assert.equal(fs.existsSync(path.join(drive, 'Ablage')), false);
    assert.equal((await post('/api/dateien/loeschen', { pfad: '' })).status, 400);

    // Gemerkte Ordner: Änderung von außen erst nach dem Nachladen im Hintergrund, Änderung über die API sofort
    const namen = async () => (await (await holen('/api/dateien?pfad=Fotos')).json()).eintraege.map((e) => e.name);
    assert.deepEqual(await namen(), ['Bild ä.png']);
    fs.writeFileSync(path.join(drive, 'Fotos', 'vom-pc.txt'), 'x');
    assert.deepEqual(await namen(), ['Bild ä.png']);
    assert.equal((await post('/api/dateien/ordner', { pfad: 'Fotos/Unter' })).status, 200);
    assert.deepEqual(await namen(), ['Unter', 'Bild ä.png', 'vom-pc.txt']);
  } finally {
    srv.kill();
    await new Promise((r) => setTimeout(r, 200));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

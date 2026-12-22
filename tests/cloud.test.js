// „Speicher verbinden“ mit echtem rclone: ein WebDAV-Server (rclone serve) spielt die Cloud. Eigene rclone.conf, die echte bleibt unberührt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ordnerPruefen, ANBIETER } from '../server/cloud.js';
import { freiePorts } from './fixtures/port.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RCLONE = [process.env.KZ_RCLONE, path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links', 'rclone.exe'), path.join(os.homedir(), '.local', 'bin', 'rclone'), 'rclone']
  .filter(Boolean).find((k) => !spawnSync(k, ['version']).error);
const warte = async (fn) => { for (let i = 0; i < 100; i++) { try { return await fn(); } catch { await new Promise((r) => setTimeout(r, 100)); } } throw new Error('kommt nicht hoch'); };

test('Ordner als Speicher: nie Signalbox, Heimordner oder Zugangsdaten', () => {
  for (const p of [ROOT, path.dirname(ROOT), os.homedir(), path.join(os.homedir(), '.ssh'), 'relativ', path.parse(ROOT).root]) assert.throws(() => ordnerPruefen(p), undefined, p);
});

test('keine Felder, mit denen rclone Befehle ausführt', () => {
  for (const a of Object.values(ANBIETER)) for (const f of [...a.felder.map((x) => x.id), ...Object.keys(a.fest || {})]) assert.doesNotMatch(f, /command|^ssh$|_cmd/);
});

test('verbinden, Dateien sehen, trennen', { skip: !RCLONE && 'rclone fehlt' }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-cloud-'));
  const wolke = path.join(tmp, 'wolke'), standard = path.join(tmp, 'standard'), conf = path.join(tmp, 'rclone.conf');
  for (const d of [wolke, standard]) fs.mkdirSync(d);
  fs.writeFileSync(path.join(wolke, 'aus-der-cloud.txt'), 'x');
  fs.writeFileSync(path.join(standard, 'vorher.txt'), 'x');
  fs.writeFileSync(conf, '');
  const [port, dav] = await freiePorts(2);
  const env = { ...process.env, RCLONE_CONFIG: conf };
  const cloud = spawn(RCLONE, ['serve', 'webdav', wolke, '--addr', `127.0.0.1:${dav}`, '--user', 'ich', '--pass', 'geheim'], { stdio: 'ignore', env });
  const srv = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, stdio: 'ignore',
    env: { ...env, KZ_DATA: path.join(tmp, 'data'), KZ_PORT: String(port), KZ_KEIN_SCAN: '1', KZ_CACHE: path.join(tmp, 'c.json'), KZ_DRIVE: standard, KZ_RCLONE: RCLONE, KZ_HOST: '' } });
  const url = `http://127.0.0.1:${port}`;
  const post = (p, body) => fetch(url + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, json: await r.json() }));
  const namen = async () => (await (await fetch(url + '/api/dateien')).json()).eintraege.map((e) => e.name);
  const felder = { url: `http://127.0.0.1:${dav}`, user: 'ich', pass: 'geheim' };
  try {
    await warte(() => fetch(url + '/'));
    await warte(() => fetch(`http://127.0.0.1:${dav}/`));
    assert.deepEqual(await namen(), ['vorher.txt']);

    const falsch = await post('/api/cloud/verbinden', { anbieter: 'webdav', felder: { ...felder, pass: 'falsch' } });
    assert.equal(falsch.status, 502);
    assert.equal(fs.readFileSync(conf, 'utf8').includes('signalbox-'), false);
    assert.equal((await post('/api/cloud/verbinden', { anbieter: 'gibtsnicht' })).status, 400);
    assert.equal((await post('/api/cloud/verbinden', { anbieter: 'webdav', felder: { ...felder, user: 'a\nssh = x' } })).status, 400);

    const ok = await post('/api/cloud/verbinden', { anbieter: 'webdav', felder });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal(fs.readFileSync(conf, 'utf8').includes('geheim'), false, 'Passwort steht nicht im Klartext in der rclone.conf');
    assert.deepEqual(await namen(), ['aus-der-cloud.txt']);
    assert.equal((await (await fetch(url + '/api/cloud')).json()).aktiv.name, 'WebDAV');

    assert.equal((await post('/api/cloud/trennen', {})).status, 200);
    assert.deepEqual(await namen(), ['vorher.txt']);
    assert.equal(fs.readFileSync(conf, 'utf8').includes('signalbox-'), false);
  } finally {
    srv.kill();
    cloud.kill();
    await new Promise((r) => setTimeout(r, 300));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

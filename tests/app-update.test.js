import { execFileSync } from 'node:child_process';
// Update-Server der Windows-App: ohne Login lesbar, liefert nur die Datei aus latest.json, nichts anderes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const schlaf = (ms) => new Promise((r) => setTimeout(r, ms));

async function starten(t, updates) {
  const daten = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-appupd-'));
  const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, KZ_DATA: daten, KZ_CACHE: path.join(daten, 'tokens.json'), KZ_PORT: '0', KZ_HOST: 'kz.test', KZ_KEIN_SCAN: '1', KZ_APP_UPDATES: updates } });
  let ausgabe = '';
  server.stdout.on('data', (c) => { ausgabe += c; });
  server.stderr.on('data', (c) => { ausgabe += c; });
  t.after(async () => { if (server.exitCode === null) { const zu = once(server, 'exit'); server.kill(); await zu; } fs.rmSync(daten, { recursive: true, force: true }); });
  let port;
  for (let i = 0; i < 200 && !port; i++) { port = /läuft auf http:\/\/localhost:(\d+)/.exec(ausgabe)?.[1]; if (!port) await schlaf(25); }
  if (!port) throw new Error(`Server startet nicht: ${ausgabe}`);
  return (pfad) => fetch(`http://127.0.0.1:${port}${pfad}`);
}

test('App-Update: ohne Veröffentlichung 404, danach nur die Datei aus latest.json, ohne Login', { timeout: 30000 }, async (t) => {
  const updates = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-appupd-dateien-'));
  t.after(() => fs.rmSync(updates, { recursive: true, force: true }));
  const holen = await starten(t, updates);

  assert.equal((await holen('/api/app/neueste')).status, 404, 'nichts veröffentlicht');
  assert.equal((await holen('/api/alles')).status, 401, 'der Rest der API bleibt hinter dem Login');
  assert.equal((await holen('/api/zugang')).status, 401);

  const inhalt = crypto.randomBytes(3000);
  fs.writeFileSync(path.join(updates, 'chico-signalbox-1.2.3.exe'), inhalt);
  fs.writeFileSync(path.join(updates, 'chico-signalbox-0.0.1.exe'), 'alt');
  fs.writeFileSync(path.join(updates, 'geheim.txt'), 'nicht ausliefern');
  fs.writeFileSync(path.join(updates, 'latest.json'), JSON.stringify({ version: '1.2.3', datei: 'chico-signalbox-1.2.3.exe', sha256: 'x', signatur: 'y', groesse: inhalt.length, hinweis: 'neu' }));

  const m = await (await holen('/api/app/neueste')).json();
  assert.equal(m.version, '1.2.3');

  const r = await holen('/api/app/datei/chico-signalbox-1.2.3.exe');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-length'), String(inhalt.length));
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), inhalt);

  // alte Version, fremde Dateien und Pfadtricks gibt es nicht
  for (const pfad of ['/api/app/datei/chico-signalbox-0.0.1.exe', '/api/app/datei/geheim.txt', '/api/app/datei/latest.json',
    '/api/app/datei/..%2Fgeheim.txt', '/api/app/datei/%2e%2e%2Fchico-signalbox-1.2.3.exe']) {
    assert.equal((await holen(pfad)).status, 404, pfad);
  }

  // kaputtes Manifest oder ein Dateiname, der nicht zum Muster passt, liefert nichts
  fs.writeFileSync(path.join(updates, 'latest.json'), JSON.stringify({ version: '9', datei: '../geheim.txt' }));
  assert.equal((await holen('/api/app/neueste')).status, 404);
  fs.writeFileSync(path.join(updates, 'latest.json'), '{kaputt');
  assert.equal((await holen('/api/app/neueste')).status, 404);
});

test('App-Update: die Signatur-Nachricht bindet Version und Hash (kein Zurückspielen alter Versionen)', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const nachricht = (v, h) => Buffer.from(`kommandozentrale-app ${v} ${h}`);
  const sig = crypto.sign(null, nachricht('1.0.1', 'abc'), privateKey);
  assert.ok(crypto.verify(null, nachricht('1.0.1', 'abc'), publicKey, sig));
  assert.ok(!crypto.verify(null, nachricht('1.0.0', 'abc'), publicKey, sig), 'andere Version');
  assert.ok(!crypto.verify(null, nachricht('1.0.1', 'abd'), publicKey, sig), 'anderer Hash');
  // die rohen 32 Bytes, die in die App kommen, sind die letzten 32 Bytes der SPKI-DER-Form
  assert.equal(publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).length, 32);
});

test('Neue latest.json: offene Apps werden sofort benachrichtigt (Ereignis „update“)', { timeout: 15000 }, async () => {
  const { default: fs } = await import('node:fs');
  const { default: os } = await import('node:os');
  const { default: path } = await import('node:path');
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-upd-'));
  const vorher = process.env.KZ_APP_UPDATES;
  process.env.KZ_APP_UPDATES = ordner;
  const { bus } = await import('../server/router.js');
  await import('../server/app-update.js?melden');
  const kam = new Promise((ok) => bus.addEventListener('update', ok, { once: true }));
  const wach = setTimeout(() => {}, 14000); // watchFile hält den Testprozess nicht offen
  await new Promise((r) => setTimeout(r, 500));
  fs.writeFileSync(path.join(ordner, 'latest.json'), JSON.stringify({ version: '9.0.0', datei: 'chico-signalbox-9.0.0.exe' }));
  await kam;
  clearTimeout(wach);
  if (vorher === undefined) delete process.env.KZ_APP_UPDATES; else process.env.KZ_APP_UPDATES = vorher;
});

test('git pull holt die exe aus dem Zweig app-update', async () => {
  const { ausGitHolen } = await import('../server/app-update.js');
  const basis = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-git-'));
  const [quelle, server, ziel] = ['quelle', 'server', 'ziel'].map((n) => path.join(basis, n));
  const git = (ordner, ...args) => execFileSync('git', ['-C', ordner, '-c', 'user.name=t', '-c', 'user.email=t@t.invalid', ...args], { stdio: 'pipe' });
  const veroeffentlichen = (version) => {
    fs.writeFileSync(path.join(quelle, 'latest.json'), JSON.stringify({ version, datei: `chico-signalbox-${version}.exe` }));
    fs.writeFileSync(path.join(quelle, `chico-signalbox-${version}.exe`), `exe ${version}`);
    git(quelle, 'checkout', '-q', '--orphan', `neu-${version}`);
    git(quelle, 'add', '-A'); git(quelle, 'commit', '-qm', version); git(quelle, 'branch', '-qM', 'app-update');
    fs.rmSync(path.join(quelle, `chico-signalbox-${version}.exe`));
  };
  fs.mkdirSync(quelle);
  git(quelle, 'init', '-qb', 'main');
  git(quelle, 'commit', '-qm', 'leer', '--allow-empty');
  execFileSync('git', ['clone', '-q', quelle, server], { stdio: 'pipe' });
  assert.equal(await ausGitHolen(server, ziel), false);
  for (const version of ['1.0.0', '1.0.1']) {
    veroeffentlichen(version);
    git(server, 'fetch', '-q'); // macht auch `git pull`
    assert.equal(await ausGitHolen(server, ziel), true);
    assert.equal(fs.readFileSync(path.join(ziel, `chico-signalbox-${version}.exe`), 'utf8'), `exe ${version}`);
  }
  assert.ok(!fs.existsSync(path.join(ziel, 'chico-signalbox-1.0.0.exe')));
  assert.equal(await ausGitHolen(server, ziel), false);
  fs.rmSync(basis, { recursive: true, force: true });
});

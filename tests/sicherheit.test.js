// Sicherheits-Schalter: neue Installation alles aus, bestehende alles an, Ändern nur entsperrt und nie mit API-Schlüssel.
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
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

async function starten(t, sitzungen) {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-sicher-'));
  fs.writeFileSync(path.join(ordner, 'zugang.json'), JSON.stringify({ version: 1, passwort: null, totp: null, sitzungen }));
  const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, KZ_DATA: ordner, KZ_CACHE: path.join(ordner, 'tokens.json'), KZ_PORT: '0', KZ_HOST: 'kz.test', KZ_KEIN_SCAN: '1' } });
  let ausgabe = '', port;
  server.stdout.on('data', (c) => { ausgabe += c; });
  server.stderr.on('data', (c) => { ausgabe += c; });
  for (let i = 0; i < 400 && !port; i++) { port = /läuft auf http:\/\/localhost:(\d+)/.exec(ausgabe)?.[1]; if (!port) await new Promise((r) => setTimeout(r, 25)); }
  assert.ok(port, ausgabe);
  t.after(async () => { const zu = once(server, 'exit'); server.kill(); await zu; fs.rmSync(ordner, { recursive: true, force: true }); });
  const anfrage = async (pfad, token, body) => {
    const r = await fetch(`http://127.0.0.1:${port}${pfad}`, { method: body ? 'POST' : 'GET',
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, text: await r.text() };
  };
  return { ordner, anfrage, datei: () => JSON.parse(fs.readFileSync(path.join(ordner, 'sicherheit.json'), 'utf8')) };
}

test('neue Installation: alles aus', async (t) => {
  const { datei, anfrage } = await starten(t, []);
  assert.deepEqual(datei(), { hello: false, fern: false, dauerhaft: false, appStunden: 24, ntfy: '' });
  assert.equal((await anfrage('/h/' + 'x'.repeat(43) + '?text=hallo')).text.includes('"chat"'), false, 'Geheim-Link gibt es nicht mehr');
});

test('bestehende Installation: alles an, Chats nie mit API-Schlüssel, Windows-App läuft ab', async (t) => {
  const alt = new Date(Date.now() - 2 * 3600e3).toISOString(), jetzt = new Date().toISOString();
  const { datei, anfrage, ordner } = await starten(t, [
    { id: 's-w', art: 'app', name: 'Windows-App (PC)', hash: sha('win'), erstellt: alt, zuletzt: jetzt, ablauf: null },
    { id: 's-k', art: 'schluessel', name: 'Brücke', hash: sha('key'), erstellt: alt, zuletzt: jetzt, ablauf: null },
  ]);
  assert.equal(datei().hello && datei().fern && datei().dauerhaft, true);
  assert.equal((await anfrage('/api/chat/neu', 'key', { text: 'x' })).status, 403);
  assert.equal((await anfrage('/api/sicherheit', 'key', { fern: false })).status, 403);
  assert.equal((await anfrage('/api/sicherheit', 'win', { fern: false })).status, 403, 'nicht entsperrt');
  assert.equal((await anfrage('/api/alles', 'win')).status, 200);
  assert.equal((await anfrage('/api/sicherheit', 'key', { ntfy: 'https://ntfy.sh/fremd' })).status, 403, 'Alarme nie mit API-Schlüssel umleiten');
  assert.equal((await anfrage('/api/sicherheit/ntfy-test', 'key', {})).status, 403);
  assert.equal((await anfrage('/api/sicherheit', 'win', { ntfy: 'https://ntfy.sh/fremd' })).status, 403, 'nicht entsperrt');
  fs.writeFileSync(path.join(ordner, 'sicherheit.json'), JSON.stringify({ ...datei(), hello: false, appStunden: 1 }));
  assert.equal((await anfrage('/api/alles', 'win')).status, 401, 'nach 1 Stunde neu anmelden');
  assert.equal((await anfrage('/api/alles', 'key')).status, 200, 'API-Schlüssel laufen nicht ab');
});

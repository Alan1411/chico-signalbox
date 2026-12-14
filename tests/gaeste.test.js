// Chat auf der Login-Seite: aus bis eine PIN gesetzt ist, PIN nur entsperrt, Sperren gegen Raten und Spam.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

test('Login-Chat', async (t) => {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-gast-')), jetzt = new Date().toISOString();
  const s = (id, art, token, mehr) => ({ id, art, name: id, hash: sha(token), erstellt: jetzt, zuletzt: jetzt, ablauf: null, ...mehr });
  fs.writeFileSync(path.join(ordner, 'zugang.json'), JSON.stringify({ version: 1, passwort: null, totp: null,
    sitzungen: [s('s-w', 'app', 'besitzer', { dauerhaft: true }), s('s-k', 'schluessel', 'key')] }));
  const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, KZ_DATA: ordner, KZ_CACHE: path.join(ordner, 't.json'), KZ_PORT: '0', KZ_HOST: 'kz.test', KZ_KEIN_SCAN: '1' } });
  let ausgabe = '', port;
  server.stdout.on('data', (c) => { ausgabe += c; });
  server.stderr.on('data', (c) => { ausgabe += c; });
  for (let i = 0; i < 400 && !port; i++) { port = /läuft auf http:\/\/localhost:(\d+)/.exec(ausgabe)?.[1]; if (!port) await new Promise((r) => setTimeout(r, 25)); }
  assert.ok(port, ausgabe);
  t.after(async () => { const zu = once(server, 'exit'); server.kill(); await zu; fs.rmSync(ordner, { recursive: true, force: true }); });
  const a = async (pfad, { body, token, gast, ip = '1.1.1.1' } = {}) => {
    const r = await fetch(`http://127.0.0.1:${port}${pfad}`, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
      headers: { 'x-forwarded-for': ip, 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }), ...(gast && { 'x-gast': gast }) } });
    const text = await r.text();
    return { status: r.status, ...(text.startsWith('{') ? JSON.parse(text) : { text }) };
  };

  assert.equal((await a('/api/gaeste/status')).an, false);
  assert.equal((await a('/api/gaeste/anmelden', { body: { pin: '1234' } })).status, 404);
  assert.equal((await a('/api/gaestechat/pin', { body: { pin: '1234' } })).status, 401, 'ohne Anmeldung');
  assert.equal((await a('/api/gaestechat/pin', { body: { pin: '1234' }, token: 'key' })).status, 403, 'nie mit API-Schlüssel');
  assert.equal((await a('/api/gaestechat/pin', { body: { pin: '12' }, token: 'besitzer' })).status, 400);
  assert.equal((await a('/api/gaestechat/pin', { body: { pin: '4711' }, token: 'besitzer' })).status, 200);
  assert.equal((await a('/api/gaeste/status')).an, true);
  assert.equal(fs.readFileSync(path.join(ordner, 'gaeste.json'), 'utf8').includes('4711'), false);

  // Ohne PIN nichts sehen, mit PIN nur den Chat
  assert.equal((await a('/api/gaeste/liste')).status, 403);
  const { token } = await a('/api/gaeste/anmelden', { body: { pin: '4711' } });
  assert.ok(token);
  assert.equal((await a('/api/alles', { gast: token, token })).status, 401);
  assert.equal((await a('/api/gaeste/senden', { gast: token, body: { name: 'Mia', text: 'Hallo <img onerror=x>' } })).status, 200);
  assert.equal((await a('/api/gaeste/senden', { gast: token, body: { name: 'Mia', text: 'nochmal' } })).status, 429, 'zu schnell');
  assert.equal((await a('/api/gaeste/senden', { gast: token, ip: '2.2.2.2', body: { name: 'bot', text: 'x', webseite: 'spam' } })).status, 200);
  assert.equal((await a('/api/gaeste/senden', { token: 'besitzer', gast: token, body: { name: 'egal', text: 'Antwort' } })).status, 200);
  const { nachrichten } = await a('/api/gaeste/liste', { gast: token });
  assert.deepEqual(nachrichten.map((n) => [n.text, !!n.ich]), [['Hallo <img onerror=x>', false], ['Antwort', true]]);
  assert.equal((await a('/api/gaestechat/loeschen', { token: 'besitzer', body: { id: nachrichten[0].id } })).status, 200);
  assert.equal((await a('/api/gaeste/liste', { gast: token })).nachrichten.length, 1);

  // Raten: 5 je Adresse, 30 insgesamt am Tag, auch die richtige PIN geht dann nicht mehr
  for (let i = 0; i < 5; i++) assert.equal((await a('/api/gaeste/anmelden', { ip: '3.3.3.3', body: { pin: '0000' } })).status, 403);
  assert.equal((await a('/api/gaeste/anmelden', { ip: '3.3.3.3', body: { pin: '4711' } })).status, 429);
  for (let i = 0; i < 25; i++) await a('/api/gaeste/anmelden', { ip: `4.4.4.${i}`, body: { pin: '0000' } });
  assert.equal((await a('/api/gaeste/anmelden', { ip: '5.5.5.5', body: { pin: '4711' } })).status, 429);

  // Neue PIN wirft alle Gäste raus
  assert.equal((await a('/api/gaestechat/pin', { token: 'besitzer', body: { pin: '9999' } })).status, 200);
  assert.equal((await a('/api/gaeste/liste', { gast: token })).status, 403);
});

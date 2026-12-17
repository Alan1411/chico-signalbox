// Chat auf der Login-Seite: aus bis eine PIN gesetzt ist, PIN nur entsperrt, Sperren gegen Raten und Spam.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const KANDIDATEN = [process.env.KZ_RCLONE, path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links', 'rclone.exe'), path.join(os.homedir(), '.local', 'bin', 'rclone'), 'rclone'];
const RCLONE = KANDIDATEN.find((k) => k && spawnSync(k, ['version']).status === 0);
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

test('Login-Chat', async (t) => {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-gast-')), jetzt = new Date().toISOString();
  const drive = path.join(ordner, 'drive');
  fs.mkdirSync(drive);
  const s = (id, art, token, mehr) => ({ id, art, name: id, hash: sha(token), erstellt: jetzt, zuletzt: jetzt, ablauf: null, ...mehr });
  fs.writeFileSync(path.join(ordner, 'zugang.json'), JSON.stringify({ version: 1, passwort: null, totp: null,
    sitzungen: [s('s-w', 'app', 'besitzer', { dauerhaft: true }), s('s-k', 'schluessel', 'key')] }));
  const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, KZ_DATA: ordner, KZ_CACHE: path.join(ordner, 't.json'), KZ_PORT: '0', KZ_HOST: 'kz.test', KZ_KEIN_SCAN: '1', KZ_DRIVE: drive, ...(RCLONE && { KZ_RCLONE: RCLONE }) } });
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

  // Antworten, Reaktionen, nur Eigenes löschen
  const erste = (await a('/api/gaeste/liste', { gast: token })).nachrichten[0];
  assert.equal((await a('/api/gaeste/loeschen', { gast: token, body: { id: erste.id } })).status, 403, 'fremde Nachricht');
  assert.equal((await a('/api/gaeste/senden', { gast: token, ip: '6.6.6.6', body: { name: 'Mia', text: 'dazu', antwort: erste.id } })).status, 200);
  assert.equal((await a('/api/gaeste/reaktion', { gast: token, body: { id: erste.id, emoji: '👍' } })).status, 200);
  assert.equal((await a('/api/gaeste/reaktion', { gast: token, body: { id: erste.id, emoji: '<b>' } })).status, 400);
  const liste = (await a('/api/gaeste/liste', { gast: token })).nachrichten;
  assert.deepEqual(liste[0].reaktionen, [{ emoji: '👍', anzahl: 1, meins: true }]);
  assert.equal(liste.at(-1).antwort.text, 'Antwort');
  assert.equal(liste.at(-1).meins, true);
  assert.equal('von' in liste.at(-1), false);
  assert.equal((await a('/api/gaeste/loeschen', { gast: token, body: { id: liste.at(-1).id } })).status, 200);

  // Datei: nur mit PIN, landet im Drive-Ordner, ohne Pfad nach draußen
  const hoch = (gast, datei, ip = '7.7.7.7') => fetch(`http://127.0.0.1:${port}/api/gaeste/datei?name=Mia&datei=${encodeURIComponent(datei)}`,
    { method: 'POST', body: 'Inhalt', headers: { 'x-forwarded-for': ip, ...(gast && { 'x-gast': gast }) } });
  assert.equal((await hoch('', 'x.txt')).status, 403);
  if (RCLONE) {
    assert.equal((await hoch(token, '../../boese.html')).status, 200);
    assert.deepEqual(fs.readdirSync(drive), ['Claude']);
    const [abgelegt] = fs.readdirSync(path.join(drive, 'Claude', 'Login-Chat'));
    assert.match(abgelegt, /^\d{4}-\d\d-\d\d_[0-9a-f]{8}_boese\.html$/);
    const mit = (await a('/api/gaeste/liste', { gast: token })).nachrichten.at(-1);
    assert.deepEqual(mit.datei, { name: 'boese.html', groesse: 6 });
    const r = await fetch(`http://127.0.0.1:${port}/api/gaeste/datei?id=${mit.id}`, { headers: { 'x-gast': token } });
    assert.match(r.headers.get('content-disposition'), /^attachment/);
    assert.equal(await r.text(), 'Inhalt');
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/gaeste/datei?id=${mit.id}`)).status, 403);
    const { karte } = await a('/api/gaeste/karte', { gast: token, body: { id: mit.id } });
    assert.equal(await (await fetch(`http://127.0.0.1:${port}/api/gaeste/datei?karte=${karte}`)).text(), 'Inhalt');
    // Name, der mitten im Emoji abgeschnitten wird: Download darf den Server nicht beenden
    assert.equal((await hoch(token, `${'a'.repeat(99)}😀.txt`, '7.7.7.8')).status, 200);
    const lang = (await a('/api/gaeste/liste', { gast: token })).nachrichten.at(-1);
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/gaeste/datei?id=${lang.id}`, { headers: { 'x-gast': token } })).status, 200);
    assert.equal((await a('/api/gaeste/status')).an, true);
  }

  // Gäste höchstens 5 GB; die Anfrage behauptet nur die Größe und bricht ab, es wird nichts übertragen
  const riesig = await new Promise((ok, nein) => {
    const r = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/api/gaeste/datei?name=Mia&datei=gross.bin',
      headers: { 'x-gast': token, 'x-forwarded-for': '8.8.8.8', 'content-length': 5 * 1024 ** 3 + 1 } }, (res) => { ok(res.statusCode); r.destroy(); });
    r.on('error', nein);
    r.flushHeaders();
  });
  assert.equal(riesig, 429, 'über dem Tageslimit');

  // Viele Versuche gleichzeitig, Rumpf erst später: trotzdem nur 5
  const wartend = Array.from({ length: 30 }, () => {
    const body = JSON.stringify({ pin: '0000' });
    const r = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/api/gaeste/anmelden', headers: { 'x-forwarded-for': '9.9.9.9', 'content-type': 'application/json', 'content-length': body.length } });
    const status = new Promise((ok, nein) => { r.on('response', (res) => { res.resume(); ok(res.statusCode); }); r.on('error', nein); });
    r.flushHeaders();
    return { r, body, status };
  });
  await new Promise((ok) => setTimeout(ok, 300));
  for (const w of wartend) w.r.end(w.body);
  const codes = await Promise.all(wartend.map((w) => w.status));
  assert.equal(codes.filter((c) => c === 403).length, 5, `nur 5 Versuche: ${codes}`);
  assert.equal(codes.filter((c) => c === 429).length, 25);

  // Raten: 5 je Adresse, 30 insgesamt am Tag, auch die richtige PIN geht dann nicht mehr
  for (let i = 0; i < 5; i++) assert.equal((await a('/api/gaeste/anmelden', { ip: '3.3.3.3', body: { pin: '0000' } })).status, 403);
  assert.equal((await a('/api/gaeste/anmelden', { ip: '3.3.3.3', body: { pin: '4711' } })).status, 429);
  for (let i = 0; i < 25; i++) await a('/api/gaeste/anmelden', { ip: `4.4.4.${i}`, body: { pin: '0000' } });
  assert.equal((await a('/api/gaeste/anmelden', { ip: '5.5.5.5', body: { pin: '4711' } })).status, 429);

  // Neue PIN wirft alle Gäste raus
  assert.equal((await a('/api/gaestechat/pin', { token: 'besitzer', body: { pin: '9999' } })).status, 200);
  assert.equal((await a('/api/gaeste/liste', { gast: token })).status, 403);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { anweisung, anweisungen } from '../server/rdp.js';
import { base32, totp, passwortHash } from '../server/login.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const schlaf = (ms) => new Promise((r) => setTimeout(r, ms));
async function bis(fn, ms = 5000) {
  for (const ende = Date.now() + ms; Date.now() < ende; await schlaf(10)) { const v = await fn(); if (v) return v; }
  throw new Error('Zeitüberschreitung');
}
async function lauschen(server) { server.listen(0, '127.0.0.1'); await once(server, 'listening'); return server.address().port; }

const NAMEN = ['VERSION_1_5_0', 'hostname', 'port', 'security', 'ignore-cert', 'resize-method', 'enable-wallpaper',
  'enable-font-smoothing', 'server-layout', 'width', 'height', 'dpi', 'username', 'password', 'domain', 'unbekannt', '__proto__'];

async function umgebung(t, { host = '', modus = 'normal' } = {}) {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-rdp-'));
  const token = crypto.randomBytes(32).toString('base64url');
  const geheimnis = base32(crypto.randomBytes(20));
  const sha = (x) => crypto.createHash('sha256').update(x).digest('hex');
  fs.writeFileSync(path.join(ordner, 'zugang.json'), JSON.stringify({ passwort: passwortHash('rdp-test-passwort'), totp: { geheimnis, letzterSchritt: -1 }, sitzungen: [
    { id: 'test', art: 'browser', hash: sha(token), zuletzt: new Date().toISOString() },
    { id: 'key', art: 'schluessel', hash: sha('rdp-schluessel'), zuletzt: new Date().toISOString() }] }));
  const verbindungen = [], sockets = new Set();
  const merken = (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); s.on('error', () => {}); return s; };
  const guacd = net.createServer((socket) => {
    merken(socket);
    const v = { socket, empfangen: [], zu: false };
    verbindungen.push(v);
    socket.on('close', () => { v.zu = true; });
    const parser = anweisungen((teile) => {
      v.empfangen.push(teile);
      if (teile[0] === 'select' && modus !== 'still') socket.write(anweisung('args', ...NAMEN));
      if (teile[0] === 'connect') {
        if (modus === 'fehler') return socket.end(anweisung('error', 'Backend-Detail', 0x204));
        socket.write(anweisung('ready', '$test'));
        if (modus === 'normal') socket.write(anweisung('name', 'Testdesktop'));
      }
    });
    socket.on('data', (c) => { try { parser(c); } catch (e) { v.fehler = e; socket.destroy(); } });
  });
  const gp = await lauschen(guacd);
  const server = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT, windowsHide: true,
    env: { ...process.env, KZ_DATA: ordner, KZ_CACHE: path.join(ordner, 'tokens.json'), KZ_PORT: '0', KZ_HOST: host, KZ_KEIN_SCAN: '1', KZ_GUACD: `127.0.0.1:${gp}` },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let ausgabe = '';
  server.stdout.on('data', (c) => { ausgabe += c; });
  server.stderr.on('data', (c) => { ausgabe += c; });
  // Der echte Server darf Port 0 verwenden, damit parallele Tests nicht kollidieren.
  let port;
  const proxy = http.createServer();
  t.after(async () => {
    for (const s of sockets) s.destroy();
    proxy.close(); guacd.close();
    if (server.exitCode === null) { const zu = once(server, 'exit'); server.kill(); await zu; }
    fs.rmSync(ordner, { recursive: true, force: true });
  });
  try { port = await bis(() => /läuft auf http:\/\/localhost:(\d+)/.exec(ausgabe)?.[1]); }
  catch { throw new Error(`Server startet nicht: ${ausgabe}`); }
  // Node 22 WebSocket hat keine Header-Option: nur dieser Test-Proxy ergänzt Browser-Origin/Cookie.
  proxy.on('upgrade', (req, client, head) => {
    merken(client);
    const upstream = merken(net.createConnection({ host: '127.0.0.1', port: Number(port) }, () => {
      const headers = { ...req.headers, host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, cookie: `kz=${token}` };
      upstream.write(`GET ${req.url} HTTP/1.1\r\n${Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join('')}\r\n`);
      if (head.length) upstream.write(head);
      client.pipe(upstream).pipe(client);
    }));
    client.on('close', () => upstream.destroy()); upstream.on('close', () => client.destroy());
  });
  const pp = await lauschen(proxy);
  return {
    verbindungen, token, ordner, port: Number(port), guacd, geheimnis,
    async verbinden(query = 'ziel=pc') {
      const ws = new WebSocket(`ws://127.0.0.1:${pp}/api/rdp/tunnel?${query}`, 'guacamole');
      const nachrichten = [];
      ws.addEventListener('message', (e) => nachrichten.push(e.data));
      const zu = new Promise((ok) => ws.addEventListener('close', ok, { once: true }));
      await new Promise((ok, nein) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', nein, { once: true }); });
      return { ws, nachrichten, zu };
    },
  };
}

function upgrade(port, headers = {}, pfad = '/api/rdp/tunnel?ziel=pc') {
  return new Promise((ok, nein) => {
    const req = http.request({ host: '127.0.0.1', port, path: pfad, headers: {
      connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-key': crypto.randomBytes(16).toString('base64'),
      'sec-websocket-version': '13', origin: `http://127.0.0.1:${port}`, ...headers,
    } });
    req.on('response', (res) => { res.resume(); ok({ status: res.statusCode }); });
    req.on('upgrade', (res, socket, head) => ok({ status: res.statusCode, socket, head, headers: res.headers }));
    req.on('error', nein); req.end();
  });
}

function clientFrame(text, op = 1, fin = true) {
  const inhalt = Buffer.from(text), kopf = Buffer.alloc(inhalt.length < 126 ? 6 : inhalt.length < 65536 ? 8 : 14);
  kopf[0] = (fin ? 128 : 0) | op;
  if (kopf.length === 6) kopf[1] = 128 | inhalt.length;
  else if (kopf.length === 8) { kopf[1] = 254; kopf.writeUInt16BE(inhalt.length, 2); }
  else { kopf[1] = 255; kopf.writeBigUInt64BE(BigInt(inhalt.length), 2); }
  const maske = crypto.randomBytes(4); maske.copy(kopf, kopf.length - 4);
  for (let i = 0; i < inhalt.length; i++) inhalt[i] ^= maske[i % 4];
  return Buffer.concat([kopf, inhalt]);
}

test('Guacamole-Parser: Codepoints, UTF-8-Stücke, eingebettete Trennzeichen und Grenzen', () => {
  const fertig = [], parser = anweisungen((a, roh) => fertig.push({ a, roh }));
  const nachricht = anweisung('name', 'Grüße 😀,;') + anweisung('sync', 42);
  assert.match(nachricht, /9\.Grüße 😀,;/);
  for (const b of Buffer.from(nachricht)) parser(Buffer.from([b]));
  assert.deepEqual(fertig.map((x) => x.a), [['name', 'Grüße 😀,;'], ['sync', '42']]);
  assert.equal(fertig.map((x) => x.roh).join(''), nachricht);
  assert.throws(() => anweisungen(() => {})('x.foo;'));
  assert.throws(() => anweisungen(() => {})('9999999.x'));
  assert.throws(() => anweisungen(() => {})(Buffer.from([0xff])));
});

for (const [ziel, port, breite, hoehe, dpi] of [['pc', '13389', '320', '2160', '300'], ['vps', '3389', '3840', '240', '72']]) {
  test(`RDP ${ziel}: Handshake, Werte, UUID, komplette Nachrichten, Ping und Schließen`, { timeout: 10000 }, async (t) => {
    const u = await umgebung(t);
    const { ws, nachrichten, zu } = await u.verbinden(`ziel=${ziel}&breite=${ziel === 'pc' ? 1 : 9999}&hoehe=${ziel === 'pc' ? 9999 : 1}&dpi=${ziel === 'pc' ? 999 : 1}&username=NICHT-UEBERNEHMEN&password=GEHEIM`);
    await bis(() => nachrichten.length >= 2);
    assert.equal(ws.protocol, 'guacamole');
    assert.match(nachrichten[0], /^0\.,36\.[0-9a-f-]{36};$/);
    assert.equal(nachrichten[1], anweisung('name', 'Testdesktop'));
    const v = u.verbindungen[0];
    assert.deepEqual(v.empfangen.map((x) => x[0]), ['select', 'size', 'audio', 'video', 'image', 'timezone', 'connect']);
    assert.deepEqual(v.empfangen[0], ['select', 'rdp']);
    assert.deepEqual(v.empfangen[1], ['size', breite, hoehe, dpi]);
    assert.deepEqual(v.empfangen[4], ['image', 'image/png', 'image/jpeg', 'image/webp']);
    assert.deepEqual(v.empfangen[5], ['timezone', 'Europe/Berlin']);
    assert.deepEqual(v.empfangen[6], ['connect', 'VERSION_1_5_0', '127.0.0.1', port, 'any', 'true', 'display-update', 'false', 'true', 'de-de-qwertz', breite, hoehe, dpi, '', '', '', '', '']);
    const guac = anweisung('name', 'Grüße 😀,;'), bytes = Buffer.from(guac);
    const schnitt = bytes.indexOf(Buffer.from('😀')) + 2;
    v.socket.write(bytes.subarray(0, schnitt));
    await schlaf(30);
    assert.equal(nachrichten.length, 2);
    v.socket.write(Buffer.concat([bytes.subarray(schnitt), Buffer.from(anweisung('sync', 123))]));
    await bis(() => nachrichten.length === 4);
    assert.deepEqual(nachrichten.slice(2), [guac, anweisung('sync', 123)]);
    const ping = anweisung('', 'ping', 12345);
    ws.send(ping + anweisung('key', 65, 1));
    await bis(() => nachrichten.includes(ping) && v.empfangen.some((x) => x[0] === 'key'));
    assert.ok(!v.empfangen.some((x) => x[0] === ''));
    const verlauf = JSON.parse(fs.readFileSync(path.join(u.ordner, 'verlauf.json'), 'utf8')).eintraege;
    assert.equal(verlauf.length, 1); assert.equal(verlauf[0].wer, 'ich');
    assert.match(verlauf[0].text, /Remote-Desktop geöffnet:/);
    assert.ok(!JSON.stringify(verlauf).includes('GEHEIM'));
    ws.close(); await zu;
    await bis(() => v.zu);
  });
}

test('RDP: Anmeldung, Entsperren, Origin, Host, Ziel, Handshake, Sperren und Status', { timeout: 15000 }, async (t) => {
  const u = await umgebung(t, { host: 'kz.test' });
  assert.equal((await upgrade(u.port)).status, 401);
  assert.equal((await upgrade(u.port, { origin: 'https://fremd.example' })).status, 403);
  assert.equal((await upgrade(u.port, { origin: '' })).status, 403);
  assert.equal((await upgrade(u.port, { host: 'fremd.example' })).status, 403);
  const auth = { authorization: `Bearer ${u.token}` };
  const basis = `http://127.0.0.1:${u.port}`;
  const post = (p, headers, body = {}) => fetch(basis + p, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const entsperren = (schritt) => post('/api/entsperren', auth, { passwort: 'rdp-test-passwort', code: totp(u.geheimnis, schritt) });

  // Remote-Desktop steuert PC und Server: gesperrt kein Tunnel und kein Status, API-Schlüssel nie
  assert.equal((await upgrade(u.port, auth)).status, 403);
  assert.equal((await fetch(basis + '/api/rdp/status', { headers: auth })).status, 403);
  assert.equal((await upgrade(u.port, { authorization: 'Bearer rdp-schluessel' })).status, 403);
  assert.equal((await fetch(basis + '/api/rdp/status', { headers: { authorization: 'Bearer rdp-schluessel' } })).status, 403);
  assert.equal((await post('/api/entsperren', auth, { passwort: 'falsch', code: totp(u.geheimnis, Math.floor(Date.now() / 30000)) })).status, 403);
  assert.equal((await post('/api/entsperren', { authorization: 'Bearer rdp-schluessel' }, { passwort: 'rdp-test-passwort', code: totp(u.geheimnis, Math.floor(Date.now() / 30000)) })).status, 403);
  assert.equal((await upgrade(u.port, auth)).status, 403);
  const schritt = Math.floor(Date.now() / 30000);
  assert.equal((await entsperren(schritt)).status, 200);

  assert.equal((await upgrade(u.port, auth, '/api/rdp/tunnel?ziel=fremd')).status, 400);
  assert.equal((await upgrade(u.port, { ...auth, 'sec-websocket-key': 'kaputt' })).status, 400);
  assert.equal((await upgrade(u.port, auth, '/api/fremd')).status, 404);
  const bearer = await upgrade(u.port, { ...auth, origin: 'https://kz.test' });
  assert.equal(bearer.status, 101); bearer.socket.destroy();
  assert.equal((await upgrade(u.port, { authorization: 'Bearer rdp-schluessel' })).status, 403); // auch entsperrt: nie mit Schlüssel
  const { ws, nachrichten, zu } = await u.verbinden(); // Cookie
  await bis(() => nachrichten.length >= 2);
  assert.equal((await fetch(basis + '/api/rdp/status')).status, 401);
  const status = await (await fetch(basis + '/api/rdp/status', { headers: auth })).json();
  assert.equal(status.guacd, true);
  assert.equal(typeof status.pc, 'boolean'); assert.equal(typeof status.vps, 'boolean');

  // Handy-Alarm beim Öffnen des Tunnels: einmal (die zweite Verbindung kommt innerhalb der Pause), mit Ziel, Gerät und IP, sonst nichts
  const alarme = JSON.parse(fs.readFileSync(path.join(u.ordner, 'meldungen.json'), 'utf8')).eintraege.filter((m) => m.titel === 'Remote-Desktop geöffnet');
  assert.equal(alarme.length, 1);
  assert.match(alarme[0].text, /^Mein PC · Browser · IP \S+$/);
  assert.ok(!JSON.stringify(alarme).includes(u.token));

  // Sperren schließt den offenen Tunnel sofort, danach geht nichts mehr
  assert.equal((await post('/api/sperren', auth)).status, 200);
  await zu; assert.equal(ws.readyState, WebSocket.CLOSED);
  assert.ok(nachrichten.some((s) => s.includes('Manuell gesperrt')));
  assert.equal((await upgrade(u.port, auth)).status, 403);
  assert.equal((await fetch(basis + '/api/rdp/status', { headers: auth })).status, 403);

  // Wieder entsperren (nächster Zeitschritt, jeder Code gilt nur einmal), dann Widerruf der Sitzung
  assert.equal((await post('/api/entsperren', auth, { passwort: 'rdp-test-passwort', code: totp(u.geheimnis, schritt) })).status, 403);
  assert.equal((await entsperren(schritt + 1)).status, 200);
  const zweiter = await u.verbinden();
  await bis(() => zweiter.nachrichten.length >= 2);
  await post('/api/zugang/widerrufen', auth, { id: 'test' });
  await zweiter.zu; assert.equal(zweiter.ws.readyState, WebSocket.CLOSED);
  assert.ok(zweiter.nachrichten.some((s) => s.includes('Anmeldung widerrufen')));
});

test('RDP: guacd schließt, Browser erhält Fehler und wird geschlossen', { timeout: 10000 }, async (t) => {
  const u = await umgebung(t);
  const { nachrichten, zu } = await u.verbinden();
  await bis(() => nachrichten.length >= 2);
  u.verbindungen[0].socket.end();
  await zu;
  assert.ok(nachrichten.some((x) => x.startsWith('5.error,') && x.includes('PC-Brücke/RDP')));
});

test('RDP: Fehler vor ready und guacd nicht erreichbar', { timeout: 10000 }, async (t) => {
  const u = await umgebung(t, { modus: 'fehler' });
  const c = await u.verbinden(); await c.zu;
  assert.match(c.nachrichten[0], /^5\.error,/);
  assert.ok(!c.nachrichten.join('').includes('Backend-Detail'));
  await new Promise((ok) => u.guacd.close(ok));
  const d = await u.verbinden(); await d.zu;
  assert.ok(d.nachrichten[0].includes('guacd ist nicht erreichbar'));
});

test('RDP: vier Tunnel, Slot nach Abbruch wieder frei', { timeout: 10000 }, async (t) => {
  const u = await umgebung(t), clients = [];
  for (let i = 0; i < 4; i++) {
    const c = await u.verbinden(); clients.push(c);
    await bis(() => c.nachrichten.length >= 2);
  }
  assert.equal((await upgrade(u.port)).status, 503);
  clients[0].ws.close(); await clients[0].zu;
  await bis(() => u.verbindungen[0].zu);
  const frei = await u.verbinden(); await bis(() => frei.nachrichten.length >= 2);
  for (const c of [...clients.slice(1), frei]) { c.ws.close(); await c.zu; }
});

test('RDP: fragmentierte maskierte Frames, Ping/Pong, große Nachrichten und ungültige Frames', { timeout: 10000 }, async (t) => {
  const u = await umgebung(t);
  const { socket, head } = await upgrade(u.port);
  let antwort = head;
  socket.on('data', (c) => { antwort = Buffer.concat([antwort, c]); });
  await bis(() => antwort.includes(Buffer.from('Testdesktop')));
  const key = anweisung('key', 65, 1);
  const f = clientFrame(key.slice(0, 7), 1, false);
  socket.write(f.subarray(0, 3)); socket.write(f.subarray(3));
  socket.write(clientFrame('wach', 9)); socket.write(clientFrame(key.slice(7), 0));
  await bis(() => u.verbindungen[0].empfangen.some((x) => x[0] === 'key'));
  await bis(() => antwort.includes(Buffer.from([0x8a, 4, ...Buffer.from('wach')])));
  for (const n of [130, 66000]) {
    socket.write(clientFrame(anweisung('blob', 0, 'x'.repeat(n))));
    await bis(() => u.verbindungen[0].empfangen.some((x) => x[0] === 'blob' && x[2].length === n));
  }
  const zu = once(socket, 'close');
  socket.write(Buffer.from([0x81, 1, 65])); // nicht maskiert
  await zu; await bis(() => u.verbindungen[0].zu);
  assert.ok(antwort.includes(Buffer.from('Ungültige Tunnel-Nachricht')));
});

test('RDP: Handshake läuft nach 15 Sekunden ab', { timeout: 20000 }, async (t) => {
  const u = await umgebung(t, { modus: 'still' });
  const start = Date.now(), c = await u.verbinden();
  await c.zu;
  assert.ok(Date.now() - start >= 14500);
  assert.ok(c.nachrichten[0].includes('Zeitüberschreitung'));
  await bis(() => u.verbindungen[0].zu);
});

test('RDP: required/argv laufen in beide Richtungen, Standardgrößen bei ungültigen Angaben', { timeout: 10000 }, async (t) => {
  const u = await umgebung(t), c = await u.verbinden('ziel=pc&breite=NaN&hoehe=Infinity');
  await bis(() => c.nachrichten.length >= 2);
  const v = u.verbindungen[0];
  assert.deepEqual(v.empfangen[1], ['size', '1280', '720', '96']);
  const required = anweisung('required', 'username', 'password', 'domain');
  v.socket.write(required);
  await bis(() => c.nachrichten.includes(required));
  const secret = Buffer.from('Testpasswort mit Ü').toString('base64');
  c.ws.send(anweisung('argv', 0, 'text/plain', 'password') + anweisung('blob', 0, secret) + anweisung('end', 0));
  await bis(() => v.empfangen.some((x) => x[0] === 'end'));
  assert.deepEqual(v.empfangen.slice(-3), [['argv', '0', 'text/plain', 'password'], ['blob', '0', secret], ['end', '0']]);
  assert.ok(!fs.readFileSync(path.join(u.ordner, 'verlauf.json'), 'utf8').includes(secret));
  c.ws.close(); await c.zu;
});

test('RDP: fehlerhafte Kontrollframes, Fragmentierung, UTF-8 und Größen werden abgewiesen', { timeout: 10000 }, async (t) => {
  const u = await umgebung(t);
  const varianten = [
    [clientFrame('x', 0), 1002], // Fortsetzung ohne Anfang
    [clientFrame('x', 9, false), 1002], // fragmentierter Ping
    [clientFrame('x'.repeat(126), 9), 1002],
    [clientFrame(Buffer.from([0xff])), 1007],
    [clientFrame(Buffer.from([3])), 1002], // ungültiges Guacamole-Protokoll
    [clientFrame(Buffer.from([3]), 8), 1002], // Close mit nur einem Byte
    [Buffer.from([0x81, 0xff, 0, 0, 0, 0, 0, 0x20, 0, 0]), 1009],
  ];
  for (const [daten, code] of varianten) {
    const { socket, head } = await upgrade(u.port);
    let antwort = head;
    socket.on('data', (c) => { antwort = Buffer.concat([antwort, c]); });
    await bis(() => antwort.includes(Buffer.from('Testdesktop')));
    const zu = once(socket, 'close'); socket.write(daten); await zu;
    assert.ok(antwort.includes(Buffer.from('Ungültige Tunnel-Nachricht')));
    assert.equal(antwort.readUInt16BE(antwort.length - 2), code);
  }
});

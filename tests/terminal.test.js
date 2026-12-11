// Server-Terminal: Zugriffsschutz (nur Browser-Sitzung + Entsperren mit Passwort und 2FA), WebSocket, Befehlsliste, PTY-Helfer.
// Der Server läuft echt, nur die Shell wird durch tests/fixtures/terminal-attrappe.js ersetzt (KZ_TERMINAL_BEFEHL).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { base32, totp, passwortHash } from '../server/login.js';
import { eingabeFrame, groessenFrame } from '../server/terminal.js';
import { TERMINAL_BEFEHLE } from '../server/terminal-befehle.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const ATTRAPPE = JSON.stringify([process.execPath, path.join(ROOT, 'tests', 'fixtures', 'terminal-attrappe.js')]);
const GEHEIMNIS = base32(Buffer.from('terminal-test-geheim'));
const schlaf = (ms) => new Promise((r) => setTimeout(r, ms));
async function bis(fn, ms = 5000) {
  for (const ende = Date.now() + ms; Date.now() < ende; await schlaf(10)) { const v = await fn(); if (v) return v; }
  throw new Error('Zeitüberschreitung');
}
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const schritt = () => Math.floor(Date.now() / 30000);

async function umgebung(t, env = {}) {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-terminal-'));
  const jetzt = new Date().toISOString();
  fs.writeFileSync(path.join(ordner, 'zugang.json'), JSON.stringify({ version: 1, passwort: passwortHash('richtig-richtig'), totp: { geheimnis: GEHEIMNIS, letzterSchritt: -1 }, sitzungen: [
    { id: 's-b1', art: 'browser', hash: sha('browser-1'), zuletzt: jetzt, ablauf: null, name: 'Test-Browser' },
    { id: 's-b2', art: 'browser', hash: sha('browser-2'), zuletzt: jetzt, ablauf: null },
    { id: 's-k', art: 'schluessel', hash: sha('schluessel'), zuletzt: jetzt, ablauf: null },
  ] }));
  const server = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, KZ_DATA: ordner, KZ_CACHE: path.join(ordner, 'tokens.json'), KZ_PORT: '0', KZ_HOST: 'kz.test', KZ_KEIN_SCAN: '1',
      KZ_TERMINAL_BEFEHL: ATTRAPPE, KZ_SCHLUESSEL: 'darf-nicht-ins-terminal', TEST_GEHEIMNIS: 'darf-nicht-ins-terminal', ...env },
  });
  let ausgabe = '';
  server.stdout.on('data', (c) => { ausgabe += c; });
  server.stderr.on('data', (c) => { ausgabe += c; });
  const offene = new Set();
  t.after(async () => {
    for (const s of offene) s.destroy();
    if (server.exitCode === null) { const zu = once(server, 'exit'); server.kill(); await zu; }
    fs.rmSync(ordner, { recursive: true, force: true });
  });
  let port;
  try { port = Number(await bis(() => /läuft auf http:\/\/localhost:(\d+)/.exec(ausgabe)?.[1])); } catch { throw new Error(`Server startet nicht: ${ausgabe}`); }

  const kopf = (cookie, extra = {}) => ({ host: `127.0.0.1:${port}`, ...(cookie ? { cookie: `kz=${cookie}` } : {}), ...extra });
  const anfrage = (pfad, { methode = 'GET', body, cookie, bearer, ip } = {}) => new Promise((ok, nein) => {
    const daten = body === undefined ? null : JSON.stringify(body);
    const headers = { ...kopf(cookie), ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...(ip ? { 'x-forwarded-for': ip } : {}), ...(daten ? { 'content-type': 'application/json' } : {}) };
    const r = http.request({ host: '127.0.0.1', port, path: pfad, method: methode, headers }, (res) => {
      let text = ''; res.on('data', (c) => (text += c));
      res.on('end', () => { let json = null; try { json = JSON.parse(text); } catch {} ok({ status: res.statusCode, json, text }); });
    });
    r.on('error', nein); r.end(daten);
  });
  // WebSocket von Hand: gleiche Prüfungen wie im Browser (Host, Origin, Cookie)
  const verbinden = (cookie, { pfad = '/api/terminal/ws?c=100&z=30', bearer, origin = `http://127.0.0.1:${port}` } = {}) => new Promise((ok, nein) => {
    const headers = { ...kopf(cookie), connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-key': crypto.randomBytes(16).toString('base64'), 'sec-websocket-version': '13', ...(origin ? { origin } : {}), ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) };
    const req = http.request({ host: '127.0.0.1', port, path: pfad, headers });
    req.on('response', (res) => { res.resume(); ok({ status: res.statusCode }); });
    req.on('upgrade', (res, socket, head) => {
      offene.add(socket); socket.on('error', () => {});
      const ws = { status: res.statusCode, socket, nachrichten: [], zu: false, puffer: Buffer.alloc(0) };
      socket.on('close', () => { ws.zu = true; });
      const lesen = (d) => {
        ws.puffer = Buffer.concat([ws.puffer, d]);
        while (ws.puffer.length >= 2) {
          let n = ws.puffer[1] & 127, o = 2;
          if (n === 126) { if (ws.puffer.length < 4) return; n = ws.puffer.readUInt16BE(2); o = 4; }
          if (ws.puffer.length < o + n) return;
          ws.nachrichten.push({ op: ws.puffer[0] & 15, text: ws.puffer.subarray(o, o + n).toString() });
          ws.puffer = ws.puffer.subarray(o + n);
        }
      };
      socket.on('data', lesen); if (head.length) lesen(head);
      ws.senden = (obj) => socket.write(clientFrame(typeof obj === 'string' ? obj : JSON.stringify(obj)));
      ws.alles = () => ws.nachrichten.filter((m) => m.op === 2).map((m) => m.text).join('');
      ws.ende = () => ws.nachrichten.find((m) => m.op === 1 && /"t":"ende"/.test(m.text));
      ok(ws);
    });
    req.on('error', nein); req.end();
  });
  const entsperren = (cookie, code = totp(GEHEIMNIS, schritt()), passwort = 'richtig-richtig', ip) => anfrage('/api/entsperren', { methode: 'POST', cookie, body: { passwort, code }, ip });
  return { ordner, port, anfrage, verbinden, entsperren, offene, lies: (n) => { try { return fs.readFileSync(path.join(ordner, n), 'utf8'); } catch { return ''; } } };
}

function clientFrame(text, op = 1) {
  const inhalt = Buffer.from(text), kopf = Buffer.alloc(inhalt.length < 126 ? 6 : 8);
  kopf[0] = 128 | op;
  if (kopf.length === 6) kopf[1] = 128 | inhalt.length; else { kopf[1] = 254; kopf.writeUInt16BE(inhalt.length, 2); }
  const maske = crypto.randomBytes(4); maske.copy(kopf, kopf.length - 4);
  for (let i = 0; i < inhalt.length; i++) inhalt[i] ^= maske[i % 4];
  return Buffer.concat([kopf, inhalt]);
}

test('Frames zum PTY-Helfer: Eingabe mit Länge in Bytes, Größe als zwei Zahlen', () => {
  assert.deepEqual([...eingabeFrame('hi')], [0, 0, 2, 104, 105]);
  assert.deepEqual([...eingabeFrame('ä€')], [0, 0, 5, 0xc3, 0xa4, 0xe2, 0x82, 0xac]);
  assert.deepEqual([...groessenFrame(300, 40)], [1, 0, 4, 1, 44, 0, 40]);
});

test('Fertige Befehle: eine Zeile ohne Steuerzeichen, eindeutige Titel, Veränderndes ist markiert, nichts Zerstörerisches', () => {
  const alle = TERMINAL_BEFEHLE.flatMap((g) => g.befehle.map((b) => ({ gruppe: g.gruppe, titel: b[0], befehl: b[1], notiz: b[2], achtung: b[3] })));
  assert.ok(alle.length > 30);
  assert.equal(new Set(TERMINAL_BEFEHLE.map((g) => g.gruppe)).size, TERMINAL_BEFEHLE.length);
  for (const b of alle) {
    assert.ok(b.titel && b.befehl, `${b.gruppe}: Titel und Befehl nötig`);
    assert.ok(!/[\u0000-\u001f\u007f]/.test(b.befehl + b.titel + (b.notiz || '')), `${b.titel}: Steuerzeichen`);
    assert.ok(b.befehl.length <= 1000 && b.titel.length <= 80, b.titel);
    assert.ok(b.achtung === undefined || b.achtung === true, `${b.titel}: achtung nur true oder weglassen`);
  }
  assert.equal(new Set(alle.map((b) => `${b.gruppe}/${b.titel}`)).size, alle.length, 'Titel doppelt');
  // alles, was Dienste stoppt, startet, neu startet, sperrt oder neu bootet, muss „Ändert etwas“ zeigen
  const veraendernd = /\b(systemctl( --user)? (stop|start|restart|reload|disable|enable)|sudo reboot|set sshd unbanip|docker (stop|start|restart|update|rm))\b/;
  for (const b of alle) assert.equal(veraendernd.test(b.befehl), b.achtung === true, `${b.titel}: Markierung „Ändert etwas“ passt nicht`);
  // nichts, was Daten löscht oder den Server ausschaltet
  for (const b of alle) assert.ok(!/\brm\b|rmdir|mkfs|shutdown|poweroff|halt\b|dd if=|:\(\)\{|> \/dev\/sd|chmod -R|chown -R|ufw (disable|reset|delete)|iptables -F/.test(b.befehl), `${b.titel}: zu gefährlich für die Standardliste`);
  assert.ok(!/minecraft|coolify/i.test(JSON.stringify(TERMINAL_BEFEHLE)), 'Eigenes gehört in config.json, nicht in die Standardliste');
});

test('Zugriff: ohne Anmeldung 401, API-Schlüssel 403, gesperrt = nichts außer Status und Entsperren', { timeout: 20000 }, async (t) => {
  const u = await umgebung(t);
  for (const [pfad, methode] of [['/api/terminal/status', 'GET'], ['/api/entsperren', 'POST'], ['/api/terminal/befehle', 'GET']]) {
    assert.equal((await u.anfrage(pfad, { methode })).status, 401, pfad);
    assert.equal((await u.anfrage(pfad, { methode, bearer: 'schluessel', body: methode === 'POST' ? {} : undefined })).status, 403, `${pfad} mit API-Schlüssel`);
  }
  assert.equal((await u.verbinden(undefined)).status, 401);
  assert.equal((await u.verbinden(undefined, { bearer: 'schluessel' })).status, 403);

  const status = await u.anfrage('/api/terminal/status', { cookie: 'browser-1' });
  const sperre = await u.anfrage('/api/entsperren/status', { cookie: 'browser-1' });
  assert.deepEqual([status.json.verfuegbar, sperre.json.entsperrt], [true, false]);
  assert.equal((await u.anfrage('/api/entsperren/status', { bearer: 'schluessel' })).status, 403);
  // gesperrt: weder Befehle noch Shell
  const b = await u.anfrage('/api/terminal/befehle', { cookie: 'browser-1' });
  assert.equal(b.status, 403);
  assert.equal(b.json.gesperrt, true);
  assert.equal((await u.anfrage('/api/terminal/befehle/speichern', { methode: 'POST', cookie: 'browser-1', body: { titel: 'x', befehl: 'ls' } })).status, 403);
  assert.equal((await u.verbinden('browser-1')).status, 403);
  // nie in den allgemeinen Daten-Routen und nicht als öffentliche Datei (web/ ist ohne Login abrufbar, die Liste verrät den Server)
  assert.equal((await u.anfrage('/api/daten/terminalbefehle', { cookie: 'browser-1' })).status, 404);
  for (const datei of ['/terminal-befehle.js', '/server/terminal-befehle.js', '/seiten/terminal-befehle.js']) {
    const r = await u.anfrage(datei);
    assert.ok(!/minecraft|systemctl|coolify/i.test(r.text), `${datei} darf keine Serverdetails ausliefern`);
  }
  assert.ok(!('terminalbefehle' in (await u.anfrage('/api/alles', { cookie: 'browser-1' })).json));
});

test('Entsperren: Passwort und 2FA nötig, jeder Code nur einmal, pro Sitzung, Sperre nach Fehlversuchen', { timeout: 20000 }, async (t) => {
  const u = await umgebung(t);
  const s = schritt();
  const ip = '10.0.0.1';
  assert.equal((await u.entsperren('browser-1', totp(GEHEIMNIS, s), 'falsch', ip)).status, 403);
  assert.equal((await u.entsperren('browser-1', '000000', 'richtig-richtig', ip)).status, 403);
  assert.equal((await u.entsperren('browser-1', 'abc', 'richtig-richtig', ip)).status, 403);
  assert.equal((await u.anfrage('/api/entsperren/status', { cookie: 'browser-1' })).json.entsperrt, false);
  const ok = await u.entsperren('browser-1', totp(GEHEIMNIS, s), 'richtig-richtig', ip);
  assert.equal(ok.status, 200);
  assert.equal((await u.anfrage('/api/entsperren/status', { cookie: 'browser-1' })).json.entsperrt, true);
  // zweite Sitzung bleibt gesperrt; derselbe und ein älterer Code gelten nicht noch einmal
  assert.equal((await u.anfrage('/api/entsperren/status', { cookie: 'browser-2' })).json.entsperrt, false);
  const ip2 = '10.0.0.2'; // eigene IP, damit die Fehlversuche oben die Sperre nicht auslösen
  assert.equal((await u.entsperren('browser-2', totp(GEHEIMNIS, s), 'richtig-richtig', ip2)).status, 403);
  assert.equal((await u.entsperren('browser-2', totp(GEHEIMNIS, s - 1), 'richtig-richtig', ip2)).status, 403);
  assert.equal((await u.entsperren('browser-2', totp(GEHEIMNIS, s + 1), 'richtig-richtig', ip2)).status, 200);
  // Sperren
  assert.equal((await u.anfrage('/api/sperren', { methode: 'POST', cookie: 'browser-1' })).status, 200);
  assert.equal((await u.anfrage('/api/entsperren/status', { cookie: 'browser-1' })).json.entsperrt, false);
  assert.equal((await u.anfrage('/api/entsperren/status', { cookie: 'browser-2' })).json.entsperrt, true);
  // Fehlversuche zählen pro IP: nach 5 gesperrt, andere IP nicht betroffen
  const boese = '10.9.9.9';
  for (let i = 0; i < 5; i++) assert.equal((await u.entsperren('browser-1', '000000', 'falsch', boese)).status, 403);
  assert.equal((await u.entsperren('browser-1', totp(GEHEIMNIS, s + 1), 'richtig-richtig', boese)).status, 429);
  const verlauf = u.lies('verlauf.json');
  assert.match(verlauf, /Entsperrt \(/);
  assert.match(verlauf, /Entsperren fehlgeschlagen/);
  assert.ok(!verlauf.includes('richtig-richtig'));
});

test('Befehlsliste: anlegen, ändern, löschen; nur eine Zeile ohne Steuerzeichen; Verlauf nennt nur den Titel', { timeout: 20000 }, async (t) => {
  const u = await umgebung(t);
  await u.entsperren('browser-1');
  const post = (pfad, body) => u.anfrage(`/api/terminal/befehle/${pfad}`, { methode: 'POST', cookie: 'browser-1', body });
  const start = (await u.anfrage('/api/terminal/befehle', { cookie: 'browser-1' })).json;
  assert.deepEqual(start.eintraege, []);
  assert.deepEqual(start.standard, JSON.parse(JSON.stringify(TERMINAL_BEFEHLE))); // fertige Liste kommt vom Server, nicht aus einer öffentlichen Datei
  const neu = await post('speichern', { titel: ' Caddy-Log ', befehl: ' sudo journalctl -u caddy -n 50 --no-pager ', gruppe: 'Web', notiz: 'letzte 50 Zeilen' });
  assert.equal(neu.status, 200);
  assert.equal(neu.json.titel, 'Caddy-Log');
  assert.equal(neu.json.befehl, 'sudo journalctl -u caddy -n 50 --no-pager');
  assert.equal(neu.json.gruppe, 'Web');
  assert.equal((await post('speichern', { titel: 'Ohne Gruppe', befehl: 'uptime' })).json.gruppe, 'Eigene');
  const upd = await post('speichern', { id: neu.json.id, befehl: 'journalctl --user -u kommandozentrale' });
  assert.equal(upd.json.befehl, 'journalctl --user -u kommandozentrale');
  assert.equal(upd.json.titel, 'Caddy-Log');
  // ungültig: ändert nichts
  const vorher = u.lies('terminalbefehle.json');
  for (const body of [{ titel: 'x', befehl: 'ls\nrm -rf ~' }, { titel: 'x', befehl: 'ls\r' }, { titel: 'x', befehl: 'ls\u001b[2J' }, { titel: 'x', befehl: '' }, { titel: '', befehl: 'ls' }, { befehl: 'ls' },
    { titel: 'x', befehl: 'a'.repeat(1001) }, { titel: 'x'.repeat(81), befehl: 'ls' }, { id: neu.json.id, befehl: '' }, { id: neu.json.id, titel: 'a\nb' }]) {
    assert.equal((await post('speichern', body)).status, 400, JSON.stringify(body).slice(0, 60));
  }
  assert.equal((await post('speichern', { id: 'c-gibtsnicht', titel: 'x' })).status, 404);
  assert.equal(u.lies('terminalbefehle.json'), vorher);
  assert.equal((await post('loeschen', { id: neu.json.id })).status, 200);
  assert.equal((await post('loeschen', { id: neu.json.id })).status, 404);
  assert.equal((await u.anfrage('/api/terminal/befehle', { cookie: 'browser-1' })).json.eintraege.length, 1);
  const verlauf = u.lies('verlauf.json');
  assert.match(verlauf, /Terminal-Befehl „Caddy-Log“ angelegt/);
  assert.ok(!verlauf.includes('journalctl'));
});

test('WebSocket: Prüfungen, Ein-/Ausgabe, Größe, saubere Umgebung, höchstens 2, Sperren schließt, nichts wird gespeichert', { timeout: 20000 }, async (t) => {
  const u = await umgebung(t);
  await u.entsperren('browser-1');
  assert.equal((await u.verbinden('browser-1', { origin: 'https://fremd.example' })).status, 403);
  assert.equal((await u.verbinden('browser-1', { origin: '' })).status, 403);
  assert.equal((await u.verbinden('browser-2')).status, 403); // andere Sitzung, nicht entsperrt

  const a = await u.verbinden('browser-1');
  assert.equal(a.status, 101);
  await bis(() => a.alles().startsWith('BEREIT:'));
  assert.equal(a.alles(), 'BEREIT:ohne sauber', 'Geheimnisse aus der Server-Umgebung dürfen nicht ins Terminal');
  a.senden({ t: 'e', d: 'GEHEIMER-BEFEHL-4711\r' });
  await bis(() => a.alles().includes('ECHO:GEHEIMER-BEFEHL-4711\r'));
  a.senden({ t: 'g', c: 132, z: 43 });
  await bis(() => a.alles().includes('SIZE:132x43'));
  a.senden({ t: 'g', c: 99999, z: 1 });
  await bis(() => a.alles().includes('SIZE:500x5'));
  a.senden({ t: 'p' }); // Lebenszeichen ist erlaubt

  const b = await u.verbinden('browser-1');
  assert.equal(b.status, 101);
  assert.equal((await u.verbinden('browser-1')).status, 503); // dritte Verbindung
  // Verlauf und Handy-Meldung ohne Inhalt
  await bis(() => /Terminal geöffnet/.test(u.lies('verlauf.json')));
  await bis(() => /Terminal auf dem Server geöffnet/.test(u.lies('meldungen.json')));
  const gespeichert = ['verlauf.json', 'meldungen.json', 'zwischenablage.json'].map((n) => u.lies(n)).join('');
  assert.ok(!gespeichert.includes('GEHEIMER-BEFEHL') && !gespeichert.includes('ECHO:'));

  // ungültige Nachricht beendet nur diese Verbindung
  b.senden('kein json');
  await bis(() => b.zu);
  assert.ok(!a.zu);
  // Shell endet → Verbindung endet mit Grund
  a.senden({ t: 'e', d: 'exit' });
  await bis(() => a.zu);
  assert.match(a.ende().text, /Shell beendet/);

  // Sperren schließt offene Terminals und verhindert neue
  const c = await u.verbinden('browser-1');
  assert.equal(c.status, 101);
  await u.anfrage('/api/sperren', { methode: 'POST', cookie: 'browser-1' });
  await bis(() => c.zu);
  assert.match(c.ende().text, /gesperrt/);
  assert.equal((await u.verbinden('browser-1')).status, 403);
  const verlauf = u.lies('verlauf.json');
  assert.match(verlauf, /Terminal geschlossen/);
});

test('Inaktivität und Abmeldung schließen das Terminal; nur Eingaben halten es wach', { timeout: 30000 }, async (t) => {
  const u = await umgebung(t, { KZ_TERMINAL_IDLE_MS: '1500' });
  await u.entsperren('browser-1');
  const a = await u.verbinden('browser-1');
  await bis(() => a.alles().startsWith('BEREIT:'));
  for (let i = 0; i < 4; i++) { await schlaf(500); a.senden({ t: 'e', d: 'x' }); }
  assert.ok(!a.zu, 'Eingaben halten das Terminal wach');
  await bis(() => a.zu, 6000);
  assert.match(a.ende().text, /Inaktivität/);
  assert.equal((await u.anfrage('/api/entsperren/status', { cookie: 'browser-1' })).json.entsperrt, false);

  // Abmeldung (Sitzung verschwindet aus zugang.json) → offenes Terminal geht zu
  await u.entsperren('browser-2', totp(GEHEIMNIS, schritt() + 1));
  const b = await u.verbinden('browser-2');
  assert.equal(b.status, 101);
  const z = JSON.parse(u.lies('zugang.json'));
  z.sitzungen = z.sitzungen.filter((s) => s.id !== 's-b2');
  fs.writeFileSync(path.join(u.ordner, 'zugang.json'), JSON.stringify(z));
  await bis(() => b.zu, 5000);
  assert.match(b.ende().text, /Abgemeldet|Inaktivität/);
});

test('Ausgeschaltet oder lokal: nicht verfügbar, keine Shell', { timeout: 20000 }, async (t) => {
  const aus = await umgebung(t, { KZ_TERMINAL: 'aus' });
  const s = await aus.anfrage('/api/terminal/status', { cookie: 'browser-1' });
  assert.equal(s.json.verfuegbar, false);
  assert.match(s.json.grund, /ausgeschaltet/);
  assert.equal((await aus.verbinden('browser-1')).status, 404);
  // ohne KZ_HOST (lokal am PC) gibt es kein Terminal
  const lokal = await umgebung(t, { KZ_HOST: '' });
  const l = await lokal.anfrage('/api/terminal/status');
  assert.equal(l.json.verfuegbar, false);
  assert.match(l.json.grund, /nur auf dem Server/);
  assert.equal((await lokal.verbinden(undefined)).status, 404);
});

const PYTHON = process.platform === 'linux' && !spawnSync('python3', ['--version'], { stdio: 'ignore' }).error;
test('PTY-Helfer (echte Shell): Eingabe, Größe, Strg+C, Ende bei geschlossener Verbindung', { skip: !PYTHON && 'nur mit Linux und python3', timeout: 30000 }, async () => {
  const p = spawn('python3', [path.join(ROOT, 'scripts', 'terminal-pty.py'), '/bin/sh', '100', '30'], { env: { PATH: process.env.PATH, TERM: 'xterm', HOME: os.tmpdir() }, stdio: ['pipe', 'pipe', 'inherit'] });
  let aus = '';
  p.stdout.on('data', (d) => { aus += d; });
  p.stdin.write(eingabeFrame('echo hallo-$((6*7)); stty size\r'));
  await bis(() => aus.includes('hallo-42') && aus.includes('30 100'));
  p.stdin.write(groessenFrame(120, 40));
  await schlaf(200);
  p.stdin.write(eingabeFrame('stty size\r'));
  await bis(() => aus.includes('40 120'));
  p.stdin.write(eingabeFrame('sleep 100\r'));
  await schlaf(300);
  p.stdin.write(eingabeFrame('\x03'));
  p.stdin.write(eingabeFrame('echo nach-strg-c\r'));
  await bis(() => aus.includes('nach-strg-c'));
  const zu = once(p, 'exit');
  p.stdin.end();
  await Promise.race([zu, schlaf(5000).then(() => { p.kill('SIGKILL'); throw new Error('Helfer endet nicht'); })]);
});

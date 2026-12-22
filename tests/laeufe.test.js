import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { schwaerzen, fehlerErkennen, prozessKi, prozessZeilen, sammeln, logLesen, MUSTER } from '../server/laeufe-scan.js';
import { passwortHash, sitzungAnlegen } from '../server/login.js';

test('Läufe: Standardmuster und ungültige Muster', () => {
  for (const text of ['permission denied', 'EACCES', 'not permitted', 'HTTP 403', 'unauthorized']) assert.equal(fehlerErkennen(text).kategorie, 'Berechtigung');
  for (const text of ['not authenticated', 'error getting token source']) assert.equal(fehlerErkennen(text).kategorie, 'Anmeldung');
  assert.equal(fehlerErkennen('14030'), null);
  assert.equal(fehlerErkennen('alles gut'), null);
  assert.equal(fehlerErkennen('abc', [{ regex: '(' }, { regex: '(a+)+$' }]), null);
  assert.equal(fehlerErkennen('eigener Fehler', [{ regex: 'eigener Fehler', kategorie: 'Test' }]).kategorie, 'Test');
  assert.equal(MUSTER.length, 7);
});

test('Läufe: Geheimnisse werden vor jeder Kürzung geschwärzt', () => {
  for (const geheim of ['sk-exampleABC123456789', 'ghp_abcdefgh123456789', 'eyJabc.abcdef.abcdef', 'abcABC12345678901234567890123456789']) assert.ok(!schwaerzen(`EACCES ${geheim}`).includes(geheim));
  for (const zeile of ['--api-key=supergeheim', '--password "sehr geheim"', '{"access_token":"supergeheim"}', 'Authorization: Bearer supergeheim', 'KZ_SCHLUESSEL=supergeheim', 'https://user:supergeheim@host/?token=supergeheim', 'apple@example.com', '-----BEGIN OPENSSH PRIVATE KEY-----\ngeheim\n-----END OPENSSH PRIVATE KEY-----']) {
    const aus = schwaerzen(zeile);
    assert.ok(!/supergeheim|sehr geheim|apple@example|\ngeheim\n/.test(aus), aus);
  }
});

test('Läufe: Prozesse erkennen, Prompt und freie Argumente bleiben lokal', () => {
  assert.equal(prozessKi('powershell.exe', 'codex EACCES'), null);
  assert.equal(prozessKi('node.exe', null), null);
  assert.equal(prozessKi('claude.exe', 'Claude.exe --type=renderer'), null);
  assert.equal(prozessKi('codex.exe', 'codex --experimental-vm-modules --eval code'), null);
  assert.equal(prozessKi('node.exe', 'node C:\\tools\\codex.js --model x'), 'codex');
  const r = prozessZeilen([{ Name: 'codex.exe', ProcessId: 12, Start: '2026-10-26T10:00:00Z', CommandLine: 'codex -p "apple@example.com password geheim" --api-key geheim --model x' }]);
  assert.equal(r[0].status, 'läuft');
  assert.equal(r[0].kommando, 'codex --model');
  assert.ok(!JSON.stringify(r).includes('geheim'));
});

test('Läufe: begrenzte Logs, keine Prompt-Fehlalarme und Prozessende', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-laeufe-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const datei = path.join(tmp, 'lauf.jsonl');
  fs.writeFileSync(datei, [
    { type: 'user', message: { content: 'Erkenne permission denied' } },
    { type: 'assistant', message: { content: 'unauthorized als Beispiel' } },
  ].map(x => JSON.stringify(x)).join('\n'));
  assert.equal((await logLesen(datei)).fehler, null);
  fs.appendFileSync(datei, '\n' + JSON.stringify({ type: 'error', message: 'not authenticated --token supergeheim' }));
  const log = await logLesen(datei);
  assert.equal(log.fehler.kategorie, 'Anmeldung');
  assert.ok(!JSON.stringify(log).includes('supergeheim'));
  // Ein späteres allgemeines „error“ darf den Anmeldefehler nicht verdecken (sonst ginge keine Meldung raus).
  fs.appendFileSync(datei, '\n' + JSON.stringify({ type: 'error', message: 'request failed' }));
  assert.equal((await logLesen(datei)).fehler.kategorie, 'Anmeldung');
  const p = { Name: 'agy.exe', ProcessId: 7, Start: '2026-10-26T10:00:00Z', CommandLine: 'agy' };
  const r = await sammeln({ ordner: [tmp] }, [], async () => [p]);
  assert.equal(r.laeufe.find(x => x.art === 'log').status, 'fehlgeschlagen');
  const beendet = await sammeln({ ordner: [] }, r.laeufe, async () => []);
  assert.equal(beendet.laeufe[0].status, 'fertig');
  const unbekannt = await sammeln({ ordner: [] }, r.laeufe, async () => { throw new Error('kein Zugriff'); });
  assert.equal(unbekannt.laeufe[0].status, 'unbekannt');
  assert.ok(unbekannt.hinweise.length);
});

test('Läufe: echte Route mit Login, API-Schlüssel, Validierung, Dedup und CLI', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-laeufe-api-'));
  const port = 15000 + Math.floor(Math.random() * 10000), url = `http://127.0.0.1:${port}`;
  const zugang = { version: 1, passwort: passwortHash('test-test-test'), sitzungen: [] };
  const schluessel = sitzungAnlegen(zugang, { name: 'Brücke', art: 'schluessel' });
  const browser = sitzungAnlegen(zugang, { name: 'Browser', art: 'browser' });
  fs.writeFileSync(path.join(tmp, 'zugang.json'), JSON.stringify(zugang));
  fs.writeFileSync(path.join(tmp, 'einstellungen.json'), JSON.stringify({ version: 1, laeufe: { ordner: [] } }));
  const server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, KZ_HOST: 'kz.test', KZ_PORT: String(port), KZ_DATA: tmp,
    KZ_KEIN_SCAN: '1', KZ_NTFY: '', KZ_LAEUFE_CACHE: path.join(tmp, 'laeufe.json'),
    HOME: tmp, USERPROFILE: tmp }, stdio: ['ignore', 'pipe', 'pipe'] }); // eigener Benutzerordner: sonst liest der Server die echten Claude-Protokolle mit
  let aus = '';
  server.stderr.on('data', c => { aus += c; });
  t.after(async () => { const ende = once(server, 'exit'); server.kill(); await ende; fs.rmSync(tmp, { recursive: true, force: true }); });
  let bereit = false;
  for (let i = 0; i < 100; i++) {
    try { await fetch(url + '/api/laeufe'); bereit = true; break; } catch {}
    if (server.exitCode !== null) throw new Error(aus);
    await new Promise(r => setTimeout(r, 50));
  }
  assert.ok(bereit, aus);
  const request = (pfad, body, key = schluessel) => fetch(url + pfad, { method: body === undefined ? 'GET' : 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  assert.equal((await fetch(url + '/api/laeufe')).status, 401);
  assert.equal((await request('/api/bruecke/laeufe', {}, browser)).status, 403);
  assert.equal((await request('/api/bruecke/laeufe', { laeufe: [{}] })).status, 400);
  const paket = { stand: new Date().toISOString(), laeufe: [{ id: 'test-1', name: 'Codex', art: 'log', start: '2026-10-26T10:00:00Z', status: 'fehlgeschlagen',
    zeilen: ['EACCES token=supergeheim'], fehler: { kategorie: 'Berechtigung', zeile: 'EACCES token=supergeheim' } }] };
  for (let i = 0; i < 2; i++) assert.equal((await request('/api/bruecke/laeufe', paket)).status, 200);
  const daten = await (await request('/api/laeufe')).json();
  assert.equal(daten.quellen[0].veraltet, false);
  assert.equal(daten.laeufe[0].quelle, 'PC');
  assert.ok(!JSON.stringify(daten).includes('supergeheim'));
  const meldungen = JSON.parse(fs.readFileSync(path.join(tmp, 'meldungen.json')));
  assert.equal(meldungen.eintraege.length, 1);
  assert.ok(!JSON.stringify(meldungen).includes('EACCES'));
  // Allgemeine „Fehler“ stehen nur unter Läufe, sie gehen nicht aufs Handy.
  const allgemein = { ...paket, laeufe: [{ ...paket.laeufe[0], id: 'test-2', fehler: { kategorie: 'Fehler', zeile: 'Fehlermeldung im Log' } }] };
  assert.equal((await request('/api/bruecke/laeufe', allgemein)).status, 200);
  assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'meldungen.json'))).eintraege.length, 1);
  assert.equal((await (await request('/api/laeufe')).json()).laeufe[0].status, 'fehlgeschlagen');
  assert.equal((await request('/api/bruecke/laeufe', paket)).status, 200);
  const cli = await (await request('/api/kz', { argv: ['monitor', 'status'] })).json();
  assert.match(cli.ausgabe, /Codex.*fehlgeschlagen/);
  assert.match(cli.ausgabe, /Berechtigung/);
  paket.stand = '2020-01-01T00:00:00Z';
  assert.equal((await request('/api/bruecke/laeufe', paket)).status, 200);
  assert.equal((await (await request('/api/laeufe')).json()).quellen[0].veraltet, true);
});

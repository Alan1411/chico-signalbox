// Herzschlag der PC-Brücke: Wird der PC ausgeschaltet, bleibt die Verbindung oft stumm offen.
// Der Server soll die Brücke nach 15 s ohne Herzschlag trotzdem als weg melden.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { passwortHash, base32, sitzungAnlegen } from '../server/login.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const schlaf = (ms) => new Promise((r) => setTimeout(r, ms));

test('Brücke ohne Herzschlag gilt nach 15 s als weg', { timeout: 40000 }, async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-herz-'));
  const port = 6100 + Math.floor(Math.random() * 300);
  const z = { version: 1, passwort: passwortHash('egal-egal-egal'), totp: { geheimnis: base32(crypto.randomBytes(20)), letzterSchritt: -1 }, sitzungen: [] };
  const schluessel = sitzungAnlegen(z, { name: 'Test-PC', art: 'schluessel' });
  fs.writeFileSync(path.join(data, 'zugang.json'), JSON.stringify(z));
  const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, KZ_DATA: data, KZ_PORT: String(port), KZ_HOST: 'kz.test', KZ_KEIN_SCAN: '1' }, stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}`;
  const auth = { authorization: `Bearer ${schluessel}` };
  const verbunden = async () => (await (await fetch(url + '/api/bruecke', { headers: auth })).json()).verbunden;
  const ab = new AbortController();
  try {
    for (let i = 0; i < 100; i++) { try { await verbunden(); break; } catch { await schlaf(100); } }
    // Falsche Brücke: verbindet sich, schlägt einmal, dann Stille (Verbindung bleibt offen)
    const r = await fetch(url + '/api/bruecke/verbinden', { headers: auth, signal: ab.signal });
    assert.equal(r.status, 200);
    const lebt = await fetch(url + '/api/bruecke/lebt', { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: '{}' });
    assert.equal(lebt.status, 200);
    assert.equal(await verbunden(), true);
    await schlaf(10000);
    assert.equal(await verbunden(), true, 'nach 10 s noch da');
    await schlaf(9000);
    assert.equal(await verbunden(), false, 'nach 19 s ohne Herzschlag weg');
    // Ohne Anmeldung als Schlüssel gibt es keinen Herzschlag
    assert.equal((await fetch(url + '/api/bruecke/lebt', { method: 'POST' })).status, 401);
  } finally {
    ab.abort();
    server.kill();
    fs.rmSync(data, { recursive: true, force: true });
  }
});

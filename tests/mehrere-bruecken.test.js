// Zwei Rechner gleichzeitig: keiner verdrängt den anderen, die Token-Zahlen werden zusammengezählt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { passwortHash, base32, sitzungAnlegen } from '../server/login.js';
import { freiePorts } from './fixtures/port.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const schlaf = (ms) => new Promise((r) => setTimeout(r, ms));

test('zwei Brücken: beide verbunden, Tokens summiert, alte Brücke zählt nicht doppelt', { timeout: 30000 }, async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-multi-'));
  const [port] = await freiePorts();
  const z = { version: 1, passwort: passwortHash('egal-egal-egal'), totp: { geheimnis: base32(crypto.randomBytes(20)), letzterSchritt: -1 }, sitzungen: [] };
  const keys = [sitzungAnlegen(z, { name: 'PC', art: 'schluessel' }), sitzungAnlegen(z, { name: 'Laptop', art: 'schluessel' })];
  fs.writeFileSync(path.join(data, 'zugang.json'), JSON.stringify(z));
  const env = { ...process.env, KZ_DATA: data, KZ_PORT: String(port), KZ_HOST: 'kz.test', KZ_KEIN_SCAN: '1', KZ_CACHE: path.join(data, 'cache', 'tokens.json'), KZ_LAEUFE_CACHE: path.join(data, 'cache', 'laeufe.json'), HOME: data, USERPROFILE: data };
  const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env, stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}`;
  const ab = new AbortController();
  const ruf = async (k, pfad, body) => (await fetch(url + pfad, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${keys[k]}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })).json();
  const paket = (tag, tokens) => ({ stand: new Date().toISOString(), quellen: { claude: { ok: true } }, zeilen: [[tag, 1, 'claude', 'm', 'p', 1, tokens, 0, 0, 0]], sitzungen: { [tag]: 1 }, rtk: [{ tag, gespart: tokens, befehle: 1 }] });
  const summe = async () => { const d = await ruf(0, '/api/tokens'); return { n: d.zeilen.reduce((s, r) => s + r[6], 0), rtk: d.rtk.reduce((s, r) => s + r.gespart, 0), sitzungen: d.sitzungen['2026-01-01'] }; };
  try {
    for (let i = 0; i < 100; i++) { try { await ruf(0, '/api/bruecke'); break; } catch { await schlaf(100); } }
    const offen = [];
    const verbinde = async (k, q) => {
      const r = await fetch(`${url}/api/bruecke/verbinden${q}`, { headers: { authorization: `Bearer ${keys[k]}` }, signal: ab.signal });
      const leser = r.body.getReader();
      await leser.read();
      offen.push(leser); // ohne Verweis räumt Node die Verbindung weg
    };
    await verbinde(0, '?geraet=pc&system=win32');
    await verbinde(1, '?geraet=laptop&system=linux');
    const status = await ruf(0, '/api/bruecke');
    assert.deepEqual([status.verbunden, status.rechner, status.name], [true, 2, 'pc']);

    // ältere Brücke ohne Rechnernamen, danach dieselbe mit Namen: ersetzt, nicht addiert
    await ruf(0, '/api/bruecke/tokens', paket('2026-01-01', 100));
    await ruf(0, '/api/bruecke/tokens', { ...paket('2026-01-01', 100), geraet: 'pc' });
    await ruf(1, '/api/bruecke/tokens', { ...paket('2026-01-01', 7), geraet: 'laptop' });
    assert.deepEqual(await summe(), { n: 107, rtk: 107, sitzungen: 2 });
    await ruf(1, '/api/bruecke/tokens', { ...paket('2026-01-01', 9), geraet: 'laptop' });
    assert.equal((await summe()).n, 109);

    const lauf = { stand: new Date().toISOString(), laeufe: [], hinweise: [] };
    await ruf(0, '/api/bruecke/laeufe', { ...lauf, geraet: 'pc' });
    await ruf(1, '/api/bruecke/laeufe', { ...lauf, geraet: 'laptop' });
    assert.deepEqual((await ruf(0, '/api/laeufe')).quellen.map((x) => x.quelle).filter((n) => n !== 'VPS').sort(), ['laptop', 'pc']);
  } finally {
    ab.abort();
    server.kill();
    await schlaf(200);
    fs.rmSync(data, { recursive: true, force: true });
  }
});

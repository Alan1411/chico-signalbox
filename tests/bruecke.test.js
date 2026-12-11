// VPS-Server (KZ_HOST) + PC-Brücke zusammen: PC-Aufträge, Token-Upload, Zwischenablage, PC aus.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { passwortHash, base32, sitzungAnlegen, totp } from '../server/login.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const schlaf = (ms) => new Promise((r) => setTimeout(r, ms));
async function bis(fn, ms = 10000) {
  for (const ende = Date.now() + ms; Date.now() < ende; await schlaf(100)) { try { const v = await fn(); if (v) return v; } catch {} }
  throw new Error('Zeitüberschreitung');
}

test('Brücke: Aufträge, Tokens, Zwischenablage und „PC aus“', async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-bruecke-'));
  const port = 5400 + Math.floor(Math.random() * 300);
  const pcPort = port + 300;
  const geheimnis = base32(crypto.randomBytes(20));
  const z = { version: 1, passwort: passwortHash('egal-egal-egal'), totp: { geheimnis, letzterSchritt: -1 }, sitzungen: [] };
  const schluessel = sitzungAnlegen(z, { name: 'Test-PC', art: 'schluessel' });
  fs.writeFileSync(path.join(data, 'zugang.json'), JSON.stringify(z));
  // Token-Pfade ins Leere, damit der Test nicht die echten Logs scannt
  const leer = path.join(data, 'leer');
  fs.writeFileSync(path.join(data, 'einstellungen.json'), JSON.stringify({ version: 1, pfade: { claudeLogs: leer, codexLogs: leer, agyLogs: leer, obsidianVault: leer, projektordner: [] } }));
  fs.writeFileSync(path.join(data, 'projekte.json'), JSON.stringify({ version: 1, projekte: [{ id: 'kz', name: 'KZ', status: 'läuft', ordner: ROOT, aufgaben: [], tags: [] }] }));

  const umgebung = { ...process.env, KZ_DATA: data, KZ_CACHE: path.join(data, 'cache', 'tokens.json') };
  const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...umgebung, KZ_PORT: String(port), KZ_HOST: 'kz.test', KZ_KEIN_SCAN: '1' }, stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}`;
  const auth = { authorization: `Bearer ${schluessel}` };
  const holen = async (p, body) => {
    const r = await fetch(url + p, body ? { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify(body) } : { headers: auth });
    return { status: r.status, json: await r.json().catch(() => null) };
  };
  let bruecke;
  try {
    await bis(() => holen('/api/bruecke').then((r) => r.status === 200));
    assert.equal((await holen('/api/bruecke')).json.verbunden, false);
    assert.equal((await holen('/api/oeffnen', { projekt: 'kz', wie: 'ordner' })).status, 503);

    bruecke = spawn(process.execPath, ['scripts/bruecke.js'], { cwd: ROOT, env: { ...umgebung, KZ_SERVER: url, KZ_SCHLUESSEL: schluessel, KZ_PORT: String(pcPort), KZ_KEINE_SICHERUNG: '1', KZ_RDP_TUNNEL: '' }, stdio: 'ignore' });
    await bis(() => holen('/api/bruecke').then((r) => r.json.verbunden));
    const lokalStatus = await (await fetch(`http://127.0.0.1:${pcPort}/status`)).json();
    assert.equal(lokalStatus.rdpTunnel.aktiv, false);
    assert.equal(lokalStatus.rdpTunnel.laeuft, false);

    // Git-Infos kommen über die Brücke vom „PC“
    const g = await holen('/api/git/kz');
    assert.equal(g.status, 200);
    assert.ok(g.json.git.branch && g.json.git.commits.length > 0);
    // Fehler vom PC kommen mit Text zurück
    const f = await holen('/api/oeffnen', { projekt: 'kz', wie: 'quatsch' });
    assert.equal(f.status, 400);
    assert.match(f.json.fehler, /Unbekannte Art/);

    // Token-Paket ist angekommen
    const t = await bis(async () => { const r = (await holen('/api/tokens')).json; return r.pcEmpfangen && r; });
    assert.match(t.quellen.claude.fehler, /Ordner nicht gefunden/);

    // Zwischenablage: Wächter → Brücke → VPS; Browser (mit Origin) wird abgewiesen
    const zw = await fetch(`http://127.0.0.1:${pcPort}/api/zwischenablage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Hallo vom PC', app: 'notepad.exe' }) });
    assert.equal(zw.status, 200);
    await bis(async () => (await holen('/api/daten/zwischenablage')).json.daten.eintraege.some((e) => e.inhalt === 'Hallo vom PC'));
    const boese = await fetch(`http://127.0.0.1:${pcPort}/api/zwischenablage`, { method: 'POST', headers: { origin: 'https://boese.example' }, body: '{"text":"x"}' });
    assert.equal(boese.status, 404);

    // Browser-Sitzung darf nicht Brücke spielen
    const z2 = JSON.parse(fs.readFileSync(path.join(data, 'zugang.json'), 'utf8'));
    const browser = sitzungAnlegen(z2, { name: 'Browser', art: 'browser' });
    fs.writeFileSync(path.join(data, 'zugang.json'), JSON.stringify(z2));
    assert.equal((await fetch(url + '/api/bruecke/verbinden', { headers: { authorization: `Bearer ${browser}` } })).status, 403);

    // Schlüssel widerrufen → offene Brücken-Verbindung geht sofort zu, PC gilt als aus
    const mitBrowser = (p, body) => fetch(url + p, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${browser}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }).then((r) => r.json());
    // Zugang verwalten geht nur entsperrt (Passwort + 2FA)
    assert.equal((await mitBrowser('/api/zugang')).gesperrt, true);
    assert.equal((await mitBrowser('/api/entsperren', { passwort: 'egal-egal-egal', code: totp(geheimnis, Math.floor(Date.now() / 30000)) })).ok, true);
    const sid = (await mitBrowser('/api/zugang')).sitzungen.find((x) => x.art === 'schluessel').id;
    await mitBrowser('/api/zugang/widerrufen', { id: sid });
    await bis(async () => !(await mitBrowser('/api/bruecke')).verbunden);
    assert.equal((await fetch(url + '/api/git/kz', { headers: { authorization: `Bearer ${browser}` } })).status, 503);
  } finally {
    bruecke?.kill();
    server.kill();
    await schlaf(200);
    fs.rmSync(data, { recursive: true, force: true });
  }
});

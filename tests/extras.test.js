import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

process.env.KZ_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-extras-'));
const { ics, kalenderAnfrage, urlPruefen, istPrivat, websitesPruefen } = await import('../server/extras.js');
const { prognose } = await import('../web/prognose.js');
const { argumente, antworten } = await import('../scripts/mcp-server.js');
const { lesen } = await import('../server/store.js');
const titel = () => lesen('meldungen').daten.eintraege.map((m) => m.titel);

test('Kalender: Ortszeit wird UTC, Sonderzeichen maskiert, Zeilen gefaltet, Absagen fehlen', () => {
  const t = ics({
    bewerbungen: [{ id: 'b-1', firma: 'A, B; C', termin: '2027-01-18T11:00', status: 'Gespräch' }, { id: 'b-2', firma: 'Weg', termin: '2027-01-19', status: 'Absage' }],
    projekte: [{ name: 'P', aufgaben: [{ id: 'a-1', text: 'x'.repeat(200), faellig: '2027-02-01' }] }],
  });
  assert.match(t, /SUMMARY:Gespräch: A\\, B\\; C/);
  assert.match(t, /DTSTART:20270118T100000Z/);
  assert.match(t, /DTSTART;VALUE=DATE:20270201\r\nDTEND;VALUE=DATE:20270202/);
  assert.ok(!t.includes('Weg'));
  assert.ok(t.split('\r\n').every((z) => Buffer.byteLength(z) <= 75));
});

test('Kalender-Abo: falscher Token gibt 404, nach 30 Versuchen 429', () => {
  const status = [];
  const res = { writeHead: (s) => status.push(s), end: () => {} };
  for (let i = 0; i < 31; i++) kalenderAnfrage(res, `/kalender/${'a'.repeat(43)}.ics`, '1.2.3.4');
  assert.equal(status[0], 404);
  assert.equal(status.at(-1), 429);
});

test('Websites: nur öffentliche https-Adressen', () => {
  assert.equal(urlPruefen('https://example.org/'), 'https://example.org');
  for (const u of ['http://example.org', 'https://127.0.0.1', 'https://[::1]/', 'https://localhost', 'https://nas.local', 'https://a:b@x.de']) assert.throws(() => urlPruefen(u), u);
  for (const ip of ['10.0.0.1', '192.168.178.25', '127.0.0.1', '::1', 'fd00::1', '::ffff:127.0.0.1']) assert.ok(istPrivat(ip), ip);
  assert.ok(!istPrivat('93.184.216.34'));
});

test('Websites: Meldung erst beim zweiten Fehlschlag, dann bei Erholung', async () => {
  const aus = async () => ({ ok: false, grund: 'ECONNREFUSED' });
  await websitesPruefen(aus);
  assert.ok(!titel().includes('Website nicht erreichbar'));
  await websitesPruefen(aus);
  await websitesPruefen(aus);
  assert.equal(titel().filter((t) => t === 'Website nicht erreichbar').length, 1); // je Website einmal
  await websitesPruefen(async () => ({ ok: true, status: 200 }));
  assert.ok(titel().includes('Website wieder da'));
});

test('Limit-Prognose rechnet mit dem Tempo seit Fensterbeginn', () => {
  const reset = Date.parse('2027-01-08T00:00:00Z');
  const c = (limitWoche) => [{ tokenchecks: [{ zeit: '2027-01-03T00:00:00.000Z', limitWoche, resetWoche: new Date(reset).toISOString() }] }];
  assert.equal(prognose(c(50), 'limitWoche', reset - 864e5).voll, Date.parse('2027-01-05T00:00:00Z'));
  assert.equal(prognose(c(10), 'limitWoche', reset - 864e5).voll, null);
  assert.equal(prognose(c(50), 'limitWoche', reset + 1), null);
});

test('MCP: Werkzeugliste, keine eingeschleusten Optionen, nichts Löschendes', async () => {
  assert.deepEqual(argumente('aufgabe_neu', { projekt: 'x', text: 'Hallo', fuer: 'claude' }), ['aufgabe', 'neu', 'x', 'Hallo', '--fuer', 'claude']);
  assert.throws(() => argumente('verlauf', { text: '--projekt' }));
  assert.throws(() => argumente('projekt_loeschen', {}));
  const r = await antworten({ id: 1, method: 'tools/list' });
  assert.ok(r.result.tools.length > 8 && !r.result.tools.some((w) => /loesch/.test(w.name)));
});

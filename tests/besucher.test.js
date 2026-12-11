// Besucher: aus Caddys Zugriffsprotokoll werden Seitenaufrufe mit Land und Anbieter, alte verschwinden.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-besucher-'));
process.env.KZ_DATA = data;
fs.mkdirSync(path.join(data, 'geoip'));
const csv = (name, text) => fs.writeFileSync(path.join(data, 'geoip', `${name}.csv.gz`), zlib.gzipSync(text));
csv('country', '1.0.0.0,1.0.0.255,AU\n84.0.0.0,84.255.255.255,DE\n2a00::,2a00:ffff:ffff:ffff:ffff:ffff:ffff:ffff,NL\n');
csv('asn', '84.0.0.0,84.255.255.255,3320,"Deutsche Telekom AG, Bonn"\n');
const { zeile, auswertung, speichern, geoLaden, geraetAus, ortBauen, ortVon } = await import('../server/besucher.js');
await geoLaden();
csv('city', '0.0.0.0,0.255.255.255,ZZ,ZZ,,,0,0\n84.0.0.0,84.255.255.255,EU,DE,"Lower Saxony",Hannover,52.2608,8.08716\n2a00::,2a00:ffff:ffff:ffff:ffff:ffff:ffff:ffff,EU,NL,"North Holland",Amsterdam,52.37,4.89\n');
await ortBauen();

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Version/19.0 Mobile/15E148 Safari/604.1';
const aufruf = (uri, { ip = '84.1.2.3', ua = IPHONE, status = 200, method = 'GET', host = 'example.com', referer = 'https://www.google.com/search?q=x' } = {}) =>
  JSON.stringify({ status, request: { method, host, uri, remote_ip: ip, headers: { 'User-Agent': [ua], 'Accept-Language': ['de-DE,de;q=0.9'], Referer: [referer] } } });

test('Seitenaufruf mit Land, Anbieter, Gerät und Herkunft, ohne Parameter', () => {
  const e = zeile(aufruf('/tools/?geheim=1'));
  assert.deepEqual([e.pfad, e.land, e.anbieter, e.geraet, e.system, e.browser, e.sprache, e.von, e.bot],
    ['/tools/', 'DE', 'Deutsche Telekom AG, Bonn', 'Handy', 'iOS', 'Safari', 'de-DE', 'www.google.com', false]);
  assert.equal(zeile(aufruf('/', { ip: '2a00:1450::5' })).land, 'NL');
  assert.equal(zeile(aufruf('/', { ip: '9.9.9.9' })).land, '');
});

test('keine Dateien, keine Schnittstelle, keine Geheim-Links, keine Fehler, nicht der Server selbst', () => {
  for (const uri of ['/assets/app.js', '/app.js', '/favicon.ico', '/api/alles', '/h/abcdefghijklmnopqrstuvwxyz123456', '/t/abc/info'])
    assert.equal(zeile(aufruf(uri)), null, uri);
  assert.equal(zeile(aufruf('/', { status: 404 })), null);
  assert.equal(zeile(aufruf('/', { method: 'POST' })), null);
  assert.equal(zeile(aufruf('/', { ip: '127.0.0.1' })), null);
  assert.equal(zeile('kaputt'), null);
  assert.equal(zeile(aufruf('/t/GeheimesToken123')).pfad, '/t/…');
});

test('Bots getrennt, Personen einmal, nach 30 Tagen gelöscht', () => {
  assert.equal(geraetAus('curl/8.0').bot, true);
  assert.equal(geraetAus('Mozilla/5.0 (compatible; Googlebot/2.1)').bot, true);
  const alt = Date.now() - 31 * 86400000;
  zeile(aufruf('/', { ua: 'curl/8.0', ip: '1.0.0.7' }));
  const ohne = auswertung(), mit = auswertung({ bots: true });
  assert.equal(mit.heute.aufrufe, ohne.heute.aufrufe + 1);
  assert.equal(auswertung({ seite: 'example.com' }).monat.personen, 3);
  assert.equal(auswertung({ seite: 'kz.example.com' }).monat.aufrufe, 0);
  assert.deepEqual(ohne.top.land[0], { name: 'DE', n: 1 });
  speichern();
  const inDatei = () => JSON.parse(fs.readFileSync(path.join(data, 'besucher.json'), 'utf8')).eintraege.length;
  const jetzt = inDatei();
  speichern(Date.now() + 31 * 86400000);
  assert.ok(jetzt > 0);
  assert.equal(inDatei(), 0);
  zeile(aufruf('/'), alt);
  speichern();
  assert.equal(inDatei(), 0);
});

test('Stadt, Weg durch die Seiten und Punkte für die Karte', () => {
  assert.deepEqual(ortVon('84.1.2.3'), { ort: 'Hannover', region: 'Lower Saxony', lat: 52.26, lon: 8.09 });
  assert.equal(ortVon('2a00:1450::5').ort, 'Amsterdam');
  assert.equal(ortVon('9.9.9.9').lat, null);
  assert.equal(ortVon('200.1.1.1').ort, '');
  const jetzt = Date.now();
  zeile(aufruf('/'), jetzt - 60000);
  zeile(aufruf('/tools/'), jetzt);
  const a = auswertung({}, jetzt);
  assert.equal(a.jetzt, 1);
  assert.deepEqual(a.besucher[0].weg.map((w) => w.pfad), ['/', '/tools/']);
  assert.deepEqual([a.besucher[0].ort, a.besucher[0].version, a.besucher[0].systemVersion, a.besucher[0].aufrufe], ['Hannover', '19.0', '19.0', 2]);
  assert.deepEqual(a.punkte, [{ lat: 52.26, lon: 8.09, ort: 'Hannover', land: 'DE', personen: 1, jetzt: 1 }]);
});

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  BEWERBUNG_SPALTEN, BEWERBUNG_ZUSATZ, BEWERBUNG_STATUS, istDatum, istTermin, tageZwischen, naechsterSchritt, erinnerungen, kennzahlen,
  anrede, nachfrageMail, bewerbungenCsv, bestaetigt, ohneRueckmeldung, unzustellbar, letztesEreignis,
} from '../web/bewerbungen-modell.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-bewerbungen-'));
process.env.KZ_DATA = tmp;
const { ausfuehren } = await import('../server/aktionen.js');
const { lesen, DATEIEN } = await import('../server/store.js');
const { kz } = await import('../kz.js');
const { xlsxLesen, importieren } = await import('../scripts/bewerbungen-import.js');
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const cli = (...args) => { let out; kz(['bewerbung', ...args, '--wer', 'codex', '--json'], (s) => { out = s; }); return JSON.parse(out); };

test('Bewerbungen: Standard, CLI, alle Spalten und Statuswerte, Update und Löschung mit Verlauf/Backup', () => {
  assert.ok(DATEIEN.includes('bewerbungen'));
  assert.deepEqual(lesen('bewerbungen').daten.eintraege, []);
  assert.equal(lesen('bewerbungen').daten.version, 1);
  assert.deepEqual(cli('liste'), []);
  const a = cli('neu', 'Testfirma', '--bereich', 'IT', '--ansprechpartner', 'Erika Muster', '--strasse', 'Teststraße 1', '--ort', '30159 Hannover', '--email', 'test@example.org', '--gesendet', '2026-10-26', '--notiz', 'Erste Zeile\nZweite Zeile');
  assert.equal(a.nr, 1);
  assert.equal(a.status, 'Offen');
  assert.equal(a.notiz, 'Erste Zeile\nZweite Zeile');
  for (const [k] of BEWERBUNG_SPALTEN) assert.ok(k in a);
  for (const status of BEWERBUNG_STATUS) assert.equal(cli('update', a.id, '--status', status).status, status);
  const b = cli('neu', 'Zweite Firma');
  assert.equal(b.nr, 2);
  assert.equal(cli('liste', '--status', BEWERBUNG_STATUS.at(-1)).length, 1); // der Schleifenwert von oben ist der letzte Status
  assert.throws(() => cli('update', a.id, '--nr', '2'), /vergeben/);
  const v = lesen('verlauf').daten.eintraege;
  assert.ok(v.some((e) => e.wer === 'codex' && e.text.includes('Testfirma')));
  assert.ok(fs.readdirSync(path.join(tmp, 'backup')).some((f) => f.startsWith('bewerbungen.')));
  cli('loeschen', a.id);
  cli('loeschen', b.id);
  assert.deepEqual(cli('liste'), []);
  assert.throws(() => cli('update', a.id, '--status', 'Offen'), /nicht gefunden/);
});

test('Ungültige Daten verändern die Datei nicht; Systemfelder sind geschützt', () => {
  const a = cli('neu', 'Geschützt');
  const vorher = fs.readFileSync(path.join(tmp, 'bewerbungen.json'), 'utf8');
  for (const felder of [{ firma: '' }, { status: 'abgelehnt' }, { nr: 0 }, { nr: '1.5' }, { gesendet: '2026-02-30' }, { gesendet: '26.10.2026' }, { gesendet: 'gar nicht' }]) {
    assert.throws(() => ausfuehren('bewerbung.update', { id: a.id, ...felder }, 'codex'));
    assert.equal(fs.readFileSync(path.join(tmp, 'bewerbungen.json'), 'utf8'), vorher);
  }
  assert.throws(() => cli('neu', ''), /Firma fehlt/);
  const e = ausfuehren('bewerbung.update', { id: a.id, erstellt: 'gefälscht', version: 9, gesendet: '' }, 'codex');
  assert.equal(e.erstellt, a.erstellt);
  assert.equal(lesen('bewerbungen').daten.version, 1);
  cli('loeschen', a.id);
});

const heuteBerlin = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
const datei = () => fs.readFileSync(path.join(tmp, 'bewerbungen.json'), 'utf8');

test('Neue Felder werden gespeichert und geprüft, die Datei bleibt bei Fehlern unverändert', () => {
  const a = ausfuehren('bewerbung.neu', { firma: 'Neu GmbH', art: 'Ausbildung', zeitraum: 'Sommer 2027', telefon: '0541 1', webseite: 'https://example.org/job', termin: '2026-12-01T09:30', nachfassen: '2026-12-10', favorit: 'true', gesendet: '2026-11-20' }, 'codex');
  for (const [k] of BEWERBUNG_ZUSATZ) assert.ok(k in a, k);
  assert.equal(a.art, 'Ausbildung');
  assert.equal(a.termin, '2026-12-01T09:30');
  assert.equal(a.favorit, true);
  assert.deepEqual(a.ereignisse.map((e) => [e.art, e.datum]), [['Gesendet', '2026-11-20']]);
  const vorher = datei();
  for (const felder of [{ art: 'Hobby' }, { termin: '2026-12-01T25:00' }, { termin: '01.12.2026' }, { termin: '2026-02-30' }, { webseite: 'javascript:alert(1)' }, { webseite: 'example.org' },
    { antwort: '2026-02-30' }, { nachfassen: 'bald' }]) {
    assert.throws(() => ausfuehren('bewerbung.update', { id: a.id, ...felder }, 'codex'), undefined, JSON.stringify(felder));
    assert.equal(datei(), vorher);
  }
  assert.equal(ausfuehren('bewerbung.update', { id: a.id, favorit: false, termin: '', webseite: '' }, 'codex').favorit, false);
  ausfuehren('bewerbung.loeschen', { id: a.id }, 'codex');
});

test('Statuswechsel steht im Verlauf der Bewerbung; „Antwort am“ setzt der Server nur, wenn niemand es angibt', () => {
  const a = ausfuehren('bewerbung.neu', { firma: 'Status AG', gesendet: '2026-11-01' }, 'claude');
  let e = ausfuehren('bewerbung.update', { id: a.id, status: 'Gespräch' }, 'claude');
  assert.equal(e.antwort, heuteBerlin());
  assert.deepEqual([e.ereignisse.at(-1).art, e.ereignisse.at(-1).text, e.ereignisse.at(-1).datum], ['Status', 'Offen → Gespräch', heuteBerlin()]);
  const n = e.ereignisse.length;
  assert.equal(ausfuehren('bewerbung.update', { id: a.id, status: 'Gespräch', notiz: 'x' }, 'claude').ereignisse.length, n); // gleicher Status: nichts Neues
  const b = ausfuehren('bewerbung.neu', { firma: 'Leer AG' }, 'claude');
  assert.equal(ausfuehren('bewerbung.update', { id: b.id, status: 'Absage', antwort: '' }, 'claude').antwort, ''); // ausdrücklich leer bleibt leer
  const c = ausfuehren('bewerbung.neu', { firma: 'Datum AG', antwort: '2026-11-05' }, 'claude');
  assert.equal(ausfuehren('bewerbung.update', { id: c.id, status: 'Zusage' }, 'claude').antwort, '2026-11-05'); // vorhandenes Datum bleibt
  const d = ausfuehren('bewerbung.neu', { firma: 'Plan AG', status: 'Geplant' }, 'claude');
  assert.equal(d.ereignisse.length, 0);
  e = ausfuehren('bewerbung.update', { id: d.id, status: 'Offen', gesendet: '2026-11-25' }, 'claude');
  assert.equal(e.antwort, ''); // Offen ist keine Antwort
  assert.deepEqual(e.ereignisse.map((x) => [x.art, x.text, x.datum]), [['Gesendet', 'Bewerbung abgeschickt', '2026-11-25'], ['Status', 'Geplant → Offen', heuteBerlin()]]);
  e = ausfuehren('bewerbung.update', { id: d.id, gesendet: '2026-11-24' }, 'claude'); // Datum korrigieren: kein zweites „Gesendet“
  assert.equal(e.ereignisse.filter((x) => x.art === 'Gesendet').length, 1);
  for (const x of [a, b, c, d]) ausfuehren('bewerbung.loeschen', { id: x.id }, 'claude');
});

test('Ereignisse: eintragen, löschen, „Nachgefragt“ setzt die nächste Erinnerung auf +14 Tage', () => {
  const a = ausfuehren('bewerbung.neu', { firma: 'Verlauf GmbH' }, 'codex');
  const vorher = datei();
  for (const x of [{ text: '' }, { text: '   ' }, { text: 'x'.repeat(1001) }, { text: 'ok', art: 'Unsinn' }, { text: 'ok', datum: '31.12.2026' }]) {
    assert.throws(() => ausfuehren('bewerbung.ereignis', { id: a.id, ...x }, 'codex'), undefined, JSON.stringify(x));
    assert.equal(datei(), vorher);
  }
  assert.throws(() => ausfuehren('bewerbung.ereignis', { id: 'b-gibtsnicht', text: 'x' }, 'codex'), /nicht gefunden/);
  let e = ausfuehren('bewerbung.ereignis', { id: a.id, text: 'Eingang bestätigt', art: 'Bestätigung', datum: '2026-11-03' }, 'codex');
  assert.deepEqual(e.ereignisse.map((x) => [x.art, x.text, x.datum]), [['Bestätigung', 'Eingang bestätigt', '2026-11-03']]);
  e = ausfuehren('bewerbung.ereignis', { id: a.id, text: 'Nachgefragt', art: 'Nachgefragt', datum: '2026-11-20' }, 'codex');
  assert.equal(e.nachfassen, '2026-12-04');
  e = ausfuehren('bewerbung.ereignis', { id: a.id, text: 'Nochmal', art: 'Nachgefragt', datum: '2026-11-10' }, 'codex');
  assert.equal(e.nachfassen, '2026-12-04'); // ein späterer Termin wird nicht nach vorn geschoben
  e = ausfuehren('bewerbung.ereignis', { id: a.id, text: 'Notiz ohne Art' }, 'codex');
  assert.deepEqual([e.ereignisse.at(-1).art, e.ereignisse.at(-1).datum], ['Notiz', heuteBerlin()]);
  assert.throws(() => ausfuehren('bewerbung.ereignis.loeschen', { id: a.id, ereignis: 'x-gibtsnicht' }, 'codex'), /nicht gefunden/);
  const weg = e.ereignisse[0].id;
  e = ausfuehren('bewerbung.ereignis.loeschen', { id: a.id, ereignis: weg }, 'codex');
  assert.ok(!e.ereignisse.some((x) => x.id === weg));
  // CLI
  const c = cli('ereignis', a.id, 'Per Mail geantwortet', '--art', 'Antwort', '--datum', '2026-11-21');
  assert.equal(c.ereignisse.at(-1).text, 'Per Mail geantwortet');
  assert.equal(cli('ereignis-loeschen', a.id, c.ereignisse.at(-1).id).ereignisse.length, e.ereignisse.length);
  assert.ok(lesen('verlauf').daten.eintraege.some((v) => v.wer === 'codex' && v.text.includes('Verlauf GmbH') && v.text.includes('Nachgefragt')));
  ausfuehren('bewerbung.loeschen', { id: a.id }, 'codex');
});

test('Alte Einträge ohne die neuen Felder lassen sich weiter ändern und bekommen einen Verlauf', () => {
  const alt = { nr: 1, firma: 'Alt GmbH', bereich: 'IT', ansprechpartner: '', strasse: '', ort: '', email: '', gesendet: '2026-10-02', status: 'Offen', notiz: 'alt', id: 'b-alt001', erstellt: '2026-10-26T10:00:00.000Z', aktualisiert: '2026-10-26T10:00:00.000Z' };
  fs.writeFileSync(path.join(tmp, 'bewerbungen.json'), JSON.stringify({ version: 1, eintraege: [alt] }));
  let e = ausfuehren('bewerbung.update', { id: alt.id, status: 'Absage' }, 'claude');
  assert.equal(e.ereignisse.length, 1);
  assert.equal(e.notiz, 'alt');
  e = ausfuehren('bewerbung.ereignis', { id: alt.id, text: 'Hallo' }, 'claude');
  assert.equal(e.ereignisse.length, 2);
  const n = ausfuehren('bewerbung.neu', { firma: 'Nach Alt' }, 'claude');
  assert.equal(n.nr, 2);
  ausfuehren('bewerbung.loeschen', { id: alt.id }, 'claude');
  ausfuehren('bewerbung.loeschen', { id: n.id }, 'claude');
});

test('Modell: Datumsprüfung, nächster Schritt, Erinnerungen und Kennzahlen', () => {
  assert.ok(istDatum('2026-02-28') && !istDatum('2026-02-30') && !istDatum('28.02.2026') && !istDatum(''));
  assert.ok(istTermin('2026-12-01') && istTermin('2026-12-01T23:59') && !istTermin('2026-12-01T24:00') && !istTermin('2026-12-01T10:60') && !istTermin('2026-12-01 10:00'));
  assert.equal(tageZwischen('2026-11-01', '2026-11-25'), 24);
  assert.equal(tageZwischen('2026-11-25', '2026-11-01'), -24);
  assert.equal(tageZwischen('', '2026-11-01'), null);
  assert.equal(tageZwischen('2026-03-28', '2026-03-30'), 2); // Zeitumstellung ändert nichts
  const heute = '2026-11-25';
  const e = (nr, felder) => ({ nr, firma: `F${nr}`, status: 'Offen', gesendet: '', termin: '', nachfassen: '', antwort: '', ...felder });
  assert.equal(naechsterSchritt(e(1, { status: 'Absage' }), heute), null);
  assert.equal(naechsterSchritt(e(1, { status: 'Zurückgezogen', termin: '2026-11-26' }), heute), null);
  assert.deepEqual([naechsterSchritt(e(1, { termin: '2026-11-25T10:00', status: 'Gespräch' }), heute).art, naechsterSchritt(e(1, { termin: '2026-11-25T10:00' }), heute).text], ['termin', 'Heute: Termin']);
  assert.match(naechsterSchritt(e(1, { termin: '2026-11-26' }), heute).text, /^Morgen/);
  assert.equal(naechsterSchritt(e(1, { termin: '2026-11-28' }), heute).dringend, false);
  assert.equal(naechsterSchritt(e(1, { termin: '2026-11-27' }), heute).dringend, true);
  assert.equal(naechsterSchritt(e(1, { status: 'Gespräch', termin: '2026-11-20' }), heute).art, 'ergebnis');
  assert.equal(naechsterSchritt(e(1, { status: 'Offen', termin: '2026-11-20', gesendet: '2026-11-24' }), heute).art, 'warten'); // alter Termin, aber kein Gespräch
  assert.equal(naechsterSchritt(e(1, { status: 'Zusage' }), heute).art, 'zusage');
  assert.equal(naechsterSchritt(e(1, { status: 'Rückfrage', gesendet: '2026-11-20' }), heute).art, 'rueckfrage');
  assert.equal(naechsterSchritt(e(1, { status: 'Geplant' }), heute).art, 'planung');
  assert.equal(naechsterSchritt(e(1, { gesendet: '2026-11-12' }), heute).art, 'warten'); // 13 Tage
  const n = naechsterSchritt(e(1, { gesendet: '2026-11-11' }), heute); // 14 Tage
  assert.deepEqual([n.art, n.jetzt, n.text], ['nachfassen', true, '14 Tage ohne Antwort: nachfassen']);
  assert.equal(naechsterSchritt(e(1, { gesendet: '2026-11-01', nachfassen: '2026-11-30' }), heute).art, 'warten'); // eigenes Nachfass-Datum geht vor
  assert.equal(naechsterSchritt(e(1, { gesendet: '2026-11-24', nachfassen: '2026-11-24' }), heute).text, 'Nachfassen überfällig (1 Tag)');
  assert.equal(naechsterSchritt(e(1, { nachfassen: '2026-11-25' }), heute).text, 'Heute nachfassen');
  assert.equal(naechsterSchritt(e(1, {}), heute).jetzt, false); // nie gesendet, nichts eingetragen
  const liste = [
    e(1, { gesendet: '2026-11-24' }), // wartet
    e(2, { status: 'Geplant' }),
    e(3, { gesendet: '2026-10-01' }), // 55 Tage
    e(4, { gesendet: '2026-11-01' }), // 24 Tage
    e(5, { status: 'Gespräch', termin: '2026-12-01T10:00' }),
    e(6, { status: 'Gespräch', termin: '2026-11-26T09:00' }),
    e(7, { status: 'Zusage' }),
    e(8, { status: 'Absage' }),
  ];
  assert.deepEqual(erinnerungen(liste, heute).map((x) => x.e.nr), [6, 5, 7, 3, 4, 2]); // Termine nach Datum, Zusage, am längsten Wartende zuerst, Geplantes zuletzt
  const k = kennzahlen([e(1, {}), e(2, { status: 'Geplant' }), e(3, { status: 'Absage', gesendet: '2026-11-01', antwort: '2026-11-05' }), e(4, { status: 'Gespräch', gesendet: '2026-11-01', antwort: '2026-11-04' }), e(5, { status: 'Rückfrage' })]);
  assert.deepEqual([k.gesamt, k.abgeschickt, k.beantwortet, k.quote, k.schnittTage, k.nachStatus.Geplant], [5, 4, 3, 75, 4, 1]);
  assert.deepEqual([kennzahlen([]).quote, kennzahlen([]).schnittTage], [null, null]);
});

test('Modell: Anrede, Nachfrage-Mail und CSV-Export', () => {
  assert.equal(anrede('Frau Erika Beispiel'), 'Guten Tag Frau Beispiel');
  assert.equal(anrede('herr Fatih Yüce'), 'Guten Tag Herr Yüce');
  assert.equal(anrede('Erika Beispiel'), 'Guten Tag');
  assert.equal(anrede(''), 'Guten Tag');
  const m = nachfrageMail({ ansprechpartner: 'Frau Erika Beispiel', gesendet: '2026-10-02', art: 'Praktikum', zeitraum: '22.02.–05.03.2027' }, 'Max Beispiel');
  assert.equal(m.betreff, 'Nachfrage zu meiner Bewerbung vom 02.10.2026');
  assert.match(m.text, /^Guten Tag Frau Beispiel,\n\nam 02\.10\.2026 habe ich Ihnen meine Bewerbung für ein Praktikum im Zeitraum 22\.02\.–05\.03\.2027 geschickt\./);
  assert.ok(m.text.endsWith('Mit freundlichen Grüßen\nMax Beispiel'));
  assert.ok(nachfrageMail({}, '').text.startsWith('Guten Tag,\n\nvor einiger Zeit habe ich Ihnen meine Bewerbung geschickt.'));
  assert.ok(nachfrageMail({}, '').text.endsWith('Mit freundlichen Grüßen')); // ohne Namen kein loses Leerzeichen am Ende
  const csv = bewerbungenCsv([
    { nr: 1, firma: 'A; B', bereich: 'IT', notiz: 'Zeile 1\nZeile "2"', telefon: '+49 541 1', favorit: true, status: 'Offen' },
    { nr: 2, firma: '=SUMME(1)', status: 'Absage' },
  ]).split('\r\n');
  assert.equal(csv[0], [...BEWERBUNG_SPALTEN, ...BEWERBUNG_ZUSATZ].map(([, n]) => n).concat('Wunschfirma', 'Eingang bestätigt').join(';'));
  assert.ok(csv[1].startsWith('1;"A; B";IT;'));
  assert.ok(csv.join('\r\n').includes('"Zeile 1\nZeile ""2"""'));
  assert.ok(csv.join('\r\n').includes(';+49 541 1;')); // Telefonnummer bleibt lesbar
  assert.ok(csv.at(-1).includes(";'=SUMME(1);") || csv.at(-1).startsWith("2;'=SUMME(1);")); // keine Formel
  assert.ok(csv.some((z) => z.endsWith(';ja;')));
  assert.ok(bewerbungenCsv([{ nr: 3, ereignisse: [{ datum: '2026-10-05', art: 'Bestätigung', text: 'x' }] }]).endsWith(';;2026-10-05'));
});

test('Modell: Eingang bestätigt, keine Rückmeldung, Mail unzustellbar', () => {
  // dieselben Fälle stehen in windows-app/src/bewerbungen_modell.rs
  const x = (datum, art, text = art) => ({ id: `${datum}${art}`, datum, art, text });
  const e = (felder) => ({ nr: 1, firma: 'F', status: 'Offen', gesendet: '2026-11-29', termin: '', nachfassen: '', antwort: '', ereignisse: [], ...felder });
  assert.equal(bestaetigt(e({})), '');
  assert.equal(bestaetigt({}), ''); // alter Eintrag ohne Ereignisse
  assert.equal(bestaetigt(e({ ereignisse: [x('2026-11-29', 'Gesendet'), x('2026-12-01', 'Bestätigung'), x('2026-11-30', 'Bestätigung')] })), '2026-11-30');
  assert.equal(ohneRueckmeldung(e({})), true);
  assert.equal(ohneRueckmeldung(e({ ereignisse: [x('2026-11-30', 'Nachgefragt'), x('2026-11-30', 'Notiz')] })), true);
  assert.equal(ohneRueckmeldung(e({ ereignisse: [x('2026-11-30', 'Bestätigung')] })), false);
  assert.equal(ohneRueckmeldung(e({ ereignisse: [x('2026-11-30', 'Antwort')] })), false);
  assert.equal(ohneRueckmeldung(e({ antwort: '2026-11-30' })), false);
  assert.equal(ohneRueckmeldung(e({ status: 'Absage' })), false);
  assert.equal(ohneRueckmeldung(e({ gesendet: '' })), false);
  const weg = [x('2026-11-29', 'Gesendet'), x('2026-11-29', 'Notiz', 'Mail unzustellbar: „Undelivered Mail“')];
  assert.equal(letztesEreignis(e({ ereignisse: weg })).art, 'Notiz'); // am selben Tag zählt das zuletzt eingetragene
  assert.equal(unzustellbar(e({ ereignisse: weg })), true);
  const s = naechsterSchritt(e({ ereignisse: weg }), '2026-12-01');
  assert.deepEqual([s.art, s.jetzt, s.dringend, s.rang], ['unzustellbar', true, true, 2]);
  assert.equal(unzustellbar(e({ ereignisse: [...weg, x('2026-11-29', 'Gesendet', 'Neu geschickt')] })), false);
  assert.equal(unzustellbar(e({ ereignisse: [...weg, x('2026-11-30', 'Notiz', 'Adresse korrigiert')] })), false);
  assert.equal(unzustellbar(e({ ereignisse: [x('2026-11-29', 'Notiz', 'Rückfrage: Mail unzustellbar?')] })), false);
  assert.equal(naechsterSchritt(e({ status: 'Absage', ereignisse: weg }), '2026-12-01'), null);
  assert.equal(kennzahlen([e({}), e({ ereignisse: [x('2026-11-30', 'Bestätigung')] }), e({ status: 'Absage', ereignisse: [x('2026-11-30', 'Bestätigung')] })]).bestaetigt, 2);
});

test('Kaputte Daten werden von der CLI gemeldet und nie überschrieben', () => {
  fs.writeFileSync(path.join(tmp, 'bewerbungen.json'), '{kaputt');
  assert.throws(() => cli('liste'), /kaputt/);
  assert.throws(() => cli('neu', 'Firma'), /kaputt/);
  assert.equal(fs.readFileSync(path.join(tmp, 'bewerbungen.json'), 'utf8'), '{kaputt');
  fs.unlinkSync(path.join(tmp, 'bewerbungen.json'));
});

test('Import schreibt nur bei leerer Liste und bewahrt CLI-Sonderzeichen', () => {
  const aufrufe = [];
  const e = { nr: 1, firma: 'Firma & Co', status: 'Offen', notiz: '--Wichtig\nZeile = 2' };
  assert.throws(() => importieren([e], (args) => { aufrufe.push(args); return [e]; }), /nicht leer/);
  assert.deepEqual(aufrufe, [['liste']]);
  aufrufe.length = 0;
  importieren([e], (args) => { aufrufe.push(args); return []; });
  assert.deepEqual(aufrufe[1], ['neu', 'Firma & Co', '--nr=1', '--status=Offen', '--notiz=--Wichtig\nZeile = 2']);
});

test('XLSX-Import liest XML, ignoriert Summenzeilen und verändert die Quelle nicht', () => {
  const datei = path.join(tmp, 'vorlage.xlsx');
  const python = String.raw`
import zipfile,sys,xml.etree.ElementTree as E,json
ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
root=E.Element('worksheet',xmlns=ns); data=E.SubElement(root,'sheetData')
rows=[(3,json.loads(sys.argv[2])),(4,['1','Test & Söhne','IT','','Straße 1','30159 Hannover','a@example.org','02.10.2026','Offen','Notiz']), (22,['','Bewerbungen gesamt'])]
for nr,values in rows:
 r=E.SubElement(data,'row',r=str(nr))
 for i,v in enumerate(values):
  c=E.SubElement(r,'c',r=chr(65+i)+str(nr),t='inlineStr'); E.SubElement(E.SubElement(c,'is'),'t').text=v
with zipfile.ZipFile(sys.argv[1],'w') as z:
 z.writestr('xl/worksheets/sheet1.xml',E.tostring(root))
 z.writestr('xl/workbook.xml','<workbook xmlns="'+ns+'" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Bewerbungen" r:id="rId1"/></sheets></workbook>')
 z.writestr('xl/_rels/workbook.xml.rels','<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>')
`;
  const r = spawnSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-c', python, datei, JSON.stringify(BEWERBUNG_SPALTEN.map(([, n]) => n))], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  assert.equal(r.status, 0, r.stderr);
  const vorher = fs.readFileSync(datei);
  const l = xlsxLesen(datei);
  assert.equal(l.length, 1);
  assert.equal(l[0].firma, 'Test & Söhne');
  assert.equal(l[0].gesendet, '2026-10-02');
  assert.deepEqual(fs.readFileSync(datei), vorher);
});

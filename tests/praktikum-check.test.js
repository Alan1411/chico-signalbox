// Praktikum-Antwort-Check (scripts/praktikum-check.js): Einordnung, Zuordnung zur Firma und ein ganzer Lauf ohne echtes Gmail.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-praktikum-'));
process.env.KZ_DATA = tmp;
delete process.env.KZ_NTFY;
const { ausfuehren } = await import('../server/aktionen.js');
const { lesen } = await import('../server/store.js');
const { einordnen, eigenerText, firmaFinden, pruefen } = await import('../scripts/praktikum-check.js');
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const mail = (betreff, text, von = 'hr@firma.de') => ({ von, betreff, text });

test('Einordnung per Schlüsselwort', () => {
  assert.equal(einordnen(mail('AW: Bewerbung um ein Praktikum', 'Nach Prüfung müssen wir Ihnen leider mitteilen, dass wir uns anders entschieden haben.')), 'Absage');
  assert.equal(einordnen(mail('Ihre Bewerbung', 'Wir möchten Sie gern zu einem Kennenlerngespräch einladen. Passt Ihnen Montag 10 Uhr?')), 'Gespräch');
  assert.equal(einordnen(mail('Praktikum', 'Wir freuen uns, Ihnen einen Praktikumsplatz anbieten zu können.')), 'Zusage');
  assert.equal(einordnen(mail('Re: Bewerbung', 'Könnten Sie uns noch Ihr aktuelles Zeugnis schicken?')), 'Rückfrage');
  assert.equal(einordnen(mail('Firma - Empfangsbestätigung', 'Ihre Bewerbung ist bei uns eingegangen. Bitte haben Sie etwas Geduld.')), 'eingang');
  assert.equal(einordnen(mail('Abwesenheitsnotiz', 'Ich bin leider bis Montag nicht im Büro.')), 'eingang'); // „leider“ ist hier keine Absage
  assert.equal(einordnen(mail('Automatic reply: Bewerbung um einen Ausbildungsplatz', 'Wir werden Ihre Unterlagen prüfen.')), 'eingang');
  assert.equal(einordnen(mail('Deine Bewerbung bei der Musterfirma', 'Vielen Dank für Deine Bewerbung! Wir bitten Dich daher um etwas Geduld.')), 'eingang');
  assert.equal(einordnen(mail('AW: Bewerbung', 'Leider können wir Ihnen keinen Platz anbieten. Danke für Ihre Geduld.')), 'Absage');
  assert.equal(einordnen(mail('Ihre Ausbildung', 'Anbei erhalten Sie Ihren Ausbildungsvertrag.')), 'Zusage');
  assert.equal(einordnen(mail('AW: Bewerbung um ein Praktikum (22.02.–05.03.2027)', 'vielen Dank für Ihre Bewerbung und das Interesse an unserem Unternehmen.\nGerne können Sie vom 22.02. bis 05.03.2027 ein Praktikum in unserer Werkstatt absolvieren.')), 'Zusage'); 
  assert.equal(einordnen(mail('AW: Bewerbung', 'Leider ist kein Platz frei. Gerne können Sie sich im nächsten Jahr wieder für ein Praktikum bewerben.')), 'Absage');
  assert.equal(einordnen(mail('Undeliverable: Bewerbung', 'x', 'MAILER-DAEMON@googlemail.com')), 'unzustellbar');
  assert.equal(einordnen(mail('AW: Bewerbung', 'Leider klappt der erste Zeitraum nicht, gern laden wir Sie aber zum Gespräch ein.')), 'unsicher'); // widersprüchlich
  assert.equal(einordnen(mail('AW: Bewerbung', 'Vielen Dank.')), 'unsicher');
});

test('Mitzitierte Original-Mail und Signatur zählen nicht mit', () => {
  const t = 'Leider haben wir keinen Platz.\n\nVon: Nutzer\nGesendet: Freitag\nDarf ich nachfragen, ob es im Februar klappt?';
  assert.equal(eigenerText(t), 'Leider haben wir keinen Platz.\n');
  assert.equal(eigenerText('Danke!\n--\nTermine nach Vereinbarung'), 'Danke!');
  assert.equal(eigenerText('Danke.\nAm 07.10.2026 um 14:19 schrieb Nutzer:\n> Über eine Rückmeldung freue ich mich?'), 'Danke.');
  assert.equal(einordnen(mail('AW: Bewerbung', 'Vielen Dank.\n> Darf ich nachfragen, ob es klappt?')), 'unsicher');
});

test('Zuordnung: Subdomain, .de/.com über Webseite, Bounce über die Adresse im Text', () => {
  const liste = [
    { id: 'b-1', email: 'jan@musterfirma.de' },
    { id: 'b-2', email: 'steinkamp@firma-zwei.com', webseite: 'https://www.firma-zwei.com/de/karriere/' },
    { id: 'b-3', email: 'info@luecker.com', webseite: 'https://www.lueckerservices.com/karriere/' },
    { id: 'b-4', email: 'chef.privat@gmail.com' },
  ];
  assert.equal(firmaFinden({ von: 'Marlon <marlon@karriere.musterfirma.de>', text: '' }, liste)?.id, 'b-1');
  assert.equal(firmaFinden({ von: 'x@firma-zwei.de', text: '' }, liste)?.id, 'b-2');
  assert.equal(firmaFinden({ von: 'hr@lueckerservices.com', text: '' }, liste)?.id, 'b-3');
  assert.equal(firmaFinden({ von: 'chef.privat@gmail.com', text: '' }, liste)?.id, 'b-4');
  assert.equal(firmaFinden({ von: 'jemand@gmail.com', text: '' }, liste), undefined); // Freemail nur mit genauer Adresse
  assert.equal(firmaFinden({ von: 'Mail Delivery Subsystem <mailer-daemon@googlemail.com>', text: 'not delivered to info@luecker.com' }, liste)?.id, 'b-3');
});

test('Zuordnung: dieselbe Firma als Praktikum und Ausbildung', () => {
  const liste = [
    { id: 'alt', email: 'bewerbung@beispiel-ag.de', status: 'Absage', gesendet: '2026-10-02' }, // altes Praktikum ohne Art
    { id: 'neu', email: 'bewerbung@beispiel-ag.de', art: 'Ausbildung', status: 'Offen', gesendet: '2026-11-29' },
  ];
  const von = 'HR <hr@beispiel-ag.de>';
  assert.equal(firmaFinden({ von, betreff: 'AW: Bewerbung um einen Ausbildungsplatz als Fachinformatiker', text: 'Danke' }, liste)?.id, 'neu');
  assert.equal(firmaFinden({ von, betreff: 'AW: Bewerbung um ein Praktikum', text: 'Leider nein' }, liste)?.id, 'alt');
  assert.equal(firmaFinden({ von, betreff: 'Ihre Unterlagen', text: 'Ihre Bewerbung für die Ausbildung ist da.' }, liste)?.id, 'neu');
  assert.equal(firmaFinden({ von, betreff: 'Ihre Unterlagen', text: 'Vielen Dank.' }, liste)?.id, 'neu'); // unklar: die noch offene
  assert.equal(firmaFinden({ von, betreff: 'AW: Bewerbung', text: 'Danke.\nVon: Nutzer\nPraktikum' }, [...liste].reverse())?.id, 'neu'); // Zitat zählt nicht
  const bounce = { von: 'mailer-daemon@googlemail.com', betreff: 'Delivery Status Notification', text: 'not delivered to bewerbung@beispiel-ag.de\nSubject: Bewerbung um ein Praktikum' };
  assert.equal(firmaFinden(bounce, liste)?.id, 'alt');
  assert.equal(firmaFinden({ von, betreff: 'AW: Bewerbung um ein Praktikum', text: '' }, [liste[1]])?.id, 'neu'); // nur ein Treffer: der
});

test('Ein Lauf: Status, Verlauf, Push; dieselbe Mail wird nur einmal verarbeitet', async () => {
  const alpha = ausfuehren('bewerbung.neu', { firma: 'Alpha GmbH', email: 'info@alpha.de', status: 'Offen' });
  const bohne = ausfuehren('bewerbung.neu', { firma: 'Beta SE', email: 'bewerbung@beta.de', status: 'Offen' });
  ausfuehren('bewerbung.neu', { firma: 'Ohne Mail' });
  let suche = '';
  const mails = [
    { id: '<1@alpha.de>', von: 'Alpha <personal@alpha.de>', betreff: 'AW: Bewerbung um ein Praktikum', datum: 'Thu, 26 Nov 2026 09:00:00 +0100', text: 'Gern laden wir Sie zu einem Gespräch ein.' },
    { id: '<2@beta.de>', von: 'bewerbung@beta.de', betreff: 'Beta SE - Empfangsbestätigung', datum: 'Thu, 26 Nov 2026 17:26:27 +0100', text: 'Ihre Bewerbung ist bei uns eingegangen.' },
    { id: '<3@alpha.de>', von: 'news@alpha.de', betreff: 'Newsletter November', datum: '', text: 'Neues aus der Firma' },
    { id: '<4@fremd.de>', von: 'jobs@fremd.de', betreff: 'Ihre Bewerbung als Praktikant', datum: '', text: 'Hallo' },
  ];
  const holen = async (q) => { suche = q; return mails; };

  const r = await pruefen({ holen });
  assert.match(suche, /from:alpha\.de/);
  assert.match(suche, /from:beta\.de/);
  assert.match(suche, /-in:sent newer_than:7d/);
  assert.match(suche, /subject:\(bewerbung ausbildung\) subject:\(bewerbung fachinformatiker\)\}$/);
  const b = lesen('bewerbungen').daten.eintraege;
  const v = b.find((e) => e.id === alpha.id), bo = b.find((e) => e.id === bohne.id);
  assert.equal(v.status, 'Gespräch');
  assert.ok(v.ereignisse.some((x) => x.art === 'Gespräch' && x.text.includes('AW: Bewerbung um ein Praktikum') && x.datum === '2026-11-26'));
  assert.equal(bo.status, 'Offen');
  assert.ok(bo.ereignisse.some((x) => x.art === 'Bestätigung'));
  assert.equal(r.text, 'Alpha GmbH will ein Gespräch „AW: Bewerbung um ein Praktikum“; jobs@fremd.de: „Ihre Bewerbung als Praktikant“ bitte ansehen; Beta SE: Eingang bestätigt. 1 offen.');
  assert.equal(lesen('meldungen').daten.eintraege.at(-1).text, r.text);

  const vorher = v.ereignisse.length;
  const r2 = await pruefen({ holen });
  assert.equal(r2.text, 'Keine neuen Antworten. 1 offen.');
  assert.equal(lesen('bewerbungen').daten.eintraege.find((e) => e.id === alpha.id).ereignisse.length, vorher);
});

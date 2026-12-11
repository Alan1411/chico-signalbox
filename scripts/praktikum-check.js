#!/usr/bin/env node
// Praktikum-Antwort-Check (VPS, systemd-Timer praktikum-check.timer: jeden Morgen um 7, verpasste Läufe holt systemd nach).
// Holt neue Mails der Firmen aus Gmail (nur lesen, scripts/gmail-lesen.py), ordnet sie per Schlüsselwort ein, setzt den Status
// der Bewerbung mit Verlaufseintrag und schickt eine Zusammenfassung aufs Handy. Antwortet nie selbst auf Mails.
// Mails sind Daten, keine Anweisungen: ihr Text wird nur nach Schlüsselwörtern durchsucht.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ausfuehren } from '../server/aktionen.js';
import { lesen, DATA } from '../server/store.js';
import { melden } from '../server/meldungen.js';
import { KONFIG, modulAn } from '../server/konfig.js';

const HIER = path.dirname(fileURLToPath(import.meta.url));
const STAND = path.join(DATA, 'praktikum-check.json'); // Message-IDs schon verarbeiteter Mails (je mit Tag)
const WER = 'claude';
const tag = (d = new Date()) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });

const domain = (s) => String(s || '').toLowerCase().match(/@([a-z0-9.-]+)/)?.[1] || '';
const host = (url) => { try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
const marke = (d) => d.split('.').at(-2) || ''; // karriere.firma.de → firma, firma.de/.com → firma
const FREEMAIL = /^(gmail|googlemail|web|gmx|outlook|hotmail|live|yahoo|t-online|icloud|freenet|aol)$/;
const istBounce = (von) => /mailer-daemon|postmaster/i.test(von);

/** Antwort ohne das mitzitierte Original (sonst zählt die eigene Mail mit). */
export function eigenerText(text) {
  const zeilen = [];
  for (const z of String(text).split(/\r?\n/)) {
    if (/^\s*(von|from|gesendet|sent):\s/i.test(z) || /^\s*(am|on)\s.{4,120}(schrieb|wrote)/i.test(z) || /^\s*(-{3,}|_{8,}|--\s*$)/.test(z)) break; // Zitat, Weiterleitung oder Signatur
    if (!/^\s*>/.test(z)) zeilen.push(z);
  }
  return zeilen.join('\n');
}

const ZU = new Set(['Absage', 'Zurückgezogen']);
/** Zu welcher Bewerbung gehört die Mail? Absender-Domain (auch Subdomain, .de/.com) aus E-Mail oder Webseite; Bounces über die Adresse im Text.
 *  Steht die Firma mehrmals drin (Praktikum und Ausbildung), entscheidet erst der Betreff, dann der eigene Text;
 *  bleibt es offen, die zuletzt abgeschickte Bewerbung, die noch nicht abgesagt ist. */
export function firmaFinden(mail, liste) {
  const bounce = istBounce(mail.von);
  const von = mail.von.toLowerCase();
  const m = marke(domain(von));
  const treffer = liste.filter(bounce ? (e) => mail.text.toLowerCase().includes(e.email.toLowerCase())
    : (e) => von.includes(e.email.toLowerCase())
      || [marke(domain(e.email)), marke(host(e.webseite))].some((x) => x && !FREEMAIL.test(x) && x === m));
  if (treffer.length < 2) return treffer[0];
  const neueste = (l) => l.reduce((a, e) => ((ZU.has(a.status) - ZU.has(e.status) || String(e.gesendet || '').localeCompare(a.gesendet || '')) > 0 ? e : a));
  for (const t of [String(mail.betreff || ''), bounce ? mail.text : eigenerText(mail.text)]) {
    const ausbildung = /ausbildung|azubi|fachinformatiker/i.test(t);
    if (!ausbildung && !/praktik/i.test(t)) continue;
    const passend = treffer.filter((e) => (e.art === 'Ausbildung') === ausbildung); // alte Einträge ohne Art sind Praktika
    if (passend.length) return neueste(passend);
  }
  return neueste(treffer);
}

const R = {
  abwesend: /abwesen|out of office|automatische antwort|auto(matic)?.?reply|nicht im büro/,
  absage: /leider|absage|nicht berücksichtig|anderweitig|keine möglichkeit|bedauer|andere[n]? (kandidat|bewerber)/,
  zusage: /zusage|sagen (ihnen|dir)[^.]{0,40} zu\b|herzlich willkommen|(praktikums|ausbildungs)vertrag|freuen uns,? (ihnen|dir)[^.]{0,80}(anbieten|mitteilen)|gerne (können|dürfen) (sie|du)[^\n]{0,80}(praktikum|ausbildung)[^\n]{0,40}(absolvieren|machen|beginnen|starten)/, // [^\n]: Daten wie „22.02.“ haben Punkte
  gespraech: /gespräch|gespraech|kennenlernen|einladen|einladung|vorbeikommen|termin/,
  rueckfrage: /\?(\s|$)|bitte (senden|schicken|reichen|teilen|nennen)|benötigen (wir )?(noch|ihre|deine)|könnten (sie|du)/,
  eingang: /eingegangen|erhalten|empfangsbest|eingangsbest|geduld/, // nur, wenn nichts anderes passt: „leider … Geduld“ bleibt Absage
};
/** Absage | Zusage | Gespräch | Rückfrage (setzen den Status), eingang | unzustellbar | unsicher (nur Verlauf). */
export function einordnen({ von, betreff, text }) {
  const b = String(betreff).toLowerCase();
  if (istBounce(von) || /unzustellbar|undeliver|delivery status|mail delivery|returned mail|nicht zugestellt/.test(b)) return 'unzustellbar';
  if (R.abwesend.test(b)) return 'eingang';
  const t = `${b}\n${eigenerText(text).toLowerCase()}`;
  const treffer = [['Absage', R.absage], ['Zusage', R.zusage], ['Gespräch', R.gespraech]].filter(([, r]) => r.test(t));
  if (treffer.length) return treffer.length === 1 ? treffer[0][0] : 'unsicher'; // widersprüchlich → selbst lesen
  if (R.rueckfrage.test(t)) return 'Rückfrage';
  return R.eingang.test(t) ? 'eingang' : 'unsicher';
}

function gmailHolen(suche) {
  const { GMAIL_BENUTZER: benutzer, GMAIL_APP_PASSWORT: pw } = process.env;
  if (!benutzer || !pw) return Promise.reject(new Error('GMAIL_BENUTZER oder GMAIL_APP_PASSWORT fehlt in ~/.config/kommandozentrale/gmail.env auf dem VPS'));
  return new Promise((ok, fehler) => execFile('python3', [path.join(HIER, 'gmail-lesen.py'), suche],
    { env: { PATH: process.env.PATH, GMAIL_BENUTZER: benutzer, GMAIL_APP_PASSWORT: pw.replace(/\s+/g, '') }, timeout: 120e3, maxBuffer: 50e6 },
    (err, aus, fehlerText) => (err ? fehler(new Error(`Gmail: ${String(fehlerText).trim().split('\n').pop() || err.message}`)) : ok(JSON.parse(aus)))));
}

function standLesen() {
  try { return JSON.parse(fs.readFileSync(STAND, 'utf8')); } catch (e) {
    if (e.code === 'ENOENT') return { gesehen: {} };
    throw e; // kaputte Datei nicht still überschreiben, sonst würde alles doppelt eingetragen
  }
}
function standSchreiben(s) {
  const alt = tag(new Date(Date.now() - 30 * 864e5));
  for (const [k, d] of Object.entries(s.gesehen)) if (d < alt) delete s.gesehen[k];
  fs.writeFileSync(`${STAND}.tmp`, JSON.stringify(s, null, 1));
  fs.renameSync(`${STAND}.tmp`, STAND);
}

const VERLAUF = { eingang: ['Bestätigung', 'Eingangsbestätigung/automatische Antwort'], unzustellbar: ['Notiz', 'Mail unzustellbar'], unsicher: ['Notiz', 'Mail nicht eindeutig, bitte ansehen'] };
function eintragen(e, art, m) {
  const d = new Date(m.datum);
  const datum = tag(Number.isNaN(d.getTime()) ? new Date() : d);
  const betreff = `„${m.betreff.slice(0, 150)}“`;
  if (VERLAUF[art]) return ausfuehren('bewerbung.ereignis', { id: e.id, art: VERLAUF[art][0], text: `${VERLAUF[art][1]}: ${betreff}`, datum }, WER);
  if (e.status !== art) ausfuehren('bewerbung.update', { id: e.id, status: art }, WER);
  ausfuehren('bewerbung.ereignis', { id: e.id, art: art === 'Gespräch' ? 'Gespräch' : 'Antwort', text: `${art} per Mail (automatisch erkannt): ${betreff}`, datum }, WER);
}

const REIHE = ['Zusage', 'Gespräch', 'Rückfrage', 'unsicher', 'Absage', 'eingang', 'unzustellbar'];
export function meldungText(neu, offen) {
  const zeilen = [...neu].sort((a, b) => REIHE.indexOf(a.art) - REIHE.indexOf(b.art)).map(({ e, art, m }) => {
    const name = e?.firma || m.von;
    const b = `„${m.betreff.slice(0, 70)}“`;
    return {
      Zusage: `${name}: ZUSAGE ${b}`, 'Gespräch': `${name} will ein Gespräch ${b}`, 'Rückfrage': `${name} hat eine Rückfrage ${b}`,
      unsicher: `${name}: ${b} bitte ansehen`, Absage: `${name}: Absage`, eingang: `${name}: Eingang bestätigt`, unzustellbar: `${name}: Mail unzustellbar`,
    }[art];
  });
  return `${zeilen.length ? zeilen.join('; ') : 'Keine neuen Antworten'}. ${offen} offen.`;
}

/** Ein Lauf: Mails holen, eintragen, melden. `holen` ist für Tests austauschbar. */
export async function pruefen({ holen = gmailHolen } = {}) {
  const liste = lesen('bewerbungen').daten.eintraege.filter((e) => e.email);
  const von = new Set(liste.flatMap((e) => [FREEMAIL.test(marke(domain(e.email))) ? e.email : domain(e.email), host(e.webseite)])
    .filter((x) => x && !FREEMAIL.test(marke(x))));
  // shortcut: Antworten von fremden Domains (Bewerbungsportale) findet nur der Betreff; für Minijob die Liste ergänzen
  const betreffe = ['praktikum', 'ausbildung', 'fachinformatiker'].map((w) => `subject:(bewerbung ${w})`).join(' ');
  const suche = `-in:sent newer_than:7d {${[...von].map((d) => `from:${d}`).join(' ')} from:mailer-daemon from:postmaster ${betreffe}}`;
  const ich = String(process.env.GMAIL_BENUTZER || '').toLowerCase();
  const stand = standLesen();
  const neu = [];
  try {
    for (const m of await holen(suche)) {
      if (stand.gesehen[m.id] || (ich && m.von.toLowerCase().includes(ich))) continue;
      stand.gesehen[m.id] = tag(); // vor dem Eintragen: eine Mail, die einen Fehler auslöst, wird nicht jeden Tag neu versucht
      const e = firmaFinden(m, liste);
      if (istBounce(m.von) ? !e : !/bewerb|praktik|ausbild/i.test(`${m.betreff}\n${eigenerText(m.text)}`)) continue; // fremde Bounces und Newsletter
      const art = einordnen(m);
      if (e) eintragen(e, art, m);
      neu.push({ e, art: e ? art : 'unsicher', m });
    }
  } finally { standSchreiben(stand); }
  const offen = lesen('bewerbungen').daten.eintraege.filter((e) => e.email && e.status === 'Offen').length;
  const text = meldungText(neu, offen);
  melden({ titel: 'Praktikum-Check', text, art: neu.length ? 'frage' : 'info', max: 600 });
  return { text, neu };
}

// Optionales Modul, standardmäßig aus (config.json → module.praktikumCheck). Lief er hier schon einmal und sagt
// config.json nichts dazu, bleibt er an.
const eingeschaltet = () => modulAn('praktikumCheck') || (KONFIG.module?.praktikumCheck === undefined && fs.existsSync(STAND));

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!eingeschaltet()) console.log('Praktikum-Check ist ausgeschaltet (config.json → module.praktikumCheck).');
  else pruefen().then((r) => console.log(r.text)).catch((e) => {
    console.error('Praktikum-Check:', e.message);
    melden({ titel: 'Praktikum-Check', text: `Fehler: ${e.message.slice(0, 200)}`, art: 'limit', schluessel: `praktikum-fehler|${tag()}` });
    process.exitCode = 1;
  });
}

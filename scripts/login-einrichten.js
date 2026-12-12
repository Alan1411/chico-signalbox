#!/usr/bin/env node
// Passwort und 2FA (Authenticator-App) für den Internet-Betrieb festlegen. Selbst im Terminal starten:
//   node scripts/login-einrichten.js
// Danach sind alle Browser- und App-Anmeldungen abgemeldet, API-Schlüssel bleiben gültig.
import crypto from 'node:crypto';
import readline from 'node:readline';
import { zugangLesen, zugangAendern, passwortHash, base32, totpPruefen } from '../server/login.js';
import { NAME } from '../server/konfig.js';

function frage(text, versteckt = false) {
  return new Promise((ok) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (versteckt) rl._writeToOutput = (s) => { if (s.includes(text)) process.stdout.write(s); };
    rl.question(text, (a) => { rl.close(); if (versteckt) process.stdout.write('\n'); ok(a); });
  });
}

if (zugangLesen().passwort) console.log('Es gibt schon einen Login. Er wird jetzt ersetzt.\n');

let pw;
for (;;) {
  pw = await frage('Neues Passwort (mind. 12 Zeichen): ', true);
  if (pw.length < 12) { console.log('Zu kurz.'); continue; }
  if ((await frage('Passwort wiederholen: ', true)) !== pw) { console.log('Stimmt nicht überein.'); continue; }
  break;
}

const geheimnis = base32(crypto.randomBytes(20));
console.log(`
2FA einrichten: In der Authenticator-App (z. B. iPhone: Passwörter-App → Bestätigungscode einrichten,
oder Google Authenticator) einen neuen Eintrag mit diesem Schlüssel anlegen:

    ${geheimnis.match(/.{1,4}/g).join(' ')}

Oder diesen Link öffnen: otpauth://totp/Chico%20Signalbox:${encodeURIComponent(NAME)}?secret=${geheimnis}&issuer=Chico%20Signalbox
`);
for (;;) {
  const code = await frage('6-stelligen Code aus der App eingeben: ');
  if (totpPruefen(geheimnis, code) !== null) break;
  console.log('Code passt nicht, bitte noch einmal (Uhrzeit am Handy prüfen).');
}

const hash = passwortHash(pw);
// erst jetzt (nach allen Eingaben) unter der Sperre lesen und schreiben
zugangAendern((z) => {
  z.version = 1;
  z.passwort = hash;
  z.totp = { geheimnis, letzterSchritt: -1 };
  z.sitzungen = (z.sitzungen || []).filter((s) => s.art === 'schluessel');
});
console.log('\nFertig. Login eingerichtet, alle Browser- und App-Anmeldungen abgemeldet.');

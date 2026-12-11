// Lokaler Testserver für die Windows-App (nur für Entwicklung): eigener Datenordner mit Wegwerf-Zugang, Beispieldaten,
// schon entsperrter App-Sitzung. Danach gegen diesen Server testen (siehe foto.ps1):
//   node windows-app/dev/testserver.mjs <ordner> [port]       läuft, bis man ihn beendet
// App-Token: apptoken-test, Passwort: test-passwort (das 2FA-Geheimnis steht in <ordner>/totp-geheimnis.txt).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { base32, passwortHash, totp } = await import(pathToFileURL(path.join(ROOT, 'server', 'login.js')).href);
const dir = path.resolve(process.argv[2] || 'kz-app-test');
const port = process.argv[3] || '4399';
fs.mkdirSync(dir, { recursive: true });
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const vor = (min) => new Date(Date.now() - min * 60000).toISOString();
const schreibe = (n, o) => fs.writeFileSync(path.join(dir, `${n}.json`), JSON.stringify({ version: 1, ...o }, null, 2));

const geheimnis = base32(crypto.randomBytes(20));
fs.writeFileSync(path.join(dir, 'zugang.json'), JSON.stringify({ version: 1, passwort: passwortHash('test-passwort'), totp: { geheimnis, letzterSchritt: -1 }, sitzungen: [
  { id: 's-app', art: 'app', name: 'Windows-App (Test)', hash: sha('apptoken-test'), erstellt: vor(5), zuletzt: vor(1), ablauf: null }] }));
fs.writeFileSync(path.join(dir, 'totp-geheimnis.txt'), geheimnis);

const aufgabe = (i, text, fertig, wer, faellig) => ({ id: `a-${i}`, text, fertig, erledigt: fertig ? vor(100 + i * 1500) : null, faellig: faellig || null, wer: wer || null, erstellt: vor(900), aktualisiert: vor(60) });
const projekt = (id, name, status, prio, fortschritt, naechster, aufgaben = [], extra = {}) => ({ id, name, beschreibung: '', status, prioritaet: prio, fortschritt, naechster, tags: [], ordner: null, obsidian: null, archiviert: false, erstellt: vor(60 * 24 * 40), aktualisiert: vor(60), notizen: '', aufgaben, ...extra });
schreibe('projekte', { projekte: [
  projekt('kommandozentrale-2', 'Kommandozentrale 2', 'läuft', 'hoch', 72, 'Windows-App: Terminal', [aufgabe(1, 'Update-Server bauen', true, 'claude'), aufgabe(2, 'Seiten portieren', false, 'claude', '2026-12-01'), aufgabe(3, 'Terminal', false, 'codex', '2026-11-20')], { tags: ['tool', 'rust'], ordner: 'C:\\Users\\Name\\Documents\\GitHub\\kommandozentrale-v2', notizen: '# Stand\nWindows-App in Rust.' }),
  projekt('portfolio', 'Portfolio-Webseite', 'pausiert', 'mittel', 45, 'Startseite fertigstellen', [aufgabe(5, 'Hero-Szene', true, 'codex'), aufgabe(6, 'Kontaktformular', false)], { tags: ['web'] }),
  projekt('halterung', '3D-Druck-Halterung', 'fertig', 'niedrig', 100, '', [aufgabe(8, 'Druck', true, 'ich')]),
  projekt('spieleserver', 'Spieleserver', 'wartet', 'mittel', 20, 'Auf eine Entscheidung warten'),
  projekt('idee-bot', 'Discord-Bot Idee', 'idee', 'niedrig', 0, ''),
] });
schreibe('eingang', { eintraege: [
  { id: 'e-1', text: 'Remote Desktop mit Passwort und 2FA absichern', erstellt: vor(40), wer: 'ich', art: 'aufgabe', wichtigkeit: 'hoch', projekt: 'kommandozentrale-2', status: 'neu', anhaenge: [], ergebnis: null, ergebnisProjekt: null, bearbeitet: null },
  { id: 'e-2', text: 'Idee: Zwischenablage durchsuchbar', erstellt: vor(300), wer: 'ich', art: 'idee', wichtigkeit: 'mittel', projekt: null, status: 'gelesen', anhaenge: [], ergebnis: null, ergebnisProjekt: null, bearbeitet: vor(290) },
  { id: 'e-4', text: 'Fotos vom Wochenende ansehen (Originale)', erstellt: vor(20), wer: 'ich', art: 'aufgabe', wichtigkeit: 'mittel', projekt: null, status: 'neu', anhaenge: ['anhaenge/datei-1a2b3c-IMG_4711.HEIC', 'anhaenge/datei-4d5e6f-Urlaubsvideo 4K.mov'], ergebnis: null, ergebnisProjekt: null, bearbeitet: null },
  { id: 'e-3', text: 'Tab für Anmeldedaten', erstellt: vor(60 * 30), wer: 'ich', art: 'aufgabe', wichtigkeit: 'mittel', projekt: 'kommandozentrale-2', status: 'erledigt', anhaenge: [], ergebnis: 'Gebaut und verschlüsselt', ergebnisProjekt: 'kommandozentrale-2', bearbeitet: vor(60 * 29) },
] });
const verl = [['claude', 'Status → läuft', 'kommandozentrale-2', 'projekt', 2, { status: 'läuft' }], ['ich', 'Neu im Eingang: Remote Desktop …', 'kommandozentrale-2', 'eingang', 40], ['codex', 'Erledigt: Hero-Szene', 'portfolio', 'aufgabe', 120],
  ['claude', 'Fortschritt → 30 %', 'kommandozentrale-2', 'projekt', 60 * 24 * 12, { fortschritt: 30 }], ['claude', 'Fortschritt → 55 %', 'kommandozentrale-2', 'projekt', 60 * 24 * 6, { fortschritt: 55 }],
  ['claude', 'Fortschritt → 72 %', 'kommandozentrale-2', 'projekt', 150, { fortschritt: 72 }], ['codex', 'Fortschritt → 20 %', 'spieleserver', 'projekt', 60 * 24 * 9, { fortschritt: 20 }]];
schreibe('verlauf', { eintraege: verl.map(([wer, text, projekt, art, min, daten], i) => ({ id: `v-${i}`, zeit: vor(min), wer, text, projekt, art, daten })) });
schreibe('zwischenablage', { eintraege: ['git status --short', 'https://kz.example.com', 'Ein längerer kopierter Text.'].map((t, i) => ({ id: `z-${i}`, art: t.startsWith('http') ? 'link' : 'text', inhalt: t, bild: null, app: 'Code.exe', erstellt: vor(10 + i), zuletzt: vor(10 + i), anzahl: 1 + i, gepinnt: i === 0 })) });
schreibe('ablage', { ordner: ['Prompts', 'Befehle'], eintraege: [{ id: 's-1', titel: 'Git-Log hübsch', art: 'befehl', inhalt: 'git log --oneline --graph --decorate', sprache: 'bash', ordner: 'Befehle', tags: ['git'], erstellt: vor(500), aktualisiert: vor(500) }] });
// Bewerbungen mit Terminen und Fristen relativ zu heute, damit „Jetzt dran“ immer etwas zeigt (alles erfunden)
const tag = (t) => { const d = new Date(Date.now() + t * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const bew = (nr, firma, status, extra = {}) => ({ id: `b-${nr}`, nr, firma, bereich: 'IT', ansprechpartner: '', strasse: '', ort: '12345 Beispielstadt', email: '', gesendet: tag(-20), status, notiz: '', art: 'Praktikum', zeitraum: '', telefon: '', webseite: '', antwort: '', termin: '', nachfassen: '', favorit: false, reiter: { 1: 'r-bbs1', 2: 'r-bbs1', 3: 'r-bbs1', 4: 'r-bbs2', 5: 'r-bbs2', 6: 'r-ausbildung' }[nr] || '', ereignisse: [], erstellt: vor(60 * 24 * 20), aktualisiert: vor(60), ...extra });
schreibe('bewerbungen', { eintraege: [
  bew(1, 'Beispiel GmbH', 'Offen', { ansprechpartner: 'Frau Anna Muster', email: 'jobs@beispiel.example', gesendet: tag(-30), notiz: 'Nachfassen', ereignisse: [{ id: 'x-1', datum: tag(-29), art: 'Bestätigung', text: 'Eingangsbestätigung per Mail' }] }),
  bew(2, 'Muster Werkstatt', 'Gespräch', { ansprechpartner: 'Herr Max Meister', email: 'info@werkstatt.example', telefon: '0123 456789', webseite: 'https://werkstatt.example/praktikum', strasse: 'Werkstattstraße 1', gesendet: tag(-12), antwort: tag(-8), termin: `${tag(3)}T10:00`, favorit: true, art: 'Praktikum', zeitraum: '22.02.–05.03.2027', ereignisse: [{ id: 'x-2', datum: tag(-8), art: 'Status', text: 'Offen → Gespräch' }, { id: 'x-3', datum: tag(-12), art: 'Gesendet', text: 'Bewerbung abgeschickt' }] }),
  bew(3, 'Probe AG', 'Gespräch', { termin: `${tag(-5)}T09:00`, antwort: tag(-9), gesendet: tag(-14) }),
  bew(4, 'Nachfass KG', 'Offen', { gesendet: tag(-16), nachfassen: tag(-1), email: 'hr@nachfass.example', ansprechpartner: 'Herr Paul Probe' }),
  bew(5, 'Absage Systemhaus', 'Absage', { gesendet: tag(-25), antwort: tag(-20), notiz: 'Kein Platz im Zeitraum' }),
  bew(6, 'Plan Bank', 'Geplant', { gesendet: '', art: 'Ausbildung', webseite: 'https://bank.example/karriere' }),
  bew(7, 'Frisch eingereicht', 'Offen', { gesendet: tag(-2) }),
] });
// Fristen & Abos relativ zu heute (alles erfunden)
const frist = (nr, name, tage, extra = {}) => ({ id: `f-${nr}`, name, art: '', datum: tag(tage), betrag: null, monate: 0, erinnerung: null, notiz: '', fertig: false, erledigt: null, erstellt: vor(60 * 24 * 10), aktualisiert: vor(60), ...extra });
schreibe('fristen', { eintraege: [
  frist(1, 'TÜV Roller', -3, { art: 'Fahrzeug', notiz: 'HU-Plakette läuft ab' }),
  frist(2, 'Praktikumsbericht abgeben', 2, { art: 'Termin' }),
  frist(3, 'Streaming-Abo', 5, { art: 'Abo', betrag: 4.99, monate: 24 }),
  frist(4, 'Musik-Abo', 12, { art: 'Abo', betrag: 9.99, monate: 1 }),
  frist(5, 'Domain Beispiel', 80, { art: 'Server & Domain', betrag: 12, monate: 12 }),
  frist(6, 'Altes erledigt', -20, { art: 'Sonstiges', fertig: true, erledigt: tag(-18) }),
] });

const nachricht = (wer, text, min) => ({ wer, text, zeit: vor(min) });
const besuch = (min, ip, land, ort, lat, lon, seite, pfad, system) => ({ zeit: vor(min), seite, pfad, ip, land, ort, region: '', lat, lon, anbieter: 'Beispiel-Anbieter', geraet: system === 'iOS' ? 'Handy' : 'Computer', system, browser: system === 'iOS' ? 'Safari' : 'Chrome', version: '140', systemVersion: '', bot: false, sprache: 'de-DE', sprachen: 'de-DE,de;q=0.9', von: 'www.google.com', protokoll: 'HTTP/2.0', signale: '', agent: 'Mozilla/5.0 (Test)' });
schreibe('besucher', { eintraege: [
  besuch(900, '203.0.113.20', 'US', 'New York', 40.71, -74.0, 'example.com', '/', 'Windows'),
  besuch(300, '203.0.113.21', 'AT', 'Wien', 48.21, 16.37, 'example.com', '/tools/', 'Windows'),
  besuch(2, '203.0.113.22', 'DE', 'Hannover', 52.27, 8.05, 'example.com', '/', 'iOS'),
  besuch(1, '203.0.113.22', 'DE', 'Hannover', 52.27, 8.05, 'example.com', '/tools/', 'iOS'),
] });
schreibe('angriffe', { eintraege: [
  { id: 'a-1', art: 'code', ip: '203.0.113.7', zeit: vor(2), zuletzt: vor(2), n: 1, detail: 'Login · Mozilla/5.0 (Test)' },
  { id: 'a-2', art: 'verzeichnis', ip: '198.51.100.23', zeit: vor(5), zuletzt: vor(4), n: 340, detail: '12+ unbekannte Pfade in einer Minute · /admin · gobuster/3.6' },
] });
schreibe('chats', { eintraege: [
  { id: 'c-2', titel: 'Wie voll ist meine Festplatte C:?', sitzung: null, status: 'läuft', nachrichten: [nachricht('ich', 'Wie voll ist meine Festplatte C:?', 1)], erstellt: vor(1), aktualisiert: vor(1) },
  { id: 'c-1', titel: 'Fasse mir die offenen Aufgaben der Kommandozentrale zusammen', sitzung: '5c431d19-ea49-4ef3-b7a0-d19102376ebd', status: 'fertig', nachrichten: [
    nachricht('ich', 'Fasse mir die offenen Aufgaben der Kommandozentrale zusammen', 30), nachricht('claude', 'Offen sind zwei Aufgaben: Seiten portieren (fällig 01.12.) und Terminal (überfällig).', 29),
    nachricht('ich', 'Was davon ist am dringendsten?', 20), nachricht('claude', 'Das Terminal, es ist seit dem 20.11. überfällig.', 19)], erstellt: vor(30), aktualisiert: vor(19) },
] });
const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'],
  env: { ...process.env, KZ_PORT: port, KZ_HOST: 'kz.test', KZ_KEIN_SCAN: '1', KZ_DATA: dir, KZ_CACHE: path.join(dir, 'c.json'), KZ_APP_UPDATES: path.join(dir, 'updates') } });
process.on('exit', () => server.kill());
await new Promise((ok) => server.stdout.on('data', (c) => { process.stdout.write(c); if (/läuft auf/.test(String(c))) ok(); }));
const post = (p, b) => fetch(`http://127.0.0.1:${port}${p}`, { method: 'POST', headers: { authorization: 'Bearer apptoken-test', 'content-type': 'application/json' }, body: JSON.stringify(b) });
// Die Test-Sitzung ist eine App-Sitzung und wird dauerhaft entsperrt (wie die Windows-App nach dem Entsperren).
// KZ_TEST_GESPERRT=1 lässt sie gesperrt, um das Entsperren-Formular zu fotografieren.
if (!process.env.KZ_TEST_GESPERRT) {
  await post('/api/entsperren', { passwort: 'test-passwort', code: totp(geheimnis, Math.floor(Date.now() / 30000)), dauerhaft: true });
  await post('/api/anmeldedaten/speichern', { dienst: 'GitHub', url: 'https://github.com', benutzer: 'ich-test', passwort: 'geheim-123', notiz: '' });
}
console.log(`Testserver bereit auf http://127.0.0.1:${port}  (Token apptoken-test, Sitzung ${process.env.KZ_TEST_GESPERRT ? 'gesperrt' : 'dauerhaft entsperrt'})`);
setInterval(() => {}, 1 << 30);

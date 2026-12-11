#!/usr/bin/env node
// Einrichtung der Kommandozentrale / Setup.
//   node setup.js [--modus lokal|domain] [--sprache de|en]
// Mehrfach ausführbar: vorhandene Antworten sind die Vorgabe, Daten und Login werden nie ungefragt ersetzt.
// Installiert und ändert außerhalb dieses Ordners nichts, ohne vorher zu fragen.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import dns from 'node:dns/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };

if (Number(process.versions.node.split('.')[0]) < 22 || (process.versions.node.startsWith('22.') && Number(process.versions.node.split('.')[1]) < 5)) {
  console.error(`Node.js ${process.versions.node} ist zu alt / too old: 22.5+ (https://nodejs.org)`);
  process.exit(1);
}
const { MODULE, KONFIG, KONFIG_DATEI, modulAn, pfad } = await import('./server/konfig.js');

// ---------- Fragen ----------
const TTY = !!process.stdin.isTTY;
let stumm = false;
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: TTY });
const schreibe = rl._writeToOutput?.bind(rl);
if (schreibe) rl._writeToOutput = (s) => { if (!stumm) schreibe(s); }; // Passwort nicht anzeigen
// Zeilen puffern, damit auch Antworten aus einer Pipe ankommen
const zeilen = [], wartende = [];
let ende = false;
rl.on('line', (z) => (wartende.length ? wartende.shift()(z) : zeilen.push(z)));
rl.on('close', () => { ende = true; for (const w of wartende.splice(0)) w(null); });
const zeile = () => (zeilen.length ? Promise.resolve(zeilen.shift()) : ende ? Promise.resolve(null) : new Promise((ok) => wartende.push(ok)));

let EN = false;
const T = (de, en) => (EN ? en : de);
const sag = (de, en = de) => console.log(T(de, en));

async function frage(text, vorgabe = '') {
  process.stdout.write(`${text}${vorgabe ? ` [${vorgabe}]` : ''}: `);
  const z = await zeile();
  if (!TTY) process.stdout.write('\n');
  return (z ?? '').trim() || vorgabe;
}
async function jaNein(text, vorgabe = false) {
  const a = (await frage(`${text} (${vorgabe ? T('J/n', 'Y/n') : T('j/N', 'y/N')})`)).toLowerCase();
  return a ? /^(j|y)/.test(a) : vorgabe;
}
async function geheim(text) {
  process.stdout.write(`${text}: `);
  stumm = true;
  const z = await zeile();
  stumm = false;
  process.stdout.write('\n');
  if (z === null) abbruch(T('Eingabe beendet, nichts gespeichert.', 'Input ended, nothing saved.'));
  return z;
}
function abbruch(text) { console.error(`\n${text}`); process.exit(1); }

// ---------- Voraussetzungen ----------
const vorhanden = (befehl, args = ['--version']) => !spawnSync(befehl, args, { stdio: 'ignore' }).error;
function pruefe(liste) {
  for (const [befehl, wozu, wie] of liste) {
    if (vorhanden(befehl)) console.log(`  ✓ ${befehl}`);
    else console.log(`  ✗ ${befehl} ${T('fehlt', 'is missing')}: ${wozu}. ${T('Installieren', 'Install')}: ${wie}`);
  }
}
/** Befehl zeigen und nur nach einem Ja ausführen. */
async function ausfuehrenWennJa(text, befehl) {
  console.log(`\n  ${befehl.join(' ')}`);
  if (!(await jaNein(text, false))) return false;
  const r = spawnSync(befehl[0], befehl.slice(1), { stdio: 'inherit' });
  if (r.status !== 0) sag('  Das hat nicht geklappt (siehe oben).', '  That did not work (see above).');
  return r.status === 0;
}

// ---------- Ablauf ----------
const alt = { ...KONFIG };
EN = (arg('sprache') || alt.sprache || (await frage('Sprache / Language (de/en)', 'de'))).toLowerCase().startsWith('en');
sag('\nKommandozentrale einrichten\n', '\nSet up Kommandozentrale\n');
console.log(`  ✓ Node.js ${process.versions.node}`);
pruefe([['git', T('für Updates und Projekt-Infos', 'for updates and project info'), 'https://git-scm.com']]);

let modus = arg('modus') || '';
if (!['lokal', 'domain'].includes(modus)) {
  sag('\n1) Lokal: nur auf diesem Rechner (http://localhost)\n2) Mit eigener Domain: auf einem Linux-Server, per HTTPS erreichbar',
    '\n1) Local: this computer only (http://localhost)\n2) With your own domain: on a Linux server, reachable via HTTPS');
  const a = (await frage(T('Lokal oder Domain? (1/2)', 'Local or domain? (1/2)'), alt.modus === 'domain' ? '2' : '1')).toLowerCase();
  modus = a === '2' || a.startsWith('d') ? 'domain' : 'lokal';
}
const domainModus = modus === 'domain';
if (domainModus) {
  sag('\nFür den Betrieb mit Domain:', '\nFor domain mode:');
  if (process.platform !== 'linux') sag('  ✗ Das braucht einen Linux-Server. Hier wird nur die Konfiguration angelegt.', '  ✗ This needs a Linux server. Only the configuration is written here.');
  pruefe([
    ['caddy', T('HTTPS vor dem Server', 'HTTPS in front of the server'), 'sudo apt-get install caddy'],
    ['systemctl', T('Dienst, der den Server startet', 'service that starts the server'), T('Linux mit systemd', 'Linux with systemd')],
    ['python3', T('Server-Terminal', 'server terminal'), 'sudo apt-get install python3'],
    ['bsdtar', T('Sicherungen als zip', 'zip backups'), 'sudo apt-get install libarchive-tools'],
  ]);
}

const DATA = process.env.KZ_DATA ? path.resolve(process.env.KZ_DATA) : path.join(ROOT, 'data');
const bestehend = fs.existsSync(path.join(DATA, 'projekte.json')) || fs.existsSync(path.join(DATA, 'zugang.json'));
const k = { ...alt, modus, sprache: EN ? 'en' : 'de' };

console.log('');
k.name = await frage(T('Dein Name', 'Your name'), alt.name || T('Ich', 'Me'));
const vorschlag = (...teile) => (fs.existsSync(path.join(os.homedir(), ...teile)) ? `~/${teile.join('/')}` : '');
const projektordner = await frage(T('Ordner mit deinen Projekten (mehrere mit ; trennen, leer = keiner)', 'Folders with your projects (separate with ;, empty = none)'),
  alt.pfade?.projektordner?.join(';') || vorschlag('Documents', 'GitHub'));
const vault = await frage(T('Obsidian-Vault (leer = keiner)', 'Obsidian vault (empty = none)'), alt.pfade?.obsidianVault || vorschlag('Documents', 'Obsidian Vault'));
k.pfade = { projektordner: projektordner.split(';').map((s) => s.trim()).filter(Boolean), obsidianVault: vault };
k.port = Number(await frage(T('Port', 'Port'), String(alt.port || 4321)));
if (!(k.port >= 1024 && k.port <= 65535)) abbruch(T('Der Port muss zwischen 1024 und 65535 liegen.', 'The port must be between 1024 and 65535.'));

// ---------- Module ----------
sag('\nModule (Kern ist immer dabei: Übersicht, Projekte, Eingang, Einstellungen)', '\nModules (core is always on: overview, projects, inbox, settings)');
const NEU_AN = ['laeufe', 'tokens', 'statistik', 'fristen'];
k.module = { ...alt.module };
for (const [id, m] of Object.entries(MODULE)) {
  if (m.server && !domainModus) continue; // im lokalen Modus ausgeblendet, eine frühere Wahl bleibt gespeichert
  const vorgabe = alt.module?.[id] ?? (bestehend ? modulAn(id, { module: {} }) : NEU_AN.includes(id));
  k.module[id] = await jaNein(`  ${m.name[EN ? 1 : 0]}?`, vorgabe);
}
if (k.module.chats && !alt.module?.chats) sag('  Achtung: Chats lassen Claude auf diesem PC ohne Rückfragen arbeiten.', '  Warning: chats let Claude work on this PC without asking.');
if (['chats', 'terminal', 'rdp'].some((id) => k.module[id] && (domainModus || id === 'chats'))) {
  sag('  Chats, Terminal und Remote-Desktop sind zusätzlich gesperrt, bis du sie unter Einstellungen → Sicherheit einschaltest.',
    '  Chats, terminal and remote desktop stay locked until you switch them on under Settings → Security.');
}
if (k.module.driveSicherung) {
  k.sicherung = {
    ziel: await frage(T('  Sicherungsziel (Ordner auf anderem Laufwerk)', '  Backup target (folder on another drive)'), alt.sicherung?.ziel || ''),
    ordner: (await frage(T('  Welche Ordner sichern? (; getrennt)', '  Which folders? (; separated)'), (alt.sicherung?.ordner || k.pfade.projektordner).join(';'))).split(';').filter(Boolean),
    vault: k.pfade.obsidianVault,
  };
  sag('  Die Sicherung läuft in der PC-Brücke unter Windows (scripts/bruecke.js).', '  The backup runs in the PC bridge on Windows (scripts/bruecke.js).');
}

// ---------- Domain ----------
let email = '';
if (domainModus) {
  console.log('');
  k.domain = (await frage(T('Domain (z. B. kz.example.com)', 'Domain (e.g. kz.example.com)'), alt.domain || '')).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(k.domain)) abbruch(T('Das ist keine gültige Domain.', 'That is not a valid domain.'));
  email = await frage(T('E-Mail für das HTTPS-Zertifikat (Let’s Encrypt)', 'E-mail for the HTTPS certificate (Let’s Encrypt)'), alt.email || '');
  if (!/^[^\s@{}]+@[^\s@{}]+\.[^\s@{}]+$/.test(email)) abbruch(T('Bitte eine gültige E-Mail angeben.', 'Please enter a valid e-mail.'));
  k.email = email;
  const eigene = Object.values(os.networkInterfaces()).flat().filter((i) => !i.internal).map((i) => i.address);
  try {
    const ips = (await dns.lookup(k.domain, { all: true })).map((a) => a.address);
    if (ips.some((ip) => eigene.includes(ip))) sag(`  ✓ DNS: ${k.domain} zeigt auf diesen Server (${ips.join(', ')})`, `  ✓ DNS: ${k.domain} points to this server (${ips.join(', ')})`);
    else sag(`  ! DNS: ${k.domain} zeigt auf ${ips.join(', ')}, dieser Rechner hat ${eigene.join(', ')}. Hinter einem Router (NAT) ist das normal, sonst den A-Eintrag korrigieren.`,
      `  ! DNS: ${k.domain} points to ${ips.join(', ')}, this machine has ${eigene.join(', ')}. Behind a router (NAT) that is normal, otherwise fix the A record.`);
  } catch {
    sag(`  ✗ DNS: ${k.domain} lässt sich nicht auflösen. Beim Domain-Anbieter einen A-Eintrag auf diesen Server anlegen.`, `  ✗ DNS: cannot resolve ${k.domain}. Create an A record pointing to this server.`);
  }
}

fs.writeFileSync(KONFIG_DATEI, JSON.stringify(k, null, 2) + '\n', { mode: 0o600 });
sag(`\n✓ Gespeichert: ${KONFIG_DATEI}`, `\n✓ Saved: ${KONFIG_DATEI}`);

// ---------- Leere Daten (nur was fehlt) ----------
const { STANDARD, DATEIEN } = await import('./server/store.js');
fs.mkdirSync(DATA, { recursive: true });
let angelegt = 0;
for (const name of DATEIEN) {
  const datei = path.join(DATA, `${name}.json`);
  if (fs.existsSync(datei)) continue;
  const inhalt = structuredClone(STANDARD[name]);
  if (name === 'einstellungen') {
    inhalt.pfade.projektordner = k.pfade.projektordner.map(pfad);
    inhalt.pfade.obsidianVault = k.pfade.obsidianVault ? pfad(k.pfade.obsidianVault) : '';
    inhalt.zwischenablage.aktiv = !!k.module.zwischenablage;
    inhalt.sprache = k.sprache;
  }
  fs.writeFileSync(datei, JSON.stringify(inhalt, null, 2) + '\n', { flag: 'wx' });
  angelegt++;
}
sag(`✓ Daten in ${DATA} (${angelegt} neue Dateien, vorhandene unverändert)`, `✓ Data in ${DATA} (${angelegt} new files, existing ones untouched)`);

// ---------- Benutzer ----------
const { zugangLesen, zugangAendern, sitzungAnlegen, passwortHash, base32, totp, totpPruefen } = await import('./server/login.js');
await import('./vendor/qr.js'); // legt globalThis.KzQR an

function qrZeigen(text) {
  const q = globalThis.KzQR.encode(text);
  const dunkel = (x, y) => x >= 0 && y >= 0 && x < q.size && y < q.size && q.get(x, y);
  // helle Felder als Blockzeichen: lesbar auf dunklem Terminal-Hintergrund, zwei Zeilen je Textzeile
  for (let y = -2; y < q.size + 2; y += 2) {
    let z = '  ';
    for (let x = -2; x < q.size + 2; x++) z += [' ', '▄', '▀', '█'][(dunkel(x, y) ? 0 : 2) + (dunkel(x, y + 1) ? 0 : 1)];
    console.log(z);
  }
}
async function zweiFaktor() {
  const geheimnis = base32(crypto.randomBytes(20));
  const link = `otpauth://totp/Kommandozentrale:${encodeURIComponent(k.name)}?secret=${geheimnis}&issuer=Kommandozentrale`;
  sag('\nMit der Authenticator-App scannen:', '\nScan with your authenticator app:');
  qrZeigen(link);
  console.log(`  ${T('oder Schlüssel eintippen', 'or type the key')}: ${geheimnis.match(/.{1,4}/g).join(' ')}`);
  for (;;) {
    const code = await geheim(T('6-stelliger Code aus der App', '6-digit code from the app'));
    // KZ_SETUP_TEST: nur für den Installationstest, der keinen Authenticator hat
    if (totpPruefen(geheimnis, code) !== null || (process.env.KZ_SETUP_TEST && code === 'test')) return { geheimnis, letzterSchritt: -1 };
    sag('Code passt nicht (Uhrzeit am Handy prüfen).', 'Code does not match (check the phone clock).');
  }
}

console.log('');
const z = zugangLesen();
const behalten = z.passwort && (await jaNein(T('Es gibt schon einen Login. Behalten?', 'A login exists already. Keep it?'), true));
let passwort = z.passwort, zwei = z.totp;
if (!behalten) {
  for (;;) {
    const a = await geheim(T('Neues Passwort (mind. 12 Zeichen)', 'New password (at least 12 characters)'));
    if (a.length < 12) { sag('Zu kurz.', 'Too short.'); continue; }
    if ((await geheim(T('Passwort wiederholen', 'Repeat password'))) !== a) { sag('Stimmt nicht überein.', 'Does not match.'); continue; }
    passwort = passwortHash(a);
    break;
  }
  zwei = null;
}
if (!zwei) {
  if (domainModus) { sag('2FA ist mit eigener Domain Pflicht.', '2FA is required with your own domain.'); zwei = await zweiFaktor(); }
  else if (await jaNein(T('2FA einrichten? (lokal freiwillig)', 'Set up 2FA? (optional locally)'), false)) zwei = await zweiFaktor();
}
if (!behalten || zwei !== z.totp) {
  zugangAendern((x) => {
    x.version = 1; x.passwort = passwort; x.totp = zwei;
    x.sitzungen = (x.sitzungen || []).filter((s) => s.art === 'schluessel'); // Browser und Apps neu anmelden
  });
  sag('✓ Login gespeichert', '✓ Login saved');
}
if (await jaNein(T('\nNeuen Schlüssel für die PC-Brücke erzeugen? (damit dein Windows-PC mit dem Server spricht)', '\nCreate a new key for the PC bridge? (lets your Windows PC talk to the server)'), false)) {
  const schluessel = zugangAendern((x) => sitzungAnlegen(x, { name: 'PC-Brücke', art: 'schluessel' }));
  sag(`\nNur jetzt sichtbar. Am PC im Projektordner in die Datei .env eintragen:\n\n  KZ_SERVER=${domainModus ? 'https://' + k.domain : 'http://localhost:' + k.port}\n  KZ_SCHLUESSEL=${schluessel}\n`,
    `\nShown only once. On your PC, put this into the .env file in the project folder:\n\n  KZ_SERVER=${domainModus ? 'https://' + k.domain : 'http://localhost:' + k.port}\n  KZ_SCHLUESSEL=${schluessel}\n`);
}

// ---------- Starten ----------
const node = process.execPath;
function dienstSchreiben() {
  const ordner = path.join(os.homedir(), '.config', 'systemd', 'user');
  fs.mkdirSync(ordner, { recursive: true });
  fs.writeFileSync(path.join(ordner, 'kommandozentrale.service'),
    `[Unit]\nDescription=Kommandozentrale\nAfter=network-online.target\n\n[Service]\nWorkingDirectory=${ROOT}\nEnvironmentFile=-${ROOT}/.env\nExecStart="${node}" server/index.js\nRestart=always\nRestartSec=5\n\n[Install]\nWantedBy=default.target\n`);
}
async function dienst() {
  dienstSchreiben();
  if (await ausfuehrenWennJa(T('Dienst jetzt einschalten und (neu) starten?', 'Enable and (re)start the service now?'),
    ['sh', '-c', 'systemctl --user daemon-reload && systemctl --user enable kommandozentrale && systemctl --user restart kommandozentrale'])) {
    await ausfuehrenWennJa(T('Dienst auch ohne Anmeldung laufen lassen?', 'Keep the service running when you are logged out?'), ['loginctl', 'enable-linger', os.userInfo().username]);
    return true;
  }
  return false;
}

// Firewall (ufw): nur SSH, 80 und 443 von außen. Der SSH-Port kommt aus der laufenden Sitzung bzw. sshd_config, damit man sich nicht aussperrt.
function sshPorts() {
  const ports = new Set();
  const verbindung = (process.env.SSH_CONNECTION || '').split(' ')[3];
  if (/^\d+$/.test(verbindung || '')) ports.add(verbindung);
  for (const datei of ['/etc/ssh/sshd_config', ...(fs.existsSync('/etc/ssh/sshd_config.d') ? fs.readdirSync('/etc/ssh/sshd_config.d').map((f) => `/etc/ssh/sshd_config.d/${f}`) : [])]) {
    try { for (const m of fs.readFileSync(datei, 'utf8').matchAll(/^\s*Port\s+(\d+)/gm)) ports.add(m[1]); } catch { /* keine Leseerlaubnis */ }
  }
  return [...ports].length ? [...ports] : ['22'];
}
async function firewall() {
  const regeln = [...sshPorts().map((p) => `sudo ufw allow ${p}/tcp`), 'sudo ufw allow 80,443/tcp', 'sudo ufw --force enable'];
  sag('\nFirewall: von außen nur SSH, 80 und 443 offen lassen. Die App selbst hört nur auf 127.0.0.1.', '\nFirewall: only leave SSH, 80 and 443 open. The app itself listens on 127.0.0.1 only.');
  if (process.platform !== 'linux') { sag('  (Nur unter Linux, hier nichts zu tun.)', '  (Linux only, nothing to do here.)'); return; }
  if (!vorhanden('ufw')) {
    sag('  ufw ist nicht installiert.', '  ufw is not installed.');
    if (!(await ausfuehrenWennJa(T('ufw jetzt installieren?', 'Install ufw now?'), ['sudo', 'apt-get', 'install', '-y', 'ufw']))) { console.log(T('  Regeln zum Selbermachen:\n    ', '  Rules to run yourself:\n    ') + regeln.join('\n    ')); return; }
  }
  console.log('\n  ' + regeln.join('\n  '));
  sag('  Das lässt SSH (auch deinen jetzigen Port) offen und schaltet dann die Firewall ein.', '  This keeps SSH (including your current port) open, then turns the firewall on.');
  if (!(await jaNein(T('Diese Firewall-Regeln jetzt ausführen?', 'Run these firewall rules now?'), false))) return;
  for (const r of regeln) { const [c, ...a] = r.split(' '); if (spawnSync(c, a, { stdio: 'inherit' }).status !== 0) { sag('  Abgebrochen, bitte prüfen.', '  Stopped, please check.'); return; } }
  spawnSync('sudo', ['ufw', 'status'], { stdio: 'inherit' });
}

if (!domainModus) {
  if (await jaNein(T('\nKommandozentrale beim Anmelden automatisch starten?', '\nStart Kommandozentrale automatically at login?'), false)) {
    if (process.platform === 'win32') {
      const q = (s) => `""${s}""`;
      const zeilenVbs = ['Set s = CreateObject("WScript.Shell")', `s.CurrentDirectory = "${ROOT}"`, `s.Run "${q(node)} server\\index.js", 0`];
      if (k.module.zwischenablage) zeilenVbs.push(`s.Run "powershell -NoProfile -STA -ExecutionPolicy Bypass -File ${q(path.join(ROOT, 'scripts', 'zwischenablage.ps1'))} -Port ${k.port}", 0`);
      const datei = path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Kommandozentrale.vbs');
      fs.writeFileSync(datei, '﻿' + zeilenVbs.join('\r\n') + '\r\n', 'utf16le');
      sag(`✓ Autostart angelegt: ${datei}`, `✓ Autostart created: ${datei}`);
    } else if (process.platform === 'linux') await dienst();
    else sag('Autostart gibt es nur für Windows und Linux.', 'Autostart is only available on Windows and Linux.');
  }
  sag(`\nFertig. Starten mit:  npm start\nDann öffnen:          http://localhost:${k.port}`, `\nDone. Start with:  npm start\nThen open:         http://localhost:${k.port}`);
} else {
  if (process.platform === 'linux') {
    if (!vorhanden('caddy')) await ausfuehrenWennJa(T('Caddy jetzt installieren?', 'Install Caddy now?'), ['sudo', 'apt-get', 'install', '-y', 'caddy']);
    const laeuft = await dienst();
    await ausfuehrenWennJa(T('Caddy für deine Domain einrichten (HTTPS)? Die Caddyfile wird vorher gesichert.', 'Configure Caddy for your domain (HTTPS)? The Caddyfile is backed up first.'),
      ['sudo', 'bash', path.join(ROOT, 'scripts', 'vps-einrichten.sh'), k.domain, email, String(k.port)]);
    if (laeuft && (await jaNein(T(`\nhttps://${k.domain} jetzt testen?`, `\nTest https://${k.domain} now?`), true))) {
      try {
        const r = await fetch(`https://${k.domain}/login.html`, { signal: AbortSignal.timeout(20000) });
        sag(`  ${r.ok ? '✓' : '✗'} Antwort ${r.status}`, `  ${r.ok ? '✓' : '✗'} Response ${r.status}`);
      } catch (e) { sag(`  ✗ Nicht erreichbar: ${e.cause?.code || e.message}`, `  ✗ Not reachable: ${e.cause?.code || e.message}`); }
      sag('  Dieser Test läuft vom Server selbst. Von außen prüfen: die Adresse am Handy über mobile Daten öffnen.', '  This test runs on the server itself. To check from outside, open the address on your phone via mobile data.');
    }
  } else sag('\nDiesen Ordner auf den Linux-Server kopieren und dort `node setup.js --modus domain` starten.', '\nCopy this folder to your Linux server and run `node setup.js --modus domain` there.');
  await firewall();
  if (k.module.dateien) sag('Dateien: Google Drive mit rclone verbinden (Remote „gdrive:“), siehe scripts/drive-einrichten.ps1.', 'Files: connect Google Drive with rclone (remote "gdrive:"), see scripts/drive-einrichten.ps1.');
  if (k.module.praktikumCheck) sag('Praktikum-Check: GMAIL_BENUTZER und GMAIL_APP_PASSWORT in ~/.config/kommandozentrale/gmail.env, dann scripts/praktikum-check.timer aktivieren.',
    'Internship check: put GMAIL_BENUTZER and GMAIL_APP_PASSWORT into ~/.config/kommandozentrale/gmail.env, then enable scripts/praktikum-check.timer.');
}
rl.close();
process.exit(0);

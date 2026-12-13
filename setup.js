#!/usr/bin/env node
// Einrichtung der Chico Signalbox / Setup.
//   node setup.js [--modus lokal|domain] [--sprache de|en]
// Im Terminal passiert nur das Technische (Port, Domain, Dienst, HTTPS, Firewall). Name, Passwort, 2FA und Module
// richtest du danach im Browser ein (Seite „Ersteinrichtung“, die dieses Skript dir anzeigt).
// Mehrfach ausführbar: vorhandene Daten und Login werden nie angerührt. Nichts außerhalb dieses Ordners ohne vorherige Frage.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import dns from 'node:dns/promises';
import net from 'node:net';
import crypto from 'node:crypto';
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
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: TTY });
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
EN = (arg('sprache') || alt.sprache || (await frage('Language / Sprache (en/de)', 'en'))).toLowerCase().startsWith('en');
sag('\nChico Signalbox einrichten\n', '\nSet up Chico Signalbox\n');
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
const k = { ...alt, modus, sprache: EN ? 'en' : 'de' };

// ---------- Port (nur ein freier) ----------
const frei = (port) => new Promise((ok) => { const s = net.createServer().once('error', () => ok(false)).listen(port, '127.0.0.1', () => s.close(() => ok(true))); });
let vorgabePort = alt.port || 4321;
// Eine schon laufende Chico Signalbox mit diesem Port ist kein Problem (Wiederholung), etwas anderes schon.
if (!alt.port && !(await frei(vorgabePort))) { while (!(await frei(vorgabePort))) vorgabePort++; sag(`  ! Port 4321 ist belegt, Vorschlag: ${vorgabePort}`, `  ! Port 4321 is in use, suggestion: ${vorgabePort}`); }
k.port = Number(await frage(T('Port', 'Port'), String(vorgabePort)));
if (!(k.port >= 1024 && k.port <= 65535)) abbruch(T('Der Port muss zwischen 1024 und 65535 liegen.', 'The port must be between 1024 and 65535.'));
if (k.port !== alt.port && !(await frei(k.port))) abbruch(T(`Port ${k.port} ist schon belegt. Bitte einen anderen wählen.`, `Port ${k.port} is already in use. Please pick another one.`));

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

fs.mkdirSync(path.dirname(KONFIG_DATEI), { recursive: true });
fs.writeFileSync(KONFIG_DATEI, JSON.stringify(k, null, 2) + '\n', { mode: 0o600 });
sag(`\n✓ Gespeichert: ${KONFIG_DATEI}`, `\n✓ Saved: ${KONFIG_DATEI}`);

// Einmal-Code für die Ersteinrichtung mit Domain (damit nicht der Erste, der die Adresse öffnet, den Server übernimmt)
let setupCode = '';
let eingerichtet = false;
try { eingerichtet = !!JSON.parse(fs.readFileSync(path.join(DATA, 'zugang.json'), 'utf8')).passwort; } catch {}
if (domainModus && !eingerichtet) {
  const datei = path.join(DATA, 'einrichtung.token');
  try { setupCode = fs.readFileSync(datei, 'utf8').trim(); } catch {}
  if (!setupCode) { setupCode = crypto.randomBytes(18).toString('base64url'); fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(datei, setupCode + '\n', { mode: 0o600 }); }
}
const einrichtungsLink = `${domainModus ? 'https://' + k.domain : 'http://localhost:' + k.port}/einrichtung.html${setupCode ? '?code=' + setupCode : ''}`;
const zumSchluss = () => sag(eingerichtet
  ? `\nBereits eingerichtet. Öffnen: ${domainModus ? 'https://' + k.domain : 'http://localhost:' + k.port}`
  : `\nNächster Schritt: Name, Passwort, 2FA und Module richtest du im Browser ein:\n\n  ${einrichtungsLink}\n${domainModus ? '\n(Der Code in der Adresse gilt einmal und ist nur für dich.)' : ''}`,
  eingerichtet
  ? `\nAlready set up. Open: ${domainModus ? 'https://' + k.domain : 'http://localhost:' + k.port}`
  : `\nNext step: set your name, password, 2FA and modules in the browser:\n\n  ${einrichtungsLink}\n${domainModus ? '\n(The code in the address is single-use and just for you.)' : ''}`);

// ---------- Starten ----------
const node = process.execPath;
function dienstSchreiben() {
  const ordner = path.join(os.homedir(), '.config', 'systemd', 'user');
  fs.mkdirSync(ordner, { recursive: true });
  fs.writeFileSync(path.join(ordner, 'chico-signalbox.service'),
    `[Unit]\nDescription=Chico Signalbox\nAfter=network-online.target\n\n[Service]\nWorkingDirectory=${ROOT}\nEnvironmentFile=-${ROOT}/.env\nExecStart="${node}" server/index.js\nRestart=always\nRestartSec=5\n\n[Install]\nWantedBy=default.target\n`);
}
async function dienst() {
  dienstSchreiben();
  if (await ausfuehrenWennJa(T('Dienst jetzt einschalten und (neu) starten?', 'Enable and (re)start the service now?'),
    ['sh', '-c', 'systemctl --user daemon-reload && systemctl --user enable chico-signalbox && systemctl --user restart chico-signalbox'])) {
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

let laeuft = false;
if (process.platform === 'linux') {
  (await import('./scripts/signalbox.js')).befehlAnlegen();
  sag('\n✓ Befehl „signalbox“ angelegt (signalbox help), nach dem nächsten Anmelden überall', '\n✓ Command "signalbox" created (signalbox help), works anywhere after your next login');
}
if (!domainModus) {
  let dienstLaeuft = false;
  if (await jaNein(T('\nChico Signalbox beim Anmelden automatisch starten?', '\nStart Chico Signalbox automatically at login?'), false)) {
    if (process.platform === 'win32') {
      const q = (s) => `""${s}""`;
      const zeilenVbs = ['Set s = CreateObject("WScript.Shell")', `s.CurrentDirectory = "${ROOT}"`, `s.Run "${q(node)} ${q(path.join(ROOT, 'server', 'index.js'))}", 0`];
      const datei = path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Chico Signalbox.vbs');
      fs.writeFileSync(datei, '﻿' + zeilenVbs.join('\r\n') + '\r\n', 'utf16le');
      sag(`✓ Autostart angelegt: ${datei}`, `✓ Autostart created: ${datei}`);
    } else if (process.platform === 'linux') dienstLaeuft = await dienst();
    else sag('Autostart gibt es nur für Windows und Linux.', 'Autostart is only available on Windows and Linux.');
  }
  zumSchluss();
  // nur im Terminal: Tests und Skripte sollen keinen Server zurücklassen. Der Dienst startet ihn schon selbst.
  if (TTY && !dienstLaeuft && (await (await import('./scripts/starten.js')).starten(ROOT, k.port, einrichtungsLink))) {
    const aus = process.platform === 'win32' ? 'stop.bat' : process.platform === 'linux' ? 'signalbox stop' : '';
    sag(`\n✓ Der Server läuft im Hintergrund, der Browser sollte sich öffnen.${aus ? ` Beenden: ${aus}.` : ''} Neu starten: npm start`,
      `\n✓ The server is running in the background, your browser should open.${aus ? ` Stop it: ${aus}.` : ''} Start it again: npm start`);
  } else if (!dienstLaeuft) sag('\nServer starten:  npm start', '\nStart the server:  npm start');
} else {
  if (process.platform === 'linux') {
    if (!vorhanden('caddy')) await ausfuehrenWennJa(T('Caddy jetzt installieren?', 'Install Caddy now?'), ['sudo', 'apt-get', 'install', '-y', 'caddy']);
    laeuft = await dienst();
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
  sag('Module wie Dateien (Google Drive), Praktikum-Check und Sicherung: siehe README.', 'Modules like files (Google Drive), internship check and backup: see the README.');
  zumSchluss();
  // ohne Dienst startet nichts von selbst: sonst zeigt Caddy nur „502“
  if (!laeuft && process.platform === 'linux') sag(`\n! Der Server läuft noch nicht. Vor dem Öffnen des Links starten:\n\n  node ${ROOT}/scripts/signalbox.js restart`,
    `\n! The server is not running yet. Start it before opening the link:\n\n  node ${ROOT}/scripts/signalbox.js restart`);
}
rl.close();
process.exit(0);


// Windows-App bauen, signieren und als Update auf den VPS legen. Die App holt sich das Update selbst.
//   node scripts/app-veroeffentlichen.js schluessel          einmalig: Signatur-Schlüssel anlegen (privat bleibt in ~/.kz-update)
//   node scripts/app-veroeffentlichen.js "Was ist neu"       bauen, signieren, hochladen (Version steht in windows-app/Cargo.toml)
//   node scripts/app-veroeffentlichen.js "Was ist neu" --ohne-upload    nur bauen und signieren
//   node scripts/app-veroeffentlichen.js github schluessel | github "Was ist neu"
//       öffentliche Version: eigener Schlüssel. Das Update kommt in den Zweig app-update (jeder Server holt es mit `git pull`
//       und meldet es seinen Apps) und zusätzlich als GitHub-Release (braucht `gh auth login`). KZ_UPDATE_REPO = anderes Repo zum Testen.
//   Zum Testen: --exe <datei> nimmt eine fertige exe statt zu bauen (z. B. einen Debug-Build), --lokal <ordner> kopiert
//   dorthin statt auf den VPS (z. B. in den Update-Ordner eines lokalen Testservers), --version <x.y.z> überschreibt die Version.
// Signiert wird nicht die Datei selbst, sondern "kommandozentrale-app <version> <sha256>": so kann niemand eine alte,
// gültig signierte Version als neu ausgeben. Der öffentliche Schlüssel steht in windows-app/update-schluessel.txt und wird in die App einkompiliert.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { KONFIG, pfad } from '../server/konfig.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = path.join(ROOT, 'windows-app');
const argv = process.argv.slice(2);
const GITHUB = argv[0] === 'github' && argv.shift() ? true : false;
const PRIVAT = process.env.KZ_UPDATE_SCHLUESSEL || path.join(os.homedir(), '.kz-update', GITHUB ? 'oeffentlich-privat.pem' : 'privat.pem');
// Der eigene öffentliche Schlüssel liegt nicht in Git (die Datei in Git ist leer: dann sind App-Updates aus)
const OEFFENTLICH = path.join(APP, GITHUB ? 'update-schluessel.txt' : 'update-schluessel.lokal.txt');
const ZIEL = process.env.KZ_VPS || KONFIG.vps; // benutzer@server
const SSH_SCHLUESSEL = process.env.KZ_VPS_SCHLUESSEL || pfad(KONFIG.vpsSchluessel || '~/.ssh/id_ed25519');
const ENTFERNT = '~/chico-signalbox/app-updates';

const roh = (key) => crypto.createPublicKey(key).export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');
const lauf = (cmd, args, opt = {}) => execFileSync(cmd, args, { stdio: 'inherit', ...opt });
const ssh = (befehl) => lauf('ssh', ['-i', SSH_SCHLUESSEL, ZIEL, befehl]);
const scp = (von, nach) => lauf('scp', ['-i', SSH_SCHLUESSEL, '-q', von, `${ZIEL}:${nach}`]);

const [arg, ...rest] = argv;

if (arg === 'schluessel') {
  if (fs.existsSync(PRIVAT)) {
    console.log(`Schlüssel gibt es schon: ${PRIVAT}`);
  } else {
    fs.mkdirSync(path.dirname(PRIVAT), { recursive: true });
    const { privateKey } = crypto.generateKeyPairSync('ed25519');
    fs.writeFileSync(PRIVAT, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
    console.log(`Privater Schlüssel angelegt: ${PRIVAT}  (nicht weitergeben; ohne ihn kann keine App mehr aktualisiert werden)`);
  }
  fs.writeFileSync(OEFFENTLICH, roh(crypto.createPrivateKey(fs.readFileSync(PRIVAT))) + '\n');
  console.log(`Öffentlicher Schlüssel: ${OEFFENTLICH}`);
  process.exit(0);
}

const hinweis = (arg || '').trim();
const ohneUpload = rest.includes('--ohne-upload');
const option = (name) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : undefined; };
const testExe = option('--exe'), lokal = option('--lokal');
if (!hinweis) { console.error('Bitte angeben, was neu ist: node scripts/app-veroeffentlichen.js "Was ist neu"'); process.exit(1); }
if (!fs.existsSync(PRIVAT)) { console.error('Kein Signatur-Schlüssel. Zuerst: node scripts/app-veroeffentlichen.js schluessel'); process.exit(1); }
const privat = crypto.createPrivateKey(fs.readFileSync(PRIVAT));
if (!fs.existsSync(OEFFENTLICH) || roh(privat) !== fs.readFileSync(OEFFENTLICH, 'utf8').trim()) { console.error(`${path.basename(OEFFENTLICH)} fehlt oder gehört nicht zum privaten Schlüssel: die App würde das Update ablehnen.`); process.exit(1); }

const version = option('--version') || /^version\s*=\s*"([^"]+)"/m.exec(fs.readFileSync(path.join(APP, 'Cargo.toml'), 'utf8'))?.[1];
if (!version) { console.error('Version in windows-app/Cargo.toml nicht gefunden'); process.exit(1); }

const umgebung = { ...process.env, ...(GITHUB && { KZ_OEFFENTLICH: '1' }), PATH: `${path.join(os.homedir(), '.cargo', 'bin')}${path.delimiter}${process.env.PATH}` };
if (!testExe) lauf('cargo', ['build', '--release', '--locked'], { cwd: APP, env: umgebung });
// Wo cargo die exe ablegt, steht vielleicht in ~/.cargo/config.toml (target-dir auf einem anderen Laufwerk): cargo selbst fragen
const ziel = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--no-deps'], { cwd: APP, env: umgebung, maxBuffer: 64 * 1024 * 1024 })).target_directory;
const exe = testExe ? path.resolve(testExe) : path.join(ziel, 'release', 'chico-signalbox.exe');
const mac = option('--mac'); // fertiges Paket aus GitHub Actions (chico-signalbox-macos.tar.gz)
const bytes = fs.readFileSync(mac ? path.resolve(mac) : exe);
const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
const signatur = crypto.sign(null, Buffer.from(`kommandozentrale-app${mac ? '-mac' : ''} ${version} ${sha256}`), privat).toString('base64');

const datei = mac ? `chico-signalbox-${version}-macos.tar.gz` : `chico-signalbox-${version}.exe`;
const beschreibung = mac ? 'latest-mac.json' : 'latest.json';
const manifest = { version, datei, sha256, signatur, groesse: bytes.length, datum: new Date().toISOString(), hinweis };
const stufe = path.join(ziel, 'veroeffentlichung');
fs.mkdirSync(stufe, { recursive: true });
fs.copyFileSync(mac ? path.resolve(mac) : exe, path.join(stufe, datei));
fs.writeFileSync(path.join(stufe, beschreibung), JSON.stringify(manifest, null, 2));
console.log(`Gebaut und signiert: ${datei} (${(bytes.length / 1048576).toFixed(1)} MB, sha256 ${sha256.slice(0, 12)}…)`);

// Kopie für andere PCs auf Google Drive (neueste Version, ersetzt die alte)
const ablage = KONFIG.appAblage && pfad(KONFIG.appAblage);
if (!GITHUB && !testExe && !lokal && ablage && fs.existsSync(path.parse(ablage).root)) {
  const y = ablage;
  fs.mkdirSync(y, { recursive: true });
  fs.copyFileSync(exe, path.join(y, 'chico-signalbox.exe'));
  fs.writeFileSync(path.join(y, 'VERSION.txt'), `${version}\n${hinweis}\n`);
  fs.copyFileSync(path.join(ROOT, 'scripts', 'app-installieren.ps1'), path.join(y, 'installieren.ps1')); // zum Installieren auf anderen PCs
  console.log(`Kopie: ${y}`);
}

if (lokal) {
  fs.mkdirSync(lokal, { recursive: true });
  fs.copyFileSync(path.join(stufe, datei), path.join(lokal, datei));
  fs.copyFileSync(path.join(stufe, 'latest.json'), path.join(lokal, 'latest.json'));
  console.log(`Lokal veröffentlicht: ${lokal}`);
  process.exit(0);
}
if (mac && !ohneUpload) { console.error('--mac nur mit --ohne-upload: Paket und latest-mac.json von Hand hochladen.'); process.exit(1); }
if (ohneUpload) { console.log(`Ohne Upload fertig: ${stufe}`); process.exit(0); }
if (GITHUB) {
  const repo = process.env.KZ_UPDATE_REPO || 'https://github.com/Alan1411/chico-signalbox';
  // Zweig mit genau einem Commit (wird ersetzt): so wächst das Repo nicht mit jeder exe
  const zweig = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-update-'));
  for (const f of [datei, 'latest.json']) fs.copyFileSync(path.join(stufe, f), path.join(zweig, f));
  const g = (...args) => lauf('git', ['-C', zweig, '-c', 'core.autocrlf=false', '-c', 'user.name=Chico Signalbox', '-c', 'user.email=update@invalid', ...args]);
  g('init', '-q'); g('add', '-A'); g('commit', '-qm', `App ${version}`); g('push', '-qf', repo, 'HEAD:refs/heads/app-update');
  fs.rmSync(zweig, { recursive: true, force: true });
  if (!process.env.KZ_UPDATE_REPO) lauf('gh', ['release', 'create', `v${version}`, '--repo', 'Alan1411/chico-signalbox', path.join(stufe, datei), path.join(stufe, 'latest.json'), '--title', `Chico Signalbox ${version}`, '--notes', hinweis], { cwd: ROOT });
  console.log(`Veröffentlicht: Version ${version}. Auf dem Server: signalbox update`);
  process.exit(0);
}
if (!ZIEL) { console.error('Kein Server: config.json → vps (benutzer@server) oder KZ_VPS setzen.'); process.exit(1); }
// erst die Datei, dann das Verzeichnis-Manifest: es zeigt nie auf etwas, das noch fehlt
ssh(`mkdir -p ${ENTFERNT}`);
scp(path.join(stufe, datei), `${ENTFERNT}/${datei}`);
scp(path.join(stufe, 'latest.json'), `${ENTFERNT}/latest.json.neu`);
ssh(`cd ${ENTFERNT} && mv -f latest.json.neu latest.json && ls -t chico-signalbox-*.exe | tail -n +4 | xargs -r rm -f && ls -l`);
console.log(`Veröffentlicht: Version ${version}. Offene Apps finden es beim nächsten Start.`);

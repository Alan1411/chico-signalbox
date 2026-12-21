// Tägliche Sicherung auf ein zweites Laufwerk (Modul driveSicherung), gestartet von der PC-Brücke (scripts/bruecke.js).
// Projekte bleiben lokal (Git/Unity gehen auf einem Cloud-Laufwerk kaputt) und werden nach <Ziel> gespiegelt:
//   - jeder Ordner in config.json → sicherung.ordner: Arbeitsstand ohne Erzeugtes (node_modules, Library …)
//   - Git-Repos zusätzlich als eine Bundle-Datei mit der ganzen Geschichte (<Ziel>\Git-Bundles\…)
//   - der Obsidian-Vault
// /MIR löscht nur in <Ziel>, was es im Original nicht mehr gibt (Google Drive hat dafür einen Papierkorb).
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { guiStarten } from '../server/gui-start.js';
import { KONFIG, pfad } from '../server/konfig.js';

// Quellen, Vault und Ziel stehen in config.json → sicherung
const S = KONFIG.sicherung || {};
export const QUELLEN = (S.ordner || []).map(pfad);
export const VAULT = S.vault ? pfad(S.vault) : '';
export const ZIEL = process.env.KZ_SICHERUNG || S.ziel || '';
const AUSSCHLUSS = ['node_modules', '.git', 'Library', 'Temp', 'Logs', 'obj', 'Build', 'Builds', '.build', '.vs', 'UserSettings',
  '__pycache__', '.venv', 'venv', 'dist', 'MemoryCaptures', '.swiftpm', 'xtool'];
const MAX_DATEI = String(500 * 1024 * 1024); // einzelne Dateien über 500 MB nicht (z. B. Videos, Builds)
// Zugangsdaten kommen nie in die Cloud (Bot-Tokens, API-Schlüssel, SSH-Schlüssel). .env.example bleibt (nur Vorlage).
const GEHEIM = ['.env', '.env.local', '.env.production', '*.pem', '*.key', 'id_rsa', 'id_ed25519', 'rclone.conf', 'zugang.json', 'credentials.json'];
// das eigene data/ und cache/ (Zwischenablage-Verlauf, Zugang) gehören nicht in die Cloud
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PRIVAT = [path.join(REPO, 'data'), path.join(REPO, 'cache'), ...(S.privat || []).map(pfad)];

const ausf = (cmd, args, zeit = 30 * 60 * 1000) => new Promise((ok) =>
  execFile(cmd, args, { windowsHide: true, timeout: zeit, maxBuffer: 50 * 1024 * 1024 }, (e, out, err) => ok({ code: e ? (e.code ?? 1) : 0, out: String(out), err: String(err) })));

// robocopy: Exit-Code unter 8 = erfolgreich (1 = kopiert, 2 = extra Dateien gelöscht …)
async function spiegeln(von, nach, ausschluss = AUSSCHLUSS) {
  const r = await ausf('robocopy', [von, nach, '/MIR', '/XJ', '/R:1', '/W:2', '/NP', '/NFL', '/NDL', '/MAX:' + MAX_DATEI, '/XF', ...GEHEIM, '/XD', ...ausschluss, ...PRIVAT]);
  if (typeof r.code !== 'number' || r.code >= 8) throw new Error(`robocopy ${path.basename(von)}: Code ${r.code} ${r.err || r.out.split('\n').slice(-5).join(' ')}`.trim());
}

async function bundle(repo, datei) {
  const tmp = `${datei}.tmp`;
  const r = await ausf('git', ['-C', repo, 'bundle', 'create', tmp, '--all']);
  if (r.code !== 0) { fs.rmSync(tmp, { force: true }); if (/empty bundle|Refusing to create empty/i.test(r.err)) return false; throw new Error(`git bundle ${path.basename(repo)}: ${r.err.trim()}`); }
  fs.renameSync(tmp, datei);
  return true;
}

const SELBST = fileURLToPath(import.meta.url);
const ERGEBNIS = fileURLToPath(new URL('../cache/drive-sicherung-lauf.json', import.meta.url));

// Ein Cloud-Laufwerk ist oft ein Laufwerk aus der Windows-Anmeldung (z. B. RaiDrive). Die PC-Brücke läuft als geplante Aufgabe in Sitzung 0 und
// sieht es nicht: dann läuft die Sicherung als eigener Prozess in der Benutzer-Sitzung und legt ihr Ergebnis als Datei ab.
export async function sichern(log = () => {}, {
  sichtbar = () => fs.existsSync(path.parse(ZIEL).root), direkt = aufDriveSichern, starten = guiStarten,
  datei = ERGEBNIS, takt = 5000, frist = 3 * 60 * 60 * 1000,
} = {}) {
  if (sichtbar()) return direkt(log);
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  fs.rmSync(datei, { force: true });
  await starten(process.execPath, [SELBST, datei], { cwd: path.dirname(SELBST), windowsHide: true });
  for (const ende = Date.now() + frist; Date.now() < ende;) {
    await new Promise((ok) => setTimeout(ok, takt));
    if (!fs.existsSync(datei)) continue;
    const r = JSON.parse(fs.readFileSync(datei, 'utf8'));
    fs.rmSync(datei, { force: true });
    if (r.abbruch) throw new Error(r.abbruch);
    for (const f of r.fehler) log(`Sicherung: ${f}`);
    return r;
  }
  throw new Error('Die Sicherung in der Windows-Sitzung hat sich nicht zurückgemeldet');
}

export async function aufDriveSichern(log = () => {}, quellen = QUELLEN, mitVault = true) {
  if (!fs.existsSync(path.parse(ZIEL).root)) throw new Error(`${path.parse(ZIEL).root} ist nicht da (ist Google Drive verbunden?)`);
  const start = Date.now();
  const fehler = [];
  let projekte = 0, bundles = 0;
  for (const wurzel of quellen) {
    if (!fs.existsSync(wurzel)) continue;
    const zielWurzel = path.join(ZIEL, path.basename(wurzel));
    // vorher anlegen: robocopy bekommt auf Cloud-Laufwerken „Zugriff verweigert“, wenn es zwei Ebenen auf einmal erstellen soll
    try { fs.mkdirSync(zielWurzel, { recursive: true }); } catch (e) { fehler.push(e.message); continue; }
    for (const d of fs.readdirSync(wurzel, { withFileTypes: true }).filter((x) => x.isDirectory())) {
      const quelle = path.join(wurzel, d.name);
      try {
        await spiegeln(quelle, path.join(zielWurzel, d.name));
        projekte++;
        // Bundles außerhalb der gespiegelten Ordner, sonst könnte /MIR eines Projekts sie wegräumen
        // nur echte Repos: ist .git eine Datei (Neben-Arbeitsordner), steckt die Geschichte schon im Bundle des Hauptrepos
        if (fs.statSync(path.join(quelle, '.git'), { throwIfNoEntry: false })?.isDirectory()) {
          const ordner = path.join(ZIEL, 'Git-Bundles', path.basename(wurzel));
          fs.mkdirSync(ordner, { recursive: true });
          if (await bundle(quelle, path.join(ordner, `${d.name}.bundle`))) bundles++;
        }
      } catch (e) { fehler.push(e.message); log(`Sicherung: ${e.message}`); }
    }
  }
  if (mitVault && VAULT && fs.existsSync(VAULT)) { try { await spiegeln(VAULT, path.join(ZIEL, 'Obsidian Vault'), ['.trash']); } catch (e) { fehler.push(e.message); } }
  return { projekte, bundles, fehler, sekunden: Math.round((Date.now() - start) / 1000) };
}

// Als eigener Prozess gestartet (siehe sichern): sichern und das Ergebnis in die genannte Datei schreiben
if (process.argv[1] && path.resolve(process.argv[1]) === SELBST && process.argv[2]) {
  let r;
  try { r = await aufDriveSichern(); } catch (e) { r = { abbruch: e.message }; }
  fs.writeFileSync(`${process.argv[2]}.tmp`, JSON.stringify(r));
  fs.renameSync(`${process.argv[2]}.tmp`, process.argv[2]);
}

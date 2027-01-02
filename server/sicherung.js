// Daten sichern (zip von data/) und wiederherstellen – mit dem in Windows eingebauten tar.exe
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { route } from './router.js';
import { ROOT, DATA, DATEIEN, STANDARD, protokoll, ersetzen } from './store.js';
import { ausf } from './system.js';
import { braucheEntsperrt } from './tresor.js';

const ORDNER = path.join(ROOT, 'sicherungen');
// bsdtar (kann zip): unter Windows das eingebaute tar.exe (nicht GNU-tar aus Git Bash), unter Linux libarchive-tools
const TAR = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'bsdtar';
const gueltig = (n) => /^[\w.-]+\.zip$/.test(n || '') && fs.existsSync(path.join(ORDNER, n));
const stempel = () => `${new Date().toLocaleString('sv-SE').replace(' ', '_').replace(/:/g, '-')}-${crypto.randomBytes(2).toString('hex')}`;

// Sichern und Wiederherstellen nie gleichzeitig
let kette = Promise.resolve();
const nacheinander = (fn) => (kette = kette.then(fn, fn));

async function sichern(zusatz = '') {
  fs.mkdirSync(ORDNER, { recursive: true });
  fs.mkdirSync(DATA, { recursive: true });
  const name = `kz-daten_${stempel()}${zusatz}.zip`;
  // Zugangsdaten (Passwort-Hash, 2FA-Geheimnis, Sitzungen) und der Tab „Anmeldedaten“ (samt Schlüssel und Kopien in backup/) kommen nie in eine Sicherung
  const r = await ausf(TAR, ['-a', '-c', '-f', path.join(ORDNER, name), '--exclude', 'zugang.json', '--exclude', 'zugang.json.*', '--exclude', '.zugang.lock',
    '--exclude', 'anmeldedaten.*', '--exclude', '.anmeldedaten.lock', '--exclude', 'tresor.key',
    '--exclude', 'freigaben.*', '--exclude', 'spotify.*', '--exclude', 'kalender.*', '--exclude', 'mcp-zugang.*', '--exclude', 'gaeste.*', '--exclude', 'besucher.*', '--exclude', 'geoip', '--exclude', './logs', '--exclude', '.freigaben.lock', '-C', DATA, '.'], { timeout: 120000 });
  if (r.fehler) throw new Error(`Sichern fehlgeschlagen: ${r.err || r.fehler.message}`);
  return name;
}

// Sicherungen enthalten alle Daten und lassen sich zurückspielen: alles hier nur entsperrt (Passwort + 2FA, tresor.js)
route('POST', '/api/sichern', async ({ req, json }) => {
  if (braucheEntsperrt(req, json)) return;
  const name = await nacheinander(() => sichern());
  protokoll({ wer: 'ich', text: `Daten gesichert: ${name}`, art: 'system' });
  return json(200, { name });
});

route('GET', '/api/sicherungen', async ({ req, json }) => {
  if (braucheEntsperrt(req, json)) return;
  let liste = [];
  try {
    liste = fs.readdirSync(ORDNER).filter((f) => f.endsWith('.zip')).map((f) => {
      const st = fs.statSync(path.join(ORDNER, f));
      return { name: f, groesse: st.size, zeit: st.mtime.toISOString() };
    }).sort((a, b) => b.zeit.localeCompare(a.zeit));
  } catch {}
  return json(200, { ordner: ORDNER, liste });
});

route('GET', /^\/api\/sicherung\/([\w.-]+\.zip)$/, async ({ req, res, treffer, json }) => {
  if (braucheEntsperrt(req, json)) return;
  if (!gueltig(treffer[1])) return json(404, { fehler: 'Sicherung nicht gefunden' });
  res.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="${treffer[1]}"` });
  fs.createReadStream(path.join(ORDNER, treffer[1])).pipe(res);
});

route('POST', '/api/sicherung-hochladen', async ({ req, body, json }) => {
  if (braucheEntsperrt(req, json)) return;
  const { name, dataUrl } = await body();
  const m = /^data:[^;]*;base64,(.+)$/.exec(dataUrl || '');
  if (!m || !/\.zip$/i.test(name || '')) return json(400, { fehler: 'Bitte eine .zip-Datei wählen' });
  fs.mkdirSync(ORDNER, { recursive: true });
  const ziel = `hochgeladen_${stempel()}_${path.basename(name).replace(/[^\w.-]/g, '_')}`;
  fs.writeFileSync(path.join(ORDNER, ziel), Buffer.from(m[1], 'base64'));
  return json(200, { name: ziel });
});

// Zip-Inhalt prüfen: nur bekannte Dateien und Ordner, mindestens projekte.json oder einstellungen.json
const ERLAUBT = new RegExp(`^(\\./)?((${[...DATEIEN, 'verlauf-archiv'].join('|')})\\.json|(anhaenge|backup)(/.*)?|\\.[\\w]+\\.lock)?$`);

async function wiederherstellen(name) {
  const zip = path.join(ORDNER, name);
  const t = await ausf(TAR, ['-t', '-f', zip], { timeout: 60000 });
  const eintraege = t.out.split(/\r?\n/).filter(Boolean);
  if (t.fehler || !eintraege.length || eintraege.some((e) => !ERLAUBT.test(e)) || !eintraege.some((e) => /^(\.\/)?(projekte|einstellungen)\.json$/.test(e)))
    throw Object.assign(new Error('Das ist keine Sicherung der Chico Signalbox'), { status: 400 });
  // erst getrennt entpacken und jede Datei prüfen, bevor etwas ersetzt wird
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-wiederherstellen-'));
  try {
    const x = await ausf(TAR, ['-x', '-f', zip, '-C', tmp], { timeout: 120000 });
    if (x.fehler) throw new Error(`Entpacken fehlgeschlagen: ${x.err}`);
    const neu = {};
    for (const n of DATEIEN) {
      const p = path.join(tmp, `${n}.json`);
      if (!fs.existsSync(p)) { neu[n] = JSON.parse(JSON.stringify(STANDARD[n])); continue; }
      const d = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
      for (const [k, v] of Object.entries(STANDARD[n])) if (Array.isArray(v) && k in d && !Array.isArray(d[k])) throw new Error(`${n}.json: „${k}“ ist keine Liste`);
      neu[n] = d;
    }
    const vorher = await sichern('_vor-wiederherstellung');
    for (const n of DATEIEN) ersetzen(n, neu[n]);
    if (fs.existsSync(path.join(tmp, 'anhaenge'))) fs.cpSync(path.join(tmp, 'anhaenge'), path.join(DATA, 'anhaenge'), { recursive: true, force: true });
    if (fs.existsSync(path.join(tmp, 'verlauf-archiv.json'))) fs.copyFileSync(path.join(tmp, 'verlauf-archiv.json'), path.join(DATA, 'verlauf-archiv.json'));
    return vorher;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

route('POST', '/api/wiederherstellen', async ({ req, body, json }) => {
  if (braucheEntsperrt(req, json)) return;
  const { name } = await body();
  if (!gueltig(name)) return json(404, { fehler: 'Sicherung nicht gefunden' });
  try {
    const vorher = await nacheinander(() => wiederherstellen(name));
    protokoll({ wer: 'ich', text: `Sicherung wiederhergestellt: ${name} (vorheriger Stand: ${vorher})`, art: 'system' });
    return json(200, { ok: true, vorher });
  } catch (e) { return json(e.status || 500, { fehler: e.message }); }
});

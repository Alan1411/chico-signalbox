// Update-Server für die Windows-App: liefert nur, was veröffentlicht wurde (scripts/app-veroeffentlichen.js).
// Es gibt keinen Upload-Weg: die Dateien kommen per scp nach KZ_APP_UPDATES (Standard: app-updates/ neben dem Server)
// oder mit `git pull`: der Zweig app-update des Repos enthält nur latest.json und die exe der neuesten Version.
// Ohne Login erreichbar, damit sich eine App mit abgelaufener Anmeldung trotzdem reparieren kann. Das ist unkritisch,
// weil die App jede Datei selbst gegen den eingebauten Signatur-Schlüssel prüft: ein gekaperter Server kann keine App unterschieben.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { route, bus } from './router.js';
import { ROOT } from './store.js';

const ORDNER = () => path.resolve(process.env.KZ_APP_UPDATES || path.join(ROOT, 'app-updates'));
const DATEINAME = /^chico-signalbox-[\w.-]+\.exe$/;

// macOS hat eine eigene Beschreibung: die Windows-App darf nie ein Mac-Paket bekommen und umgekehrt.
const MACNAME = /^chico-signalbox-[\w.-]+-macos\.tar\.gz$/;

function neueste(beschreibung = 'latest.json', name = DATEINAME) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(ORDNER(), beschreibung), 'utf8'));
    return name.test(m.datei) ? m : null;
  } catch { return null; }
}

const ZWEIG = 'refs/remotes/origin/app-update';
const git = async (repo, ...args) => (await promisify(execFile)('git', ['-C', repo, ...args], { encoding: 'buffer', maxBuffer: 200 * 1024 * 1024 })).stdout;

// Nach einem `git pull` liegt der Zweig im Repo: die Dateien herauslegen. Ohne git oder ohne Zweig passiert nichts.
export async function ausGitHolen(repo = ROOT, ordner = ORDNER()) {
  try {
    const stand = String(await git(repo, 'rev-parse', '-q', '--verify', ZWEIG)).trim();
    const merker = path.join(ordner, 'git-stand');
    if (fs.existsSync(merker) && fs.readFileSync(merker, 'utf8') === stand) return false;
    const manifest = await git(repo, 'cat-file', 'blob', `${stand}:latest.json`);
    const { datei } = JSON.parse(manifest);
    if (!DATEINAME.test(datei)) return false;
    fs.mkdirSync(ordner, { recursive: true });
    // erst die exe, dann die Beschreibung: sie zeigt nie auf etwas, das noch fehlt
    fs.writeFileSync(path.join(ordner, datei), await git(repo, 'cat-file', 'blob', `${stand}:${datei}`));
    fs.writeFileSync(path.join(ordner, 'latest.json.neu'), manifest);
    fs.renameSync(path.join(ordner, 'latest.json.neu'), path.join(ordner, 'latest.json'));
    fs.writeFileSync(merker, stand);
    for (const alt of fs.readdirSync(ordner)) if (alt !== datei && DATEINAME.test(alt)) fs.rmSync(path.join(ordner, alt), { force: true });
    return true;
  } catch { return false; }
}

// Sobald scripts/app-veroeffentlichen.js eine neue latest.json hinlegt, erfahren es die offenen Apps (index.js → SSE „update“).
// watchFile statt watch: geht auch, wenn es den Ordner noch nicht gibt, und bemerkt das Umbenennen beim Veröffentlichen.
let bekannt = neueste()?.version;
fs.watchFile(path.join(ORDNER(), 'latest.json'), { interval: 3000, persistent: false }, () => {
  const version = neueste()?.version;
  if (!version || version === bekannt) return;
  bekannt = version;
  bus.dispatchEvent(new Event('update'));
});

fs.watchFile(path.join(ORDNER(), 'latest-mac.json'), { interval: 3000, persistent: false }, (neu) => {
  if (neu.mtimeMs) bus.dispatchEvent(new Event('update'));
});

ausGitHolen();
setInterval(ausGitHolen, 15000).unref();

route('GET', '/api/app/neueste', ({ json }) => {
  const m = neueste();
  return m ? json(200, m) : json(404, { fehler: 'Noch keine App veröffentlicht' });
});

route('GET', '/api/app/neueste-mac', ({ json }) => {
  const m = neueste('latest-mac.json', MACNAME);
  return m ? json(200, m) : json(404, { fehler: 'Noch keine App veröffentlicht' });
});

// Nur eine Datei, die eine der Beschreibungen nennt: der Name aus der URL wird nie als Pfad benutzt.
route('GET', /^\/api\/app\/datei\/([^/]+)$/, ({ res, treffer, json }) => {
  const m = [neueste(), neueste('latest-mac.json', MACNAME)].find((x) => x?.datei === treffer[1]);
  if (!m) return json(404, { fehler: 'Diese Version gibt es nicht mehr' });
  const datei = path.join(ORDNER(), m.datei);
  let groesse;
  try { groesse = fs.statSync(datei).size; } catch { return json(404, { fehler: 'Datei fehlt auf dem Server' }); }
  res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': groesse, 'cache-control': 'no-store' });
  fs.createReadStream(datei).pipe(res);
});

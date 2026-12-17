// Dateimanager: dein Google Drive über rclone (Remote „gdrive:“, einrichten mit scripts/drive-einrichten.ps1).
// Liste, Ansehen/Herunterladen, Hochladen, Ordner anlegen, Umbenennen/Verschieben, Löschen (landet im Drive-Papierkorb).
import crypto from 'node:crypto';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { route, bus } from './router.js';
import { RCLONE, auswahl } from './cloud.js';
import { protokoll } from './store.js';

// der unter „Speicher verbinden“ gewählte, sonst KZ_DRIVE (in Tests ein lokaler Ordner) oder „gdrive:“
const remote = () => auswahl()?.remote || process.env.KZ_DRIVE || 'gdrive:';
const MAX_UPLOAD = 2 * 1024 ** 3;

const fehler = (text, status = 400) => Object.assign(new Error(text), { status });

// relativer Pfad im Drive, ohne „..“ und Steuerzeichen; nie mit „-“ am Anfang (wird an REMOTE gehängt)
export function relPfad(p) {
  const teile = String(p ?? '').replace(/\\/g, '/').split('/').filter((t) => t && t !== '.');
  if (teile.some((t) => t === '..' || /[\x00-\x1f]/.test(t))) throw fehler('Ungültiger Pfad');
  return teile.join('/');
}
const ziel = (rel) => { const r = remote(); return r.endsWith(':') ? r + rel : rel ? `${r}/${rel}` : r; };

// rclone ausführen, Ausgabe sammeln
function rclone(args, { eingabe, zeit = 120000, prozess } = {}) {
  return new Promise((ok, nein) => {
    const p = spawn(RCLONE, args, { windowsHide: true });
    prozess?.(p);
    let aus = '', err = '';
    p.stdout.on('data', (c) => (aus += c));
    p.stderr.on('data', (c) => (err += c));
    const t = setTimeout(() => p.kill(), zeit);
    p.on('error', (e) => { clearTimeout(t); nein(fehler(e.code === 'ENOENT' ? 'rclone ist nicht installiert' : e.message, 503)); });
    p.on('close', (code) => { clearTimeout(t); code === 0 ? ok(aus) : nein(rcloneFehler(err, code)); });
    p.stdin.on('error', () => {}); // rclone schließt die Eingabe früh (Fehler) → EPIPE darf den Server nicht beenden
    if (eingabe) eingabe.pipe(p.stdin); else p.stdin.end();
  });
}
function rcloneFehler(err, code) {
  if (/didn't find section in config/i.test(err)) return fehler('Noch kein Speicher verbunden: in der Weboberfläche unter „Dateien“ auf „Speicher verbinden“', 503);
  if (/not found|doesn't exist|directory not found|object not found/i.test(err)) return fehler('Nicht gefunden', 404);
  return fehler(`Speicher: ${err.trim().split('\n').at(-1) || `rclone Code ${code}`}`, 502);
}

// Ein dauerhaft laufendes rclone („rcd“) spart bei jedem Aufruf den Programmstart und das Auflösen des Pfads
// (Google Drive: rund 300 ms je Ordnerebene). Nur auf 127.0.0.1, das Passwort steht in der Umgebung, nie in der Befehlszeile
// (die kann jeder Benutzer des Servers lesen). Lesen und Schreiben im Speicher läuft darüber, Hoch- und Herunterladen
// weiter über eigene rclone-Aufrufe (Datenströme). Stirbt der Dienst, startet ihn der nächste Aufruf neu.
let dienst = null, dienstProzess = null;
const freierPort = () => new Promise((ok, nein) => {
  const s = net.createServer().once('error', nein);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); });
});
function dienstHolen() {
  if (dienst) return dienst;
  const d = dienst = (async () => {
    const port = await freierPort();
    const pass = crypto.randomBytes(24).toString('base64url');
    const p = dienstProzess = spawn(RCLONE, ['rcd', '--rc-addr', `127.0.0.1:${port}`], { windowsHide: true, stdio: 'ignore', env: { ...process.env, RCLONE_RC_USER: 'signalbox', RCLONE_RC_PASS: pass } });
    let tot = null;
    p.on('error', (e) => { tot = e; });
    p.on('exit', () => { tot ||= new Error('rclone beendet'); if (dienst === d) dienst = null; });
    p.unref();
    const x = { url: `http://127.0.0.1:${port}/`, auth: `Basic ${Buffer.from(`signalbox:${pass}`).toString('base64')}` };
    for (let i = 0; i < 100 && !tot; i++) { // höchstens 10 s
      if (await fetch(x.url + 'rc/noop', { method: 'POST', headers: { authorization: x.auth } }).then((r) => r.ok, () => false)) return x;
      await new Promise((r) => setTimeout(r, 100));
    }
    p.kill();
    throw tot?.code === 'ENOENT' ? fehler('rclone ist nicht installiert', 503) : fehler('Speicher: rclone startet nicht', 503);
  })();
  d.catch(() => { if (dienst === d) dienst = null; });
  return d;
}
// rclone mit beenden. Bei Signalen sorgen systemd (ganze Dienstgruppe) und Windows (Job-Objekt) dafür.
process.on('exit', () => dienstProzess?.kill());
// Ordner, die außerhalb der Signalbox umbenannt oder gelöscht wurden, merkt sich rclone sonst, solange es läuft
setInterval(() => { if (dienst) rc('fscache/clear').catch(() => {}); }, 10 * 60 * 1000).unref();

async function rc(befehl, werte = {}, zeit = 120000) {
  const d = await dienstHolen();
  const r = await fetch(d.url + befehl, { method: 'POST', headers: { authorization: d.auth, 'content-type': 'application/json' }, body: JSON.stringify(werte), signal: AbortSignal.timeout(zeit) })
    .catch((e) => { throw fehler(`Speicher: ${e.name === 'TimeoutError' ? 'keine Antwort' : 'Verbindung zu rclone abgebrochen'}`, 502); });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw rcloneFehler(String(j.error || ''), r.status);
  return j;
}
const liste = async (rel, opt = {}) => (await rc('operations/list', { fs: remote(), remote: rel, opt })).list || [];
const gibtEs = async (rel) => !!(await rc('operations/stat', { fs: remote(), remote: rel })).item;
const eltern = (rel) => rel.split('/').slice(0, -1).join('/');

// Ordner merken: jeder Abruf beim Speicher dauert einige hundert Millisekunden. Gemerkte Ordner kommen sofort und werden im Hintergrund erneuert,
// Unterordner werden vorausgeladen. Eine Änderung über die Signalbox vergisst nur die betroffenen Ordner; Änderungen von außen sieht man beim zweiten Öffnen.
const MERK_MS = Number(process.env.KZ_DRIVE_MERKEN_MS ?? 15 * 60 * 1000);
const merk = new Map(); // rel -> { zeit, eintraege }
const laufend = new Map(); // rel -> Promise
let stand = 0; // zählt Änderungen, damit eine ältere, noch laufende Abfrage nichts Veraltetes merkt
// geänderte Pfade: deren Ordner, sie selbst und alles darunter
function vergessen(...pfade) {
  stand++;
  for (const k of new Set([...merk.keys(), ...laufend.keys()])) {
    if (pfade.some((p) => k === eltern(p) || k === p || k.startsWith(p + '/'))) { merk.delete(k); laufend.delete(k); }
  }
}
bus.addEventListener('speicher', () => { stand++; merk.clear(); laufend.clear(); wartend = []; if (dienst) rc('fscache/clear').catch(() => {}); });

function ordnerHolen(rel) {
  if (laufend.has(rel)) return laufend.get(rel);
  const vorher = stand;
  const p = liste(rel).then((roh) => {
    const eintraege = roh.map((x) => ({ name: x.Name, ordner: !!x.IsDir, groesse: x.IsDir ? null : x.Size, typ: x.MimeType || null, geaendert: x.ModTime || null }))
      .sort((a, b) => (b.ordner - a.ordner) || a.name.localeCompare(b.name, 'de', { numeric: true, sensitivity: 'base' }));
    if (vorher === stand) merk.set(rel, { zeit: Date.now(), eintraege });
    return eintraege;
  }).finally(() => { if (laufend.get(rel) === p) laufend.delete(rel); });
  laufend.set(rel, p);
  return p;
}

const frisch = (rel) => { const m = merk.get(rel); return m && Date.now() - m.zeit < MERK_MS ? m : null; };

// höchstens 20 Unterordner, 3 gleichzeitig; Fehler zeigen sich erst beim echten Öffnen
let wartend = [], aktiv = 0;
function weiterladen() {
  while (aktiv < 3 && wartend.length) {
    const rel = wartend.shift();
    if (frisch(rel)) continue;
    aktiv++;
    ordnerHolen(rel).catch(() => {}).finally(() => { aktiv--; weiterladen(); });
  }
}
function vorausladen(rel, eintraege) {
  wartend = eintraege.filter((e) => e.ordner).slice(0, 20).map((e) => (rel ? `${rel}/${e.name}` : e.name));
  weiterladen();
}

route('GET', '/api/dateien', async ({ url, json }) => {
  const rel = relPfad(url.searchParams.get('pfad'));
  const m = frisch(rel);
  if (m && Date.now() - m.zeit > 10000) ordnerHolen(rel).catch(() => merk.delete(rel));
  const eintraege = m ? m.eintraege : await ordnerHolen(rel);
  vorausladen(rel, eintraege);
  return json(200, { pfad: rel, eintraege });
});

// Ansehen nur für harmlose Typen; alles andere (HTML, SVG, Skripte …) nur als Download, immer in einer Sandbox
const ANSEHEN = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.heic': 'image/heic',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.json': 'text/plain; charset=utf-8', '.csv': 'text/plain; charset=utf-8', '.log': 'text/plain; charset=utf-8' };

route('GET', '/api/dateien/laden', ({ url, res, json }) => {
  const rel = relPfad(url.searchParams.get('pfad'));
  if (!rel) return json(400, { fehler: 'Keine Datei angegeben' });
  return sendeDatei(res, rel, url.searchParams.has('inline'), json);
});

// Was zu einem Pfad im Drive gehört (Ordner? Größe?). Wirft 404, wenn es ihn nicht gibt.
export async function dateiInfo(rel) {
  const name = rel.split('/').pop();
  const x = (await liste(eltern(rel))).find((e) => e.Name === name);
  if (!x) throw fehler('Nicht gefunden', 404);
  return { name: x.Name, ordner: !!x.IsDir, groesse: x.IsDir ? null : x.Size };
}

// Alle Dateien in einem Ordner, auch in Unterordnern (für Freigabe-Links). Halbfertige Uploads zählen nicht.
export async function dateiListe(rel, max = 1000) {
  const vorne = rel ? rel.length + 1 : 0; // rclone nennt die Pfade ab der Wurzel des Speichers
  return (await liste(rel, { recurse: true, filesOnly: true })).filter((x) => !x.Name.includes('.kz-upload-'))
    .map((x) => ({ rel: x.Path.slice(vorne), name: x.Name, groesse: x.Size }))
    .sort((a, b) => a.rel.localeCompare(b.rel, 'de', { numeric: true, sensitivity: 'base' })).slice(0, max);
}

// Eine Datei aus dem Drive an den Browser schicken (Download oder, bei harmlosen Typen, Ansehen). `json(status, daten)` meldet Fehler.
export function sendeDatei(res, rel, ansehen, json) {
  const name = path.posix.basename(rel);
  const typ = ANSEHEN[path.extname(name).toLowerCase()];
  const inline = ansehen && typ;
  const p = spawn(RCLONE, ['cat', ziel(rel)], { windowsHide: true });
  let err = '';
  p.stderr.on('data', (c) => (err += c));
  // erst beim ersten Datenstück antworten, sonst würde ein Fehler als leere 200 enden
  p.stdout.once('data', (erstes) => {
    res.writeHead(200, {
      'content-type': typ || 'application/octet-stream',
      'content-disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`,
      'content-security-policy': 'sandbox', 'cache-control': 'private, no-store',
    });
    res.write(erstes);
    p.stdout.pipe(res, { end: false }); // Ende erst, wenn rclone erfolgreich fertig ist
  });
  res.on('close', () => p.kill());
  return new Promise((ok) => {
    p.on('error', (e) => { if (!res.headersSent) json(503, { fehler: e.code === 'ENOENT' ? 'rclone ist nicht installiert' : e.message }); ok(); });
    p.on('close', (code) => {
      // Fehler mitten im Download: Verbindung abbrechen, damit niemand eine halbe Datei für vollständig hält
      if (res.headersSent) { if (code === 0) res.end(); else res.destroy(); return ok(); }
      if (code === 0) { res.writeHead(200, { 'content-type': typ || 'application/octet-stream', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`, 'content-security-policy': 'sandbox' }); res.end(); } // leere Datei
      else { const e = rcloneFehler(err, code); json(e.status, { fehler: e.message }); }
      ok();
    });
  });
}

export const wegwerfen = (rel) => rc('operations/deletefile', { fs: remote(), remote: rel }).then(() => vergessen(rel)).catch(() => {});

// Den Rumpf einer Anfrage nach `rel` ins Drive schreiben. Gibt die Größe zurück, null wenn zu groß oder abgebrochen.
export async function speichern(req, rel, max) {
  req.langeErlaubt?.(); // ab hier darf die Anfrage länger als 5 Minuten dauern (Anmeldung oder PIN ist geprüft)
  // zu groß oder Verbindung weg: rclone hart beenden, sonst speichert es den halben Teil
  let n = 0, kind, abgebrochen = false;
  const abbrechen = () => { abgebrochen = true; kind?.kill('SIGKILL'); };
  req.on('data', (c) => { if ((n += c.length) > max) { abbrechen(); req.destroy(); } });
  req.on('aborted', abbrechen);
  // erst unter Zwischennamen, dann umbenennen: ein Abbruch zerstört nie eine vorhandene Datei gleichen Namens
  const tmp = `${rel}.kz-upload-${process.pid}-${Date.now()}`;
  const wegraeumen = () => rc('operations/deletefile', { fs: remote(), remote: tmp }).catch(() => {});
  try { await rclone(['rcat', ziel(tmp)], { eingabe: req, zeit: 6 * 60 * 60 * 1000, prozess: (p) => (kind = p) }); } catch (e) { if (!abgebrochen) { await wegraeumen(); throw e; } }
  if (abgebrochen) { await wegraeumen(); return null; }
  await bewegen(tmp, rel, false);
  vergessen(rel);
  return n;
}

// Rohdaten im Body: POST /api/dateien/hochladen?pfad=<ordner>&name=<datei>
route('POST', '/api/dateien/hochladen', async ({ url, req, json }) => {
  const ordner = relPfad(url.searchParams.get('pfad'));
  const name = relPfad(url.searchParams.get('name'));
  if (!name || name.includes('/')) return json(400, { fehler: 'Ungültiger Dateiname' });
  const rel = ordner ? `${ordner}/${name}` : name;
  if (Number(req.headers['content-length']) > MAX_UPLOAD) return json(413, { fehler: 'Datei zu groß (höchstens 2 GB)' });
  const n = await speichern(req, rel, MAX_UPLOAD);
  if (n === null) return json(413, { fehler: 'Hochladen abgebrochen (zu groß oder Verbindung weg)' });
  protokoll({ wer: 'ich', text: `Datei hochgeladen: ${rel}`, art: 'system' });
  return json(200, { ok: true, pfad: rel, groesse: n });
});

route('POST', '/api/dateien/ordner', async ({ body, json }) => {
  const rel = relPfad((await body()).pfad);
  if (!rel) return json(400, { fehler: 'Name fehlt' });
  await rc('operations/mkdir', { fs: remote(), remote: rel });
  vergessen(rel);
  return json(200, { ok: true, pfad: rel });
});

// Ordner mit allem darin oder eine einzelne Datei; Achtung: rclone überschreibt hier ein vorhandenes Ziel ohne zu fragen
const bewegen = (von, nach, ordner) => (ordner
  ? rc('sync/move', { srcFs: ziel(von), dstFs: ziel(nach), deleteEmptySrcDirs: true, createEmptySrcDirs: true }, 30 * 60 * 1000) // Speicher ohne eigenes Verschieben kopieren Datei für Datei
  : rc('operations/movefile', { srcFs: remote(), srcRemote: von, dstFs: remote(), dstRemote: nach }));

// Umbenennen und Verschieben (nach = neuer Pfad, auch in einem anderen Ordner)
route('POST', '/api/dateien/umbenennen', async ({ body, json }) => {
  const b = await body();
  const von = relPfad(b.von), nach = relPfad(b.nach);
  if (!von || !nach) return json(400, { fehler: 'Pfad fehlt' });
  if (von === nach) return json(200, { ok: true });
  if (nach.startsWith(von + '/')) return json(400, { fehler: 'Ein Ordner kann nicht in sich selbst verschoben werden' });
  // Ordner oder Datei? Steht meist schon in der gemerkten Liste, sonst beim Speicher nachfragen
  const gemerkt = frisch(eltern(von))?.eintraege.find((e) => e.name === von.split('/').pop());
  const ordner = gemerkt ? gemerkt.ordner : (await rc('operations/stat', { fs: remote(), remote: von })).item?.IsDir;
  if (ordner === undefined) return json(404, { fehler: 'Nicht gefunden' });
  // nichts überschreiben: direkt davor nachsehen (rclone selbst würde das Ziel ersetzen)
  if (await gibtEs(nach)) return json(409, { fehler: 'Das Ziel gibt es schon' });
  await bewegen(von, nach, ordner).finally(() => vergessen(von, nach));
  protokoll({ wer: 'ich', text: `${ordner ? 'Ordner' : 'Datei'} ${eltern(von) === eltern(nach) ? 'umbenannt' : 'verschoben'}: ${von} → ${nach}`, art: 'system' });
  return json(200, { ok: true, pfad: nach });
});

// Löschen: bei Google Drive, OneDrive und Dropbox landet es im Papierkorb, bei den anderen Speichern ist es endgültig weg
route('POST', '/api/dateien/loeschen', async ({ body, json }) => {
  const b = await body();
  const rel = relPfad(b.pfad);
  if (!rel) return json(400, { fehler: 'Das ganze Drive löschen geht nicht' });
  await rc(b.ordner ? 'operations/purge' : 'operations/deletefile', { fs: remote(), remote: rel }).finally(() => vergessen(rel));
  protokoll({ wer: 'ich', text: `${b.ordner ? 'Ordner' : 'Datei'} gelöscht: ${rel}`, art: 'system' });
  return json(200, { ok: true });
});

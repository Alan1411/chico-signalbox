// Dateimanager: dein Google Drive über rclone (Remote „gdrive:“, einrichten mit scripts/drive-einrichten.ps1).
// Liste, Ansehen/Herunterladen, Hochladen, Ordner anlegen, Umbenennen/Verschieben, Löschen (landet im Drive-Papierkorb).
import fs from 'node:fs';
import os from 'node:os';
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

// Ordner merken: jeder rclone-Aufruf dauert rund eine Sekunde. Gemerkte Ordner kommen sofort und werden im Hintergrund erneuert,
// Unterordner werden vorausgeladen. Änderungen über die Signalbox leeren alles; Änderungen von außen sieht man beim zweiten Öffnen.
const MERK_MS = Number(process.env.KZ_DRIVE_MERKEN_MS ?? 15 * 60 * 1000);
const merk = new Map(); // rel -> { zeit, eintraege }
const laufend = new Map(); // rel -> Promise
let stand = 0; // zählt Änderungen, damit eine ältere, noch laufende Abfrage nichts Veraltetes merkt
const vergessen = () => { stand++; merk.clear(); laufend.clear(); };
bus.addEventListener('speicher', () => { vergessen(); wartend = []; });

function ordnerHolen(rel) {
  if (laufend.has(rel)) return laufend.get(rel);
  const vorher = stand;
  const p = rclone(['lsjson', ziel(rel), '--max-depth', '1']).then((aus) => {
    const eintraege = JSON.parse(aus || '[]').map((x) => ({ name: x.Name, ordner: !!x.IsDir, groesse: x.IsDir ? null : x.Size, typ: x.MimeType || null, geaendert: x.ModTime || null }))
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
  const teile = rel.split('/');
  const name = teile.pop();
  const liste = JSON.parse(await rclone(['lsjson', ziel(teile.join('/')), '--max-depth', '1']) || '[]');
  const x = liste.find((e) => e.Name === name);
  if (!x) throw fehler('Nicht gefunden', 404);
  return { name: x.Name, ordner: !!x.IsDir, groesse: x.IsDir ? null : x.Size };
}

// Alle Dateien in einem Ordner, auch in Unterordnern (für Freigabe-Links). Halbfertige Uploads zählen nicht.
export async function dateiListe(rel, max = 1000) {
  const liste = JSON.parse(await rclone(['lsjson', ziel(rel), '-R', '--files-only']) || '[]');
  return liste.filter((x) => !x.Name.includes('.kz-upload-'))
    .sort((a, b) => a.Path.localeCompare(b.Path, 'de', { numeric: true, sensitivity: 'base' })).slice(0, max)
    .map((x) => ({ rel: x.Path, name: x.Name, groesse: x.Size }));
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

// Rohdaten im Body: POST /api/dateien/hochladen?pfad=<ordner>&name=<datei>
route('POST', '/api/dateien/hochladen', async ({ url, req, json }) => {
  const ordner = relPfad(url.searchParams.get('pfad'));
  const name = relPfad(url.searchParams.get('name'));
  if (!name || name.includes('/')) return json(400, { fehler: 'Ungültiger Dateiname' });
  const rel = ordner ? `${ordner}/${name}` : name;
  if (Number(req.headers['content-length']) > MAX_UPLOAD) return json(413, { fehler: 'Datei zu groß (höchstens 2 GB)' });
  // zu groß oder Verbindung weg: rclone hart beenden, sonst speichert es den halben Teil
  let n = 0, kind, abgebrochen = false;
  const abbrechen = () => { abgebrochen = true; kind?.kill('SIGKILL'); };
  req.on('data', (c) => { if ((n += c.length) > MAX_UPLOAD) { abbrechen(); req.destroy(); } });
  req.on('aborted', abbrechen);
  // erst unter Zwischennamen, dann umbenennen: ein Abbruch zerstört nie eine vorhandene Datei gleichen Namens
  const tmp = `${rel}.kz-upload-${process.pid}-${Date.now()}`;
  try { await rclone(['rcat', ziel(tmp)], { eingabe: req, zeit: 60 * 60 * 1000, prozess: (p) => (kind = p) }); } catch (e) { if (!abgebrochen) { await rclone(['deletefile', ziel(tmp)]).catch(() => {}); throw e; } }
  if (abgebrochen) {
    await rclone(['deletefile', ziel(tmp)]).catch(() => {});
    return json(413, { fehler: 'Hochladen abgebrochen (zu groß oder Verbindung weg)' });
  }
  await rclone(['moveto', ziel(tmp), ziel(rel)]);
  vergessen();
  protokoll({ wer: 'ich', text: `Datei hochgeladen: ${rel}`, art: 'system' });
  return json(200, { ok: true, pfad: rel, groesse: n });
});

route('POST', '/api/dateien/ordner', async ({ body, json }) => {
  const rel = relPfad((await body()).pfad);
  if (!rel) return json(400, { fehler: 'Name fehlt' });
  await rclone(['mkdir', ziel(rel)]);
  vergessen();
  return json(200, { ok: true, pfad: rel });
});

route('POST', '/api/dateien/umbenennen', async ({ body, json }) => {
  const b = await body();
  const von = relPfad(b.von), nach = relPfad(b.nach);
  if (!von || !nach) return json(400, { fehler: 'Pfad fehlt' });
  if (von === nach) return json(200, { ok: true });
  // nichts überschreiben
  // nur „nicht gefunden“ heißt frei; jeder andere Fehler bricht ab. --immutable: vorhandene Dateien nie überschreiben
  const da = await rclone(['lsjson', ziel(nach), '--max-depth', '0']).then((t) => JSON.parse(t || '[]').length > 0, (e) => { if (e.status === 404) return false; throw e; });
  if (da) return json(409, { fehler: 'Das Ziel gibt es schon' });
  await rclone(['moveto', '--immutable', ziel(von), ziel(nach)]).finally(vergessen);
  protokoll({ wer: 'ich', text: `Datei umbenannt: ${von} → ${nach}`, art: 'system' });
  return json(200, { ok: true, pfad: nach });
});

// Löschen: bei Google Drive, OneDrive und Dropbox landet es im Papierkorb, bei den anderen Speichern ist es endgültig weg
route('POST', '/api/dateien/loeschen', async ({ body, json }) => {
  const b = await body();
  const rel = relPfad(b.pfad);
  if (!rel) return json(400, { fehler: 'Das ganze Drive löschen geht nicht' });
  await rclone([b.ordner ? 'purge' : 'deletefile', ziel(rel)]).finally(vergessen);
  protokoll({ wer: 'ich', text: `${b.ordner ? 'Ordner' : 'Datei'} gelöscht: ${rel}`, art: 'system' });
  return json(200, { ok: true });
});

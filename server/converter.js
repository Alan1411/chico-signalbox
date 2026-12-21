// PDF → PNG oder Text, Audio/Video und Office für die Seite „Converter“ (poppler-utils auf dem Server). Bilder wandelt der Browser selbst um,
// die gehen nie zum Server. Die Datei liegt nur für den Aufruf in einem eigenen Temp-Ordner.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';
import { route } from './router.js';

const lauf = promisify(execFile);
export const PDF_MAX = 25 * 1024 * 1024;
export const SEITEN_MAX = 30;
let laeuft = 0;

// KZ_POPPLER nur für Tests: JSON-Liste, die vor die Argumente gestellt wird
const poppler = (name, args) => {
  const [exe, ...vorn] = process.env.KZ_POPPLER ? [...JSON.parse(process.env.KZ_POPPLER), name] : [name];
  return lauf(exe, [...vorn, ...args], { timeout: 60e3, maxBuffer: 5 * 1024 * 1024 });
};

route('POST', '/api/converter/pdf', async ({ req, res, url, json }) => {
  if (req.sitzung?.art === 'schluessel') return json(403, { fehler: 'Nur mit Browser- oder App-Anmeldung' });
  const als = url.searchParams.get('als');
  if (als !== 'png' && als !== 'txt') return json(400, { fehler: 'Unbekanntes Zielformat' });
  const zuGross = () => { res.setHeader('connection', 'close'); return json(413, { fehler: 'PDF zu groß (höchstens 25 MB)' }); };
  if (Number(req.headers['content-length']) > PDF_MAX) return zuGross();
  if (laeuft >= 2) return json(429, { fehler: 'Es wird gerade schon umgewandelt, gleich noch mal versuchen' });
  laeuft++;
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-conv-'));
  try {
    const teile = [];
    let n = 0;
    for await (const c of req) {
      if ((n += c.length) > PDF_MAX) return zuGross();
      teile.push(c);
    }
    const daten = Buffer.concat(teile);
    if (daten.subarray(0, 5).toString() !== '%PDF-') return json(400, { fehler: 'Das ist keine PDF-Datei' });
    const pdf = path.join(ordner, 'ein.pdf');
    fs.writeFileSync(pdf, daten);
    try {
      if (als === 'txt') return json(200, { text: (await poppler('pdftotext', ['-layout', '-l', String(SEITEN_MAX), pdf, '-'])).stdout });
      await poppler('pdftoppm', ['-png', '-scale-to', '2000', '-l', String(SEITEN_MAX), pdf, path.join(ordner, 'seite')]);
    } catch (e) {
      return json(400, { fehler: e.code === 'ENOENT' ? 'Auf dem Server fehlt poppler-utils' : 'PDF konnte nicht umgewandelt werden (beschädigt oder mit Passwort)' });
    }
    const seiten = fs.readdirSync(ordner).filter((f) => f.endsWith('.png')).sort().map((f) => fs.readFileSync(path.join(ordner, f)).toString('base64'));
    return json(200, { seiten });
  } finally {
    laeuft--;
    fs.rmSync(ordner, { recursive: true, force: true });
  }
});

// Audio, Video (ffmpeg) und Office → PDF (LibreOffice). Die Datei geht hoch, das Ergebnis kommt zurück, beides wird gleich gelöscht.
export const DATEI_MAX = 200 * 1024 * 1024;
const TON = ['mp3', 'wav', 'm4a', 'ogg', 'opus', 'flac'];
const FILM = ['mp4', 'webm', 'gif'];
const OFFICE = /\.(docx?|xlsx?|pptx?|odt|ods|odp|rtf|txt|csv)$/i;
// Nur echte Mediendateien lesen: keine Playlists, die auf andere Dateien oder ins Netz zeigen
const LESEN = ['-protocol_whitelist', 'file', '-format_whitelist', 'mov,mp3,wav,ogg,flac,aac,matroska,avi,gif,mpeg,mpegts,asf,aiff,amr'];
const EXTRA = {
  mp3: ['-vn', '-q:a', '2'], wav: ['-vn'], m4a: ['-vn', '-c:a', 'aac', '-b:a', '192k'], ogg: ['-vn', '-c:a', 'libvorbis', '-q:a', '5'],
  opus: ['-vn', '-c:a', 'libopus', '-b:a', '128k'], flac: ['-vn'],
  mp4: ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:a', 'aac'],
  webm: ['-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-c:a', 'libopus'], gif: ['-vf', 'fps=12,scale=640:-1:flags=lanczos', '-t', '30'],
};

// KZ_CONVERT nur für Tests: wie KZ_POPPLER
const werkzeug = (name, args, ordner) => {
  const [exe, ...vorn] = process.env.KZ_CONVERT ? [...JSON.parse(process.env.KZ_CONVERT), name] : [name];
  const env = { PATH: process.env.PATH, HOME: ordner, LANG: 'C.UTF-8', SystemRoot: process.env.SystemRoot };
  return lauf(exe, [...vorn, ...args], { timeout: 10 * 60e3, maxBuffer: 5 * 1024 * 1024, cwd: ordner, env });
};

route('POST', '/api/converter/datei', async ({ req, res, url, json }) => {
  if (req.sitzung?.art === 'schluessel') return json(403, { fehler: 'Nur mit Browser- oder App-Anmeldung' });
  const als = url.searchParams.get('als');
  const endung = path.extname(url.searchParams.get('name') || '').toLowerCase().replace(/[^.a-z0-9]/g, '');
  const office = als === 'pdf';
  if (!office && !TON.includes(als) && !FILM.includes(als)) return json(400, { fehler: 'Unbekanntes Zielformat' });
  if (office && !OFFICE.test(endung)) return json(400, { fehler: 'Diese Datei kann nicht zu PDF werden' });
  const zuGross = () => { res.setHeader('connection', 'close'); return json(413, { fehler: 'Datei zu groß (höchstens 200 MB)' }); };
  if (Number(req.headers['content-length']) > DATEI_MAX) return zuGross();
  if (laeuft >= 1) return json(429, { fehler: 'Es wird gerade schon umgewandelt, gleich noch mal versuchen' });
  laeuft += 2;
  let belegt = true;
  const frei = () => { if (belegt) { belegt = false; laeuft -= 2; } };
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-conv-'));
  try {
    const ein = path.join(ordner, `ein${endung}`);
    let n = 0;
    await pipeline(req, async function* (quelle) {
      for await (const c of quelle) {
        if ((n += c.length) > DATEI_MAX) throw Object.assign(new Error('Datei zu groß (höchstens 200 MB)'), { status: 413 });
        yield c;
      }
    }, fs.createWriteStream(ein));
    const aus = path.join(ordner, office ? 'ein.pdf' : `aus.${als}`);
    try {
      if (office) await werkzeug('soffice', ['--headless', `-env:UserInstallation=${pathToFileURL(path.join(ordner, 'profil'))}`, '--convert-to', 'pdf', '--outdir', ordner, ein], ordner);
      else await werkzeug('ffmpeg', ['-nostdin', '-v', 'error', ...LESEN, '-i', ein, ...EXTRA[als], aus], ordner);
      if (!fs.existsSync(aus)) throw new Error('keine Ausgabe');
    } catch (e) {
      const prog = office ? 'LibreOffice' : 'ffmpeg';
      return json(400, { fehler: e.code === 'ENOENT' ? `Auf dem Server fehlt ${prog}` : 'Umwandeln fehlgeschlagen (passt die Datei zum Zielformat?)' });
    }
    frei(); // vor dem Senden: sonst gilt die nächste Datei noch als „läuft schon“
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': fs.statSync(aus).size, 'cache-control': 'no-store' });
    await pipeline(fs.createReadStream(aus), res);
  } finally {
    frei();
    fs.rmSync(ordner, { recursive: true, force: true });
  }
});

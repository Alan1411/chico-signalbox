// PDF → PNG oder Text für die Seite „Converter“ (poppler-utils auf dem Server). Bilder wandelt der Browser selbst um,
// die gehen nie zum Server. Die Datei liegt nur für den Aufruf in einem eigenen Temp-Ordner.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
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

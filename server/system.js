// Routen, die den PC berühren: Ordner/VS Code/Terminal/Claude/Obsidian öffnen, Ordner wählen, Git-Infos,
// neue Projekte mit Notiz/Repo. Die eigentliche Arbeit macht amPc() – lokal direkt, auf dem VPS über die PC-Brücke.
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { route } from './router.js';
import { lesen, DATA, id } from './store.js';
import { ausfuehren } from './aktionen.js';
import { amPc } from './pc.js';

export { ausf } from './pc-funktionen.js';

// Obsidian-Vault zum Anlegen von Notizen: auf dem VPS der gesyncte Ordner (KZ_VAULT), sonst der PC-Pfad
const vaultHier = () => process.env.KZ_VAULT || lesen('einstellungen').daten.pfade.obsidianVault;

route('POST', '/api/oeffnen', async ({ body, json }) => {
  const { projekt, wie } = await body();
  const p = lesen('projekte').daten.projekte.find((x) => x.id === projekt);
  if (!p) return json(404, { fehler: 'Projekt nicht gefunden' });
  return json(200, await amPc('oeffnen', { wie, ordner: p.ordner, obsidian: p.obsidian, vault: lesen('einstellungen').daten.pfade.obsidianVault }));
});

route('POST', '/api/ordner-waehlen',async ({ json }) => json(200, await amPc('ordnerWaehlen', {}, 300000)));

route('GET', /^\/api\/git\/(.+)$/, async ({ treffer, json }) => {
  const p = lesen('projekte').daten.projekte.find((x) => x.id === treffer[1]);
  return json(200, p ? await amPc('git', { ordner: p.ordner }) : { git: null });
});

// Neues Projekt aus dem Formular, optional mit Obsidian-Notiz und Git-Repo
route('POST', '/api/projekt-anlegen', async ({ body, json }) => {
  const { felder, obsidianAnlegen, gitAnlegen } = await body();
  const hinweise = [];
  if (obsidianAnlegen) {
    const vault = vaultHier();
    const rel = felder.obsidian || `Projekte/${felder.name.replace(/[\\/:*?"<>|]/g, '-')}.md`;
    const ziel = path.resolve(vault, rel);
    const relativ = path.relative(path.resolve(vault), ziel);
    if (relativ.startsWith('..') || path.isAbsolute(relativ) || !/\.md$/i.test(ziel)) return json(400, { fehler: 'Die Obsidian-Notiz muss eine .md-Datei im Vault sein' });
    if (!fs.existsSync(ziel)) {
      fs.mkdirSync(path.dirname(ziel), { recursive: true });
      const heute = new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
      const tags = ['projekte', ...(String(felder.tags || '').split(',').map((t) => t.trim()).filter(Boolean))];
      fs.writeFileSync(ziel, `---\ntags: [${tags.join(', ')}]\n---\n# ${felder.name}\n\n${felder.beschreibung || ''}\n\n## Stand (${heute})\n- Status: ${felder.status || 'idee'}\n- Angelegt über die [[Kommandozentrale 2]]\n${felder.ordner ? `- Ordner: \`${felder.ordner}\`\n` : ''}\n## Nächster Schritt\n- ${felder.naechster || ''}\n`, 'utf8');
      hinweise.push(`Obsidian-Notiz angelegt: ${rel}`);
    } else hinweise.push(`Obsidian-Notiz gab es schon: ${rel}`);
    felder.obsidian = rel;
  }
  if (gitAnlegen) {
    if (!felder.ordner) return json(400, { fehler: 'Für ein Git-Repo braucht es einen Ordner' });
    try { hinweise.push((await amPc('gitInit', { ordner: felder.ordner })).hinweis); } catch (e) { hinweise.push(`Git-Repo nicht angelegt: ${e.message}`); }
  }
  const p = ausfuehren('projekt.neu', felder, 'ich');
  return json(200, { projekt: p, hinweise });
});

// Beliebige Datei in Originalqualität anhängen (Eingang): Rohdaten im Body, nichts wird umgerechnet oder verkleinert.
// POST /api/anhang/roh?name=IMG_1234.HEIC → data/anhaenge/datei-<id>-<name>. Größere Sachen gehören ins Drive (Dateien).
export const ANHANG_MAX = 250 * 1024 * 1024;
export function anhangName(roh) {
  let n = String(roh ?? '').split(/[\\/]/).pop().normalize('NFC').replace(/[\x00-\x1f<>:"|?*]/g, '_').trim().replace(/^\.+/, '');
  if (n.length > 120) { const e = path.extname(n).slice(0, 12); n = n.slice(0, 120 - e.length) + e; }
  return n || 'datei';
}
route('POST', '/api/anhang/roh', async ({ url, req, res, json }) => {
  const name = anhangName(url.searchParams.get('name'));
  if (Number(req.headers['content-length']) > ANHANG_MAX) return json(413, { fehler: 'Datei zu groß (höchstens 250 MB, größere Dateien über „Dateien“ ins Drive)' });
  const dir = path.join(DATA, 'anhaenge');
  fs.mkdirSync(dir, { recursive: true });
  const datei = `${id('datei')}-${name}`;
  const ziel = path.join(dir, datei);
  let n = 0;
  const zaehlen = async function* (quelle) {
    for await (const c of quelle) {
      if ((n += c.length) > ANHANG_MAX) throw Object.assign(new Error('Datei zu groß (höchstens 250 MB, größere Dateien über „Dateien“ ins Drive)'), { status: 413 });
      yield c;
    }
  };
  try { await pipeline(req, zaehlen, fs.createWriteStream(ziel)); } catch (e) { fs.rmSync(ziel, { force: true }); res.setHeader('connection', 'close'); throw e; }
  if (!n) { fs.rmSync(ziel, { force: true }); return json(400, { fehler: 'Die Datei ist leer' }); }
  return json(200, { pfad: `anhaenge/${datei}`, name, groesse: n });
});

// Bild als Data-URL hochladen → data/anhaenge/<id>.<ext>
route('POST', '/api/anhang', async ({ body, json }) => {
  const { dataUrl, ordner = '' } = await body();
  const m = /^data:image\/(png|jpeg|gif|webp);base64,(.+)$/.exec(dataUrl || '');
  if (!m) return json(400, { fehler: 'Kein Bild' });
  const unter = ordner === 'zw' ? 'zw' : '';
  const dir = path.join(DATA, 'anhaenge', unter);
  fs.mkdirSync(dir, { recursive: true });
  const name = `${id('bild')}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  fs.writeFileSync(path.join(dir, name), Buffer.from(m[2], 'base64'));
  return json(200, { pfad: `anhaenge/${unter ? unter + '/' : ''}${name}` });
});

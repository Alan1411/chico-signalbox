// Annahme vom Zwischenablage-Wächter (scripts/zwischenablage.ps1) und Aufräumen alter Bilder
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { route } from './router.js';
import { DATA, lesen } from './store.js';
import { ausfuehren } from './aktionen.js';
import { istGespeichertesPasswort } from './anmeldedaten.js';

const BILDER = () => path.join(DATA, 'anhaenge', 'zw');

route('POST', '/api/zwischenablage', async ({ body, json }) => {
  const { text, bild, app } = await body();
  const ein = lesen('einstellungen').daten.zwischenablage;
  if (!ein.aktiv) return json(200, { ignoriert: 'pausiert' });
  if (app && ein.ausgeschlosseneApps.some((a) => a.toLowerCase() === String(app).toLowerCase())) return json(200, { ignoriert: 'app ausgeschlossen' });
  if (bild) {
    const buf = Buffer.from(bild, 'base64');
    const hash = crypto.createHash('sha256').update(buf).digest('hex');
    fs.mkdirSync(BILDER(), { recursive: true });
    const datei = path.join(BILDER(), `${hash.slice(0, 16)}.png`);
    if (!fs.existsSync(datei)) fs.writeFileSync(datei, buf);
    const r = ausfuehren('zwischenablage.neu', { bild: `anhaenge/zw/${path.basename(datei)}`, hash, app }, 'ich');
    aufraeumen();
    return json(200, { ok: true, id: r.id });
  }
  // Passwort aus dem Tab „Anmeldedaten“ (Kopieren-Knopf) nie im Zwischenablage-Verlauf speichern
  if (istGespeichertesPasswort(text)) return json(200, { ignoriert: 'passwort' });
  return json(200, ausfuehren('zwischenablage.neu', { inhalt: text, app }, 'ich'));
});

// Bilder löschen, auf die kein Eintrag mehr zeigt
export function aufraeumen() {
  try {
    const { daten, fehler } = lesen('zwischenablage');
    if (fehler) return; // kaputte Datei: lieber nichts löschen
    const benutzt = new Set(daten.eintraege.map((e) => e.bild && path.basename(e.bild)).filter(Boolean));
    for (const f of fs.readdirSync(BILDER())) if (!benutzt.has(f)) fs.rmSync(path.join(BILDER(), f), { force: true });
  } catch {}
}
setInterval(aufraeumen, 10 * 60 * 1000).unref();

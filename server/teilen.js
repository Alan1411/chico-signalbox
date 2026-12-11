// Freigabe-Links: Dateien oder Ordner aus dem Google Drive in Originalqualität an andere schicken (ohne WhatsApp-Kompression).
// - Anlegen, Ansehen und Zurückziehen nur mit Anmeldung (/api/freigaben*), nie mit API-Schlüsseln (PC-Brücke, KIs).
// - Öffentlich ist nur /t/<Token>: die Seite (web/teilen.html, ausgeliefert von index.js), /t/<Token>/info und /t/<Token>/d.
//   Der Token hat 256 Bit Zufall, der Link läuft ab (höchstens 90 Tage) und lässt sich jederzeit zurückziehen.
// - data/freigaben.json steht bewusst nicht in DATEIEN (nie in /api/alles oder Live-Updates) und in keiner Sicherung.
//   Sie enthält die Token im Klartext, damit man einen Link später noch einmal kopieren kann.
import crypto from 'node:crypto';
import { route } from './router.js';
import { aendern, lesen, protokoll, id, jetzt } from './store.js';
import { relPfad, dateiInfo, dateiListe, sendeDatei } from './dateien.js';
import { zugriffMelden } from './meldungen.js';
import { clientIp } from './login.js';

const TAG = 24 * 3600 * 1000;
const MAX_TAGE = 90;
const fehler = (text, status = 400) => Object.assign(new Error(text), { status });

const lesenOderFehler = () => {
  const r = lesen('freigaben');
  if (r.fehler) throw new Error(r.fehler);
  return r.daten;
};
const abgelaufen = (e) => Date.parse(e.bis) <= Date.now();
const fuerListe = (e) => ({ id: e.id, token: e.token, name: e.name, ordner: e.ordner, erstellt: e.erstellt, bis: e.bis, downloads: e.downloads || 0, zuletzt: e.zuletzt || null, abgelaufen: abgelaufen(e) });
const ohneSchluessel = (req, json) => (req.sitzung?.art === 'schluessel' ? (json(403, { fehler: 'Freigabe-Links gibt es nur über die Oberfläche, nicht für API-Schlüssel' }), true) : false);

// ---- Verwaltung (mit Anmeldung) ----

route('GET', '/api/freigaben', ({ req, json }) => {
  if (ohneSchluessel(req, json)) return;
  // Abgelaufene bleiben noch eine Woche sichtbar (zum Erneuern), dann verschwinden sie
  return json(200, { eintraege: lesenOderFehler().eintraege.filter((e) => Date.parse(e.bis) > Date.now() - 7 * TAG).map(fuerListe).reverse() });
});

route('POST', '/api/freigaben', async ({ req, body, json }) => {
  if (ohneSchluessel(req, json)) return;
  const b = await body(1e5);
  const rel = relPfad(b.pfad);
  if (!rel) return json(400, { fehler: 'Das ganze Drive lässt sich nicht teilen' });
  const tage = Math.min(MAX_TAGE, Math.max(1, Math.round(Number(b.tage) || 7)));
  const info = await dateiInfo(rel); // gibt es das wirklich? Ordner oder Datei?
  const e = aendern('freigaben', (d) => {
    d.eintraege = d.eintraege.filter((x) => Date.parse(x.bis) > Date.now() - 30 * TAG); // sehr alte aufräumen
    const neu = { id: id('f'), token: crypto.randomBytes(32).toString('base64url'), pfad: rel, ordner: info.ordner, name: info.name, groesse: info.groesse,
      erstellt: jetzt(), bis: new Date(Date.now() + tage * TAG).toISOString(), downloads: 0, zuletzt: null };
    d.eintraege.push(neu);
    return neu;
  });
  protokoll({ wer: 'ich', text: `Freigabe-Link angelegt: „${e.name}“ (${tage} ${tage === 1 ? 'Tag' : 'Tage'})`, art: 'system' });
  zugriffMelden(req, 'Freigabe-Link angelegt', { schluessel: `freigabe|${req.sitzung?.id}|${e.id}`, zusatz: e.name, ip: clientIp(req) });
  return json(200, fuerListe(e));
});

route('POST', '/api/freigaben/loeschen', async ({ req, body, json }) => {
  if (ohneSchluessel(req, json)) return;
  const { id: wert } = await body(1e5);
  const e = aendern('freigaben', (d) => {
    const e = d.eintraege.find((x) => x.id === wert);
    if (!e) throw fehler('Freigabe nicht gefunden', 404);
    d.eintraege = d.eintraege.filter((x) => x !== e);
    return e;
  });
  protokoll({ wer: 'ich', text: `Freigabe-Link zurückgezogen: „${e.name}“`, art: 'system' });
  return json(200, { ok: true });
});

// ---- Öffentlich: /t/<Token>/info und /t/<Token>/d (die Seite selbst liefert index.js) ----

const TOKEN = /^\/t\/([A-Za-z0-9_-]{43})\/(info|d)$/;
const fehlversuche = new Map(); // IP → { n, seit }: Raten kostet Zeit
const FENSTER = 10 * 60 * 1000, MAX_FEHL = 30, MAX_GLEICHZEITIG = 6;
let aktiv = 0;
setInterval(() => { const t = Date.now(); for (const [ip, f] of fehlversuche) if (t - f.seit > FENSTER) fehlversuche.delete(ip); }, FENSTER).unref();

export async function teilenAnfrage(req, res, p, url, json) {
  const ip = clientIp(req);
  const f = fehlversuche.get(ip);
  if (f && Date.now() - f.seit < FENSTER && f.n >= MAX_FEHL) return json(429, { fehler: 'Zu viele Versuche – bitte später noch einmal' });
  const m = TOKEN.exec(p);
  const e = m && lesenOderFehler().eintraege.find((x) => x.token.length === m[1].length && crypto.timingSafeEqual(Buffer.from(x.token), Buffer.from(m[1])));
  if (!e) {
    const jetztMs = Date.now();
    const alt = fehlversuche.get(ip);
    fehlversuche.set(ip, alt && jetztMs - alt.seit < FENSTER ? { n: alt.n + 1, seit: alt.seit } : { n: 1, seit: jetztMs });
    return json(404, { fehler: 'Diesen Link gibt es nicht (mehr)' });
  }
  if (abgelaufen(e)) return json(410, { fehler: 'Dieser Link ist abgelaufen' });

  if (m[2] === 'info') {
    const dateien = e.ordner ? await dateiListe(e.pfad) : [{ rel: e.name, name: e.name, groesse: e.groesse }];
    return json(200, { name: e.name, ordner: e.ordner, bis: e.bis, dateien });
  }

  // Download oder Ansehen einer Datei
  let rel = e.pfad;
  if (e.ordner) {
    const datei = relPfad(url.searchParams.get('datei'));
    if (!datei) return json(400, { fehler: 'Keine Datei angegeben' });
    rel = `${e.pfad}/${datei}`;
  }
  if (aktiv >= MAX_GLEICHZEITIG) return json(503, { fehler: 'Gerade laden zu viele Leute – bitte gleich noch einmal' });
  aktiv++;
  try {
    await sendeDatei(res, rel, url.searchParams.has('ansehen'), json);
    // gezählt wird nur, was vollständig rausging (kein 404, kein abgebrochener Download)
    if (res.statusCode === 200 && res.writableEnded) aendern('freigaben', (d) => { const x = d.eintraege.find((y) => y.id === e.id); if (x) { x.downloads = (x.downloads || 0) + 1; x.zuletzt = jetzt(); } });
  } finally { aktiv--; }
}

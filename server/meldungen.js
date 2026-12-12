// Meldungen fürs Handy: der Server sammelt sie in data/meldungen.json, die App zeigt sie als Mitteilung
// (sofort, wenn sie offen ist, sonst bei der nächsten Hintergrundaktualisierung von iOS).
// Auslöser: Eingang erledigt (aktionen.js), kz melden, Token-Limit 80/100 %, PC-Brücke länger weg (pc.js).
import { KONFIG } from './konfig.js';
import { aendern, lesen, id, jetzt } from './store.js';
import { sicherheit } from './sicherheit.js';

const MAX = 200;
// Zusätzlich echte Push-Mitteilung über die App „ntfy“: Kanal aus Einstellungen → Sicherheit, sonst KZ_NTFY aus der .env.
const kanal = () => sicherheit().ntfy || process.env.KZ_NTFY || '';
const SYMBOL = { eingang: 'white_check_mark', frage: 'question', limit: 'warning', pc: 'computer', info: 'bell', angriff: 'rotating_light' };
/** Gibt null zurück, wenn ntfy die Meldung angenommen hat, sonst den Grund. */
export async function pushen(m) {
  const ziel = kanal();
  if (!ziel) return 'Kein ntfy-Kanal eingetragen';
  try {
    const u = new URL(ziel);
    const r = await fetch(u.origin, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(10000),
      body: JSON.stringify({ topic: u.pathname.slice(1), title: m.titel, message: m.text || m.titel, tags: [SYMBOL[m.art] || 'bell'] }) });
    if (!r.ok) throw new Error(`Antwort ${r.status}`);
    return null;
  } catch (e) { console.error('ntfy:', e.message); return `ntfy: ${e.message}`; }
}
const NAME = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity', get ich() { return KONFIG.name || 'Ich'; } };
export const werName = (w) => NAME[w] || w || 'Jemand';

// schluessel: dieselbe Meldung (z. B. „Codex Tageslimit 80 % am 23.10.“) kommt nur einmal
// max: längster Text (Standard 300 Zeichen; das Morgen-Briefing darf mehr)
export function melden({ titel, text = '', art = 'info', schluessel = null, max = 300 }) {
  try {
    const neu = aendern('meldungen', (d) => {
      if (schluessel && d.gesendet[schluessel]) return null;
      const m = { id: id('m'), zeit: jetzt(), titel: String(titel).slice(0, 80), text: String(text).slice(0, max), art };
      d.eintraege.push(m);
      if (d.eintraege.length > MAX) d.eintraege.splice(0, d.eintraege.length - MAX);
      if (schluessel) d.gesendet[schluessel] = m.zeit;
      // gemerkte Schlüssel nach 40 Tagen vergessen
      const alt = Date.now() - 40 * 864e5;
      for (const [k, z] of Object.entries(d.gesendet)) if (Date.parse(z) < alt) delete d.gesendet[k];
      return m;
    });
    if (neu) pushen(neu);
    return neu;
  } catch (e) { console.error('Meldung nicht gespeichert:', e.message); return null; }
}

// Alarm für geschützte Bereiche (Remote-Desktop, Anmeldedaten): sagt aufs Handy, wer wo zugegriffen hat.
// Nur im Internet-Betrieb (mit Anmeldung): lokal am PC ist man selbst der Einzige. `pause` verhindert Meldungsfluten,
// wenn dieselbe Sitzung dasselbe in kurzer Zeit mehrfach tut. Der Text nennt Gerät und IP, nie Dienste, Namen oder Passwörter.
const letzte = new Map(); // Schlüssel → ms
export function zugriffMelden(req, titel, { schluessel = titel, pause = 0, zusatz = '', ip = '' } = {}) {
  if (!req?.sitzung) return null;
  const jetztMs = Date.now();
  if (pause && jetztMs - (letzte.get(schluessel) || 0) < pause) return null;
  if (letzte.size > 500) for (const [k, t] of letzte) if (jetztMs - t > 3600e3) letzte.delete(k);
  letzte.set(schluessel, jetztMs);
  return melden({ titel, text: [zusatz, req.sitzung.name || 'Browser', ip && `IP ${ip}`].filter(Boolean).join(' · '), art: 'info' });
}

const p2 = (n) => String(n).padStart(2, '0');
const tagKey = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const zahl = (n) => Math.round(n).toLocaleString('de-DE');

// Token-Limits wie in der Web-App (Input + Output + Cache, Woche ab Montag), dazu das Codex-Limit laut Codex
export function limitsPruefen(t, zeit = new Date()) {
  const limits = lesen('einstellungen').daten.limits || {};
  const heute = tagKey(zeit);
  const ws = new Date(zeit); ws.setHours(0, 0, 0, 0); ws.setDate(ws.getDate() - ((ws.getDay() + 6) % 7));
  const woche = tagKey(ws);
  const v = {};
  for (const z of t?.zeilen || []) {
    const n = z[5] + z[6] + z[7] + z[8];
    const k = (v[z[2]] ||= { tag: 0, woche: 0 });
    if (z[0] === heute) k.tag += n;
    if (z[0] >= woche) k.woche += n;
  }
  for (const [ki, l] of Object.entries(limits)) {
    for (const art of ['tag', 'woche']) {
      const limit = Number(l?.[art]);
      if (!limit) continue;
      const wert = v[ki]?.[art] || 0;
      const stufe = wert >= limit ? 100 : wert >= 0.8 * limit ? 80 : 0;
      if (stufe) melden({
        titel: `${werName(ki)}: ${art === 'tag' ? 'Tageslimit' : 'Wochenlimit'} ${stufe} %`,
        text: `${zahl(wert)} von ${zahl(limit)} Tokens verbraucht`,
        art: 'limit', schluessel: `limit|${ki}|${art}|${art === 'tag' ? heute : woche}|${stufe}`,
      });
    }
  }
  const c = t?.quellen?.codex?.limit;
  if (c?.prozent >= 80) {
    const stufe = c.prozent >= 100 ? 100 : 80;
    melden({ titel: `Codex-Limit ${stufe} %`, text: `Laut Codex ${Math.round(c.prozent)} % des aktuellen Fensters verbraucht`, art: 'limit', schluessel: `codex|${c.reset || c.zeit}|${stufe}` });
  }
}

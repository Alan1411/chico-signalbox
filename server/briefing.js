// Morgen-Briefing: jeden Morgen eine Mitteilung aufs Handy mit dem, was heute und in den nächsten Tagen dran ist
// (Termine, Fristen & Abos, fällige Aufgaben, Bewerbungen, Eingang). Läuft nur auf dem Internet-Server (KZ_HOST), damit die
// alte Datenkopie am PC keine falschen Briefings schickt. Uhrzeit und An/Aus stehen in den Einstellungen (einstellungen.briefing).
// Pro Tag kommt höchstens eins: melden() merkt sich den Schlüssel briefing|<Datum> in meldungen.json (überlebt Neustarts).
import { lesen } from './store.js';
import { melden } from './meldungen.js';
import { route } from './router.js';
import { erinnerungen, tageZwischen } from '../web/bewerbungen-modell.js';
import { fristStand, wannText } from '../web/fristen-modell.js';

const ZONE = 'Europe/Berlin';
const FENSTER_MIN = 6 * 60; // später als 6 Stunden nach der Uhrzeit (z. B. Server war aus) lohnt sich ein „Morgen“-Briefing nicht mehr
const MAX_TEXT = 600;

export const heuteBerlin = (d = new Date()) => d.toLocaleDateString('sv-SE', { timeZone: ZONE });
const uhrBerlin = (d = new Date()) => d.toLocaleTimeString('de-DE', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' });
const kurzDatum = (iso) => iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.';
const euro = (n) => n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const mitRest = (liste, max) => (liste.length > max ? [...liste.slice(0, max), `+${liste.length - max} weitere`] : liste).join(', ');

function gelesen(name) {
  const r = lesen(name);
  if (r.fehler) throw new Error(r.fehler);
  return r.daten;
}

/** Der Text des Briefings für diesen Tag: { titel, text } oder null, wenn nichts ansteht. */
export function briefingBauen(heute = heuteBerlin()) {
  const zeilen = [];

  // 1. Termine heute und morgen (Gespräche, Vorstellungen) und Bewerbungen, die etwas brauchen
  const alle = erinnerungen(gelesen('bewerbungen').eintraege, heute);
  const termine = alle.filter((x) => x.s.art === 'termin' && tageZwischen(heute, String(x.s.datum).slice(0, 10)) <= 1)
    .map((x) => {
      const [tag, uhr] = String(x.s.datum).split('T');
      return `${tageZwischen(heute, tag) === 0 ? 'Heute' : 'Morgen'}${uhr ? ` ${uhr}` : ''}: ${x.e.firma}${x.e.status === 'Gespräch' ? ' (Gespräch)' : ''}`;
    });
  if (termine.length) zeilen.push(`Termine: ${mitRest(termine, 4)}`);

  // 2. Fristen & Abos: überfällig, heute und alles innerhalb des eingestellten Vorlaufs
  const fristen = gelesen('fristen').eintraege.map((e) => ({ e, s: fristStand(e, heute) }))
    .filter((x) => x.s.status === 'ueberfaellig' || x.s.status === 'bald')
    .sort((a, b) => a.s.datum.localeCompare(b.s.datum))
    .map(({ e, s }) => `${e.name} ${kurzDatum(s.datum)} (${wannText(s.tage)}${e.betrag ? `, ${euro(e.betrag)}` : ''})`);
  if (fristen.length) zeilen.push(`Fristen: ${mitRest(fristen, 5)}`);

  // 3. Aufgaben, die heute oder früher fällig waren
  const aufgaben = gelesen('projekte').projekte.filter((p) => !p.archiviert)
    .flatMap((p) => (p.aufgaben || []).filter((a) => !a.fertig && a.faellig && a.faellig <= heute).map((a) => ({ a, p })))
    .sort((x, y) => x.a.faellig.localeCompare(y.a.faellig))
    .map(({ a, p }) => `${a.text} (${p.name}${a.faellig < heute ? `, seit ${kurzDatum(a.faellig)}` : ''})`);
  if (aufgaben.length) zeilen.push(`Aufgaben: ${mitRest(aufgaben, 3)}`);

  // 4. Bewerbungen, bei denen man jetzt etwas tun sollte (Termine stehen schon oben)
  const ZIEL = { nachfassen: 'nachfassen', ergebnis: 'Ergebnis eintragen', zusage: 'antworten', rueckfrage: 'Rückfrage beantworten' };
  const bewerbungen = alle.filter((x) => ZIEL[x.s.art]).map((x) => `${x.e.firma} (${ZIEL[x.s.art]})`);
  if (bewerbungen.length) zeilen.push(`Bewerbungen: ${mitRest(bewerbungen, 4)}`);

  // 5. Eingang
  const neu = gelesen('eingang').eintraege.filter((e) => e.status === 'neu').length;
  if (neu) zeilen.push(`${neu} neu im Eingang`);

  if (!zeilen.length) return null;
  const tag = new Date(`${heute}T12:00:00Z`).toLocaleDateString('de-DE', { timeZone: 'UTC', weekday: 'short', day: '2-digit', month: '2-digit' });
  return { titel: `Briefing ${tag}`, text: zeilen.join('\n') };
}

// Schickt das Briefing jetzt. `test` schickt auch dann etwas, wenn nichts ansteht, und ohne Tagesschlüssel (beliebig oft).
export function briefingSenden({ heute = heuteBerlin(), test = false } = {}) {
  const b = briefingBauen(heute) || (test ? { titel: 'Briefing', text: 'Heute steht nichts an.' } : null);
  if (!b) return null;
  const m = melden({ titel: b.titel, text: b.text, art: 'info', schluessel: test ? null : `briefing|${heute}`, max: MAX_TEXT });
  return m ? { ...b, gesendet: true } : { ...b, gesendet: false }; // false: für heute schon geschickt
}

let letzterTag = null; // damit ein Tag ohne Briefing nicht jede Minute neu gerechnet wird
export function briefingPruefen(jetzt = new Date()) {
  const b = lesen('einstellungen').daten.briefing;
  if (!b?.aktiv) return null;
  const heute = heuteBerlin(jetzt);
  if (letzterTag === heute) return null;
  const [h, m] = String(b.uhrzeit || '07:30').split(':').map(Number);
  const [jh, jm] = uhrBerlin(jetzt).split(':').map(Number);
  const ab = (h || 0) * 60 + (m || 0), jetztMin = jh * 60 + jm;
  if (jetztMin < ab || jetztMin > ab + FENSTER_MIN) return null;
  letzterTag = heute;
  return briefingSenden({ heute });
}

export function briefingStarten() {
  setInterval(() => { try { briefingPruefen(); } catch (e) { console.error('Briefing:', e.message); } }, 60 * 1000).unref();
}

// Testknopf in den Einstellungen: schickt das Briefing sofort (auch wenn nichts ansteht) und zeigt den Text
route('POST', '/api/briefing/jetzt', ({ json }) => {
  const r = briefingSenden({ test: true });
  return json(200, { titel: r.titel, text: r.text });
});

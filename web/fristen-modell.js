// Fristen & Abos: Felder und Rechenregeln. Gemeinsam für den Server (Prüfung, Morgen-Briefing), die Web-Seite und die Tests;
// die Windows-App rechnet dasselbe in windows-app/src/fristen_modell.rs (mit denselben Testfällen).
//
// Eine Frist hat ein Datum (JJJJ-MM-TT). Wiederkehrende (monate > 0: Abos, Versicherung, Domain …) rollen von selbst weiter:
// angezeigt wird immer der nächste Termin ab heute. Einmalige (TÜV, Abgabe, Termin) bleiben „überfällig“, bis man sie erledigt.
import { tageZwischen, istDatum } from './bewerbungen-modell.js';

export { istDatum, tageZwischen };
export const FRIST_ARTEN = ['Abo', 'Fahrzeug', 'Vertrag', 'Server & Domain', 'Termin', 'Sonstiges'];
export const FRIST_RHYTHMEN = [[0, 'Einmalig'], [1, 'Monatlich'], [3, 'Vierteljährlich'], [6, 'Halbjährlich'], [12, 'Jährlich'], [24, 'Alle 2 Jahre']];
export const FRIST_MONATE = FRIST_RHYTHMEN.map(([m]) => m);
export const ERINNERUNG_STANDARD = 7; // so viele Tage vorher steht sie im Briefing und oben unter „Bald“

const p2 = (n) => String(n).padStart(2, '0');

/** Datum plus n Monate; der Tag bleibt, am Monatsende wird gekürzt (31.01. + 1 Monat = 28.02.). */
export function plusMonate(iso, n) {
  const [j, m, t] = iso.split('-').map(Number);
  const x = j * 12 + (m - 1) + n;
  const jahr = Math.floor(x / 12), monat = x % 12;
  const letzter = new Date(Date.UTC(jahr, monat + 1, 0)).getUTCDate();
  return `${jahr}-${p2(monat + 1)}-${p2(Math.min(t, letzter))}`;
}

/** Der Termin, der als Nächstes ansteht: bei wiederkehrenden der erste ab heute (immer vom Ursprungsdatum aus gerechnet), sonst das Datum selbst. */
export function naechsterTermin(e, heute) {
  const monate = Number(e.monate) || 0;
  if (!monate || !istDatum(e.datum) || e.datum >= heute) return e.datum;
  for (let k = 1; k < 2400; k++) {
    const d = plusMonate(e.datum, k * monate);
    if (d >= heute) return d;
  }
  return e.datum;
}

/** { datum, tage, status }: status = erledigt | ueberfaellig | bald | spaeter. `tage` ist negativ, wenn der Termin vorbei ist. */
export function fristStand(e, heute) {
  const datum = naechsterTermin(e, heute);
  const tage = tageZwischen(heute, datum);
  if (e.fertig) return { datum, tage, status: 'erledigt' };
  const vorlauf = e.erinnerung == null || e.erinnerung === '' ? ERINNERUNG_STANDARD : Number(e.erinnerung);
  return { datum, tage, status: tage < 0 ? 'ueberfaellig' : tage <= vorlauf ? 'bald' : 'spaeter' };
}

/** Alle Fristen mit Stand, nach Dringlichkeit: überfällig, bald, später (jeweils nach Datum), zuletzt erledigte. */
export function fristenSortiert(liste, heute) {
  const rang = { ueberfaellig: 0, bald: 1, spaeter: 2, erledigt: 3 };
  return liste.map((e) => ({ e, s: fristStand(e, heute) }))
    .sort((a, b) => rang[a.s.status] - rang[b.s.status] || a.s.datum.localeCompare(b.s.datum) || a.e.name.localeCompare(b.e.name, 'de'));
}

/** Feste Kosten der wiederkehrenden Fristen mit Betrag (ohne erledigte): { proMonat, proJahr, anzahl }. */
export function fixkosten(liste) {
  let proMonat = 0, anzahl = 0;
  for (const e of liste) {
    const monate = Number(e.monate) || 0, betrag = Number(e.betrag) || 0;
    if (!monate || !betrag || e.fertig) continue;
    proMonat += betrag / monate;
    anzahl++;
  }
  return { proMonat, proJahr: proMonat * 12, anzahl };
}

/** Kurzer Text, wann es so weit ist: „heute“, „morgen“, „in 5 Tagen“, „seit 3 Tagen überfällig“. */
export function wannText(tage) {
  if (tage == null) return '';
  if (tage === 0) return 'heute';
  if (tage === 1) return 'morgen';
  if (tage > 1) return `in ${tage} Tagen`;
  return `seit ${-tage} ${-tage === 1 ? 'Tag' : 'Tagen'} überfällig`;
}

export const rhythmusText = (monate) => FRIST_RHYTHMEN.find(([m]) => m === (Number(monate) || 0))?.[1] || 'Einmalig';

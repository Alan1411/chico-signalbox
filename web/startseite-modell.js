// Startseite (Übersicht) selbst zusammenstellen: welche Bausteine, in welcher Reihenfolge. Im Web stehen breite Karten (BREIT) oben, die übrigen nebeneinander darunter;
// die Spalten links/rechts nutzt nur noch die Windows-App.
// Einstellung `startseite = { kacheln: [...], links: [...], rechts: [...] }`; was in keiner Liste steht, ist ausgeblendet.
// Gemeinsam für die Web-Seite (seiten/uebersicht.js) und die Tests; die Windows-App liest dieselbe Einstellung (seiten/uebersicht.rs).

export const KACHELN = [
  ['tokens-heute', 'Tokens heute'], ['tokens-woche', 'Tokens diese Woche'], ['aufgaben', 'Offene Aufgaben'],
  ['projekte', 'Aktive Projekte'], ['eingang', 'Neu im Eingang'], ['rtk', 'Von rtk gespart'],
];
export const KARTEN = [['eingabe', 'Was soll Claude machen?'], ['tokens7', 'Tokens nach Projekt'], ['gerade', 'Gerade dran'], ['stunden', 'Wann gearbeitet wurde'], ['aenderungen', 'Letzte Änderungen']];
export const BREIT = ['eingabe', 'tokens7'];
export const STANDARD = { kacheln: [], links: ['eingabe', 'tokens7', 'gerade'], rechts: ['stunden', 'aenderungen'] };
export const NAMEN = Object.fromEntries([...KACHELN, ...KARTEN]);

// Gespeicherten Wert prüfen: nur bekannte Ids, jede höchstens einmal; fehlt er oder ist er kaputt, gilt STANDARD
export function startseite(roh) {
  if (!roh || typeof roh !== 'object' || !['kacheln', 'links', 'rechts'].some((k) => Array.isArray(roh[k]))) return structuredClone(STANDARD);
  const gesehen = new Set();
  const nur = (liste, erlaubt) => (Array.isArray(liste) ? liste : []).filter((id) => erlaubt.includes(id) && !gesehen.has(id) && gesehen.add(id));
  const karten = KARTEN.map((k) => k[0]);
  return { kacheln: nur(roh.kacheln, KACHELN.map((k) => k[0])), links: nur(roh.links, karten), rechts: nur(roh.rechts, karten) };
}

// Was gerade ausgeblendet ist (zum Wieder-Einblenden)
export function ausgeblendet(s) {
  const da = new Set([...s.kacheln, ...s.links, ...s.rechts]);
  return [...KACHELN, ...KARTEN].map((k) => k[0]).filter((id) => !da.has(id));
}

// Änderungen, immer mit einer Kopie: verschieben (schritt −1/+1), aus- und einblenden
// Nachbarn sind Bausteine derselben Reihe: Kacheln, breite Karten oder die Karten darunter (über die Spaltengrenze hinweg)
export function reihe(s, id) {
  if (s.kacheln.includes(id)) return s.kacheln;
  return [...s.links, ...s.rechts].filter((x) => BREIT.includes(x) === BREIT.includes(id));
}
export function verschieben(s, id, schritt) {
  const r = reihe(s, id), i = r.indexOf(id), andere = r[i + schritt];
  if (i < 0 || !andere) return structuredClone(s);
  const tausch = (x) => (x === id ? andere : x === andere ? id : x);
  return { kacheln: s.kacheln.map(tausch), links: s.links.map(tausch), rechts: s.rechts.map(tausch) };
}
export function ausblenden(s, id) {
  const n = structuredClone(s);
  for (const k of ['kacheln', 'links', 'rechts']) n[k] = n[k].filter((x) => x !== id);
  return n;
}
export function einblenden(s, id) {
  const n = ausblenden(s, id);
  if (KACHELN.some((k) => k[0] === id)) n.kacheln.push(id);
  else if (KARTEN.some((k) => k[0] === id)) (n.links.length <= n.rechts.length ? n.links : n.rechts).push(id);
  return n;
}

// Startseite (Übersicht) selbst zusammenstellen: welche Bausteine, in welcher Reihenfolge, in welcher Spalte.
// Einstellung `startseite = { kacheln: [...], links: [...], rechts: [...] }`; was in keiner Liste steht, ist ausgeblendet.
// Gemeinsam für die Web-Seite (seiten/uebersicht.js) und die Tests; die Windows-App liest dieselbe Einstellung (seiten/uebersicht.rs).

export const KACHELN = [
  ['tokens-heute', 'Tokens heute'], ['tokens-woche', 'Tokens diese Woche'], ['aufgaben', 'Offene Aufgaben'],
  ['projekte', 'Aktive Projekte'], ['eingang', 'Neu im Eingang'], ['rtk', 'Von rtk gespart'],
];
export const KARTEN = [['gerade', 'Gerade dran'], ['eingabe', 'Was soll Claude machen?'], ['tokens7', 'Tokens, letzte 7 Tage'], ['aenderungen', 'Letzte Änderungen']];
export const STANDARD = { kacheln: KACHELN.map((k) => k[0]), links: ['gerade', 'eingabe'], rechts: ['tokens7', 'aenderungen'] };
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

// Änderungen, immer mit einer Kopie: verschieben (schritt −1/+1 in der eigenen Liste), Spalte wechseln, aus- und einblenden
const listeVon = (s, id) => ['kacheln', 'links', 'rechts'].find((k) => s[k].includes(id));
export function verschieben(s, id, schritt) {
  const n = structuredClone(s), k = listeVon(n, id);
  if (!k) return n;
  const i = n[k].indexOf(id), j = i + schritt;
  if (j >= 0 && j < n[k].length) [n[k][i], n[k][j]] = [n[k][j], n[k][i]];
  return n;
}
export function spalteWechseln(s, id) {
  const n = structuredClone(s), k = listeVon(n, id);
  if (k !== 'links' && k !== 'rechts') return n;
  n[k] = n[k].filter((x) => x !== id);
  n[k === 'links' ? 'rechts' : 'links'].push(id);
  return n;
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

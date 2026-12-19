// Design-Dateien (designs/<id>.json): prüfen, ergänzen, Namen und Ids einordnen. Reine Rechenregeln ohne Browser,
// damit Web, Server-Liste und Tests dasselbe benutzen. Die Windows-App rechnet dasselbe in windows-app/src/design_datei.rs
// (mit denselben Testfällen). Eine Design-Datei ist nur Daten: nie Code, nie ein Pfad, nie eine Adresse.

export const FORMAT = 1;
export const MAX_BYTES = 16 * 1024;
export const MAX_DATEIEN = 50;
export const MAX_EIGENE = 100;
export const SPRACHEN = ['de', 'en', 'pl'];
export const EFFEKTE = ['keiner', 'koernung', 'glut', 'sterne', 'raster', 'winter', 'fusion'];
// Schriften für Titel (titel.schrift) und Fließtext (schrift): [Id, Name, Gruppe, CSS]. Alle liegen lokal in vendor/fonts (SIL OFL,
// @font-face in web/schriften.css), nur Georgia kommt vom System. Die Windows-App hat dieselbe Liste (DESIGN_SCHRIFTEN in theme.rs).
export const SCHRIFT_LISTE = [
  ['geist', 'Geist', 'Ohne Serifen', '"Geist", system-ui, sans-serif'],
  ['inter', 'Inter', 'Ohne Serifen', '"Inter", "Geist", system-ui, sans-serif'],
  ['manrope', 'Manrope', 'Ohne Serifen', '"Manrope", "Geist", system-ui, sans-serif'],
  ['dm-sans', 'DM Sans', 'Ohne Serifen', '"DM Sans", "Geist", system-ui, sans-serif'],
  ['outfit', 'Outfit', 'Ohne Serifen', '"Outfit", "Geist", system-ui, sans-serif'],
  ['space-grotesk', 'Space Grotesk', 'Ohne Serifen', '"Space Grotesk", "Geist", system-ui, sans-serif'],
  ['georgia', 'Georgia', 'Mit Serifen', 'Georgia, "DejaVu Serif", serif'],
  ['playfair', 'Playfair Display', 'Mit Serifen', '"Playfair Display", Georgia, serif'],
  ['lora', 'Lora', 'Mit Serifen', '"Lora", Georgia, serif'],
  ['fraunces', 'Fraunces', 'Mit Serifen', '"Fraunces", Georgia, serif'],
  ['unbounded', 'Unbounded', 'Auffällig', '"Unbounded", "Geist", system-ui, sans-serif'],
  ['syne', 'Syne', 'Auffällig', '"Syne", "Geist", system-ui, sans-serif'],
  ['bebas', 'Bebas Neue', 'Auffällig', '"Bebas Neue", "Geist", system-ui, sans-serif'],
  ['caveat', 'Caveat', 'Handschrift', '"Caveat", "Geist", cursive'],
  ['geist-mono', 'Geist Mono', 'Schreibmaschine', '"Geist Mono", Consolas, monospace'],
  ['jetbrains-mono', 'JetBrains Mono', 'Schreibmaschine', '"JetBrains Mono", "Geist Mono", Consolas, monospace'],
];
export const SCHRIFTEN = SCHRIFT_LISTE.map((s) => s[0]);
export const KURVEN = ['standard', 'sanft', 'expo', 'papier'];
export const RESERVIERT = ['tafel'];
export const FARBEN = ['bg', 'bg2', 'card', 'card2', 'hover', 'border', 'border2', 'text', 'text2', 'text3', 'accent', 'accent2', 'onAccent'];
const PFLICHT_FARBEN = ['bg', 'card', 'text', 'accent'];
const ID = /^[a-z0-9][a-z0-9-]{1,31}$/;
const HEX = /^#[0-9a-fA-F]{6}$/;

const ist = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
// Anzeigetext: kurz, ohne Steuerzeichen und ohne Zeichen, die in Seiten oder Pfaden Ärger machen
const text = (v, max) => {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, ' ').trim();
  if (!s || [...s].length > max || /[\u0000-\u001f\u007f<>"`\\]/.test(s)) return null;
  return s;
};

const zahl = (v, lo, hi, std, name, fehler) => {
  if (v === undefined || v === null) return std;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) { fehler.push(`${name}: Zahl von ${lo} bis ${hi} erwartet`); return std; }
  return v;
};
const wahl = (v, liste, std, name, fehler) => {
  if (v === undefined || v === null) return std;
  if (!liste.includes(v)) { fehler.push(`${name}: erlaubt sind ${liste.join(', ')}`); return std; }
  return v;
};
const schalter = (v, std, name, fehler) => {
  if (v === undefined || v === null) return std;
  if (typeof v !== 'boolean') { fehler.push(`${name}: true oder false erwartet`); return std; }
  return v;
};

const kanal = (hex, i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
// a + (b − a) · pct/100 je Farbkanal, ganzzahlig gerundet (Rust rechnet gleich)
export function mischen(a, b, pct) {
  let aus = '#';
  for (let i = 0; i < 3; i++) aus += Math.round(kanal(a, i) + ((kanal(b, i) - kanal(a, i)) * pct) / 100).toString(16).padStart(2, '0');
  return aus;
}
export const helligkeit = (hex) => 0.299 * kanal(hex, 0) + 0.587 * kanal(hex, 1) + 0.114 * kanal(hex, 2);

// Fehlende Farben aus den vier Pflichtfarben ableiten (nur für von Hand geschriebene Dateien; der Designer schreibt alle)
export function farbenAbleiten(f, hell) {
  const o = { ...f };
  o.bg2 = o.bg2 || o.bg;
  o.card2 = o.card2 || mischen(o.card, o.text, 6);
  o.hover = o.hover || mischen(o.card, o.text, 12);
  o.border = o.border || mischen(o.bg, o.text, 14);
  o.border2 = o.border2 || mischen(o.bg, o.text, 22);
  o.text2 = o.text2 || mischen(o.text, o.bg, 28);
  o.text3 = o.text3 || mischen(o.text, o.bg, 45);
  o.accent2 = o.accent2 || mischen(o.accent, hell ? '#000000' : '#ffffff', 20);
  o.onAccent = o.onAccent || (helligkeit(o.accent) > 140 ? '#000000' : '#ffffff');
  return o;
}

// Prüft eine geparste Datei. Liefert { ok: true, design } mit sauberem Ergebnis oder { ok: false, fehler: [...] }.
// Unbekannte Felder werden ignoriert und nicht übernommen.
export function designPruefen(roh) {
  const fehler = [];
  if (!ist(roh)) return { ok: false, fehler: ['Die Datei ist kein Design (ein JSON-Objekt wird erwartet)'] };
  if (roh.format !== FORMAT) fehler.push(`format: ${FORMAT} erwartet`);
  const id = typeof roh.id === 'string' ? roh.id : '';
  if (!ID.test(id)) fehler.push('id: nur a–z, 0–9 und Bindestrich, 2 bis 32 Zeichen, nicht am Anfang ein Bindestrich');
  else if (RESERVIERT.includes(id)) fehler.push(`id: „${id}“ ist reserviert`);

  const mehrsprachig = (v, name, max, pflicht) => {
    const aus = {};
    if (v === undefined && !pflicht) return aus;
    if (!ist(v)) { fehler.push(`${name}: Text je Sprache erwartet, z. B. { "de": "…", "en": "…" }`); return aus; }
    for (const [sp, t] of Object.entries(v)) {
      if (!SPRACHEN.includes(sp)) continue;
      const s = text(t, max);
      if (s) aus[sp] = s; else fehler.push(`${name}.${sp}: leer, zu lang (höchstens ${max}) oder mit unerlaubten Zeichen`);
    }
    if (pflicht && !Object.keys(aus).length) fehler.push(`${name}: mindestens ein Text in de, en oder pl`);
    return aus;
  };
  const name = mehrsprachig(roh.name, 'name', 40, true);
  const stichwort = mehrsprachig(roh.stichwort, 'stichwort', 60, false);
  let autor = '';
  if (roh.autor !== undefined && roh.autor !== '') { autor = text(roh.autor, 60) || ''; if (!autor) fehler.push('autor: leer, zu lang oder mit unerlaubten Zeichen'); }

  const hell = schalter(roh.hell, false, 'hell', fehler);
  let farben = {};
  if (!ist(roh.farben)) fehler.push('farben: Objekt mit Farben erwartet');
  else {
    for (const k of PFLICHT_FARBEN) if (roh.farben[k] === undefined) fehler.push(`farben.${k}: fehlt`);
    for (const k of FARBEN) {
      const v = roh.farben[k];
      if (v === undefined) continue;
      if (typeof v !== 'string' || !HEX.test(v)) fehler.push(`farben.${k}: Farbe im Format #rrggbb erwartet`);
      else farben[k] = v.toLowerCase();
    }
  }
  const t = ist(roh.titel) ? roh.titel : {};
  const titel = {
    schrift: wahl(t.schrift, SCHRIFTEN, 'geist', 'titel.schrift', fehler),
    groesse: zahl(t.groesse, 18, 44, 28, 'titel.groesse', fehler),
    groesseApp: t.groesseApp === undefined ? null : zahl(t.groesseApp, 16, 40, 26, 'titel.groesseApp', fehler),
    gewicht: wahl(t.gewicht, [300, 400, 500, 600, 700, 800], 600, 'titel.gewicht', fehler),
    abstand: zahl(t.abstand, -0.06, 0.1, 0, 'titel.abstand', fehler),
    grossbuchstaben: schalter(t.grossbuchstaben, false, 'titel.grossbuchstaben', fehler),
    kursiv: schalter(t.kursiv, false, 'titel.kursiv', fehler),
  };
  if (titel.groesseApp === null) titel.groesseApp = Math.max(16, Math.min(40, titel.groesse - 2));
  const e = ist(roh.ecken) ? roh.ecken : {};
  const ecken = { klein: zahl(e.klein, 0, 16, 4, 'ecken.klein', fehler), normal: zahl(e.normal, 0, 16, 6, 'ecken.normal', fehler), gross: zahl(e.gross, 0, 24, 10, 'ecken.gross', fehler) };
  const schrift = wahl(roh.schrift, SCHRIFTEN, 'geist', 'schrift', fehler); // Fließtext
  const pillen = schalter(roh.pillen, false, 'pillen', fehler);
  const b = ist(roh.bewegung) ? roh.bewegung : {};
  const bewegung = { dauer: zahl(b.dauer, 100, 1000, 300, 'bewegung.dauer', fehler), kurve: wahl(b.kurve, KURVEN, 'standard', 'bewegung.kurve', fehler) };
  const x = ist(roh.effekt) ? roh.effekt : {};
  const effekt = { art: wahl(x.art, EFFEKTE, 'keiner', 'effekt.art', fehler), glas: zahl(x.glas, 0, 70, 0, 'effekt.glas', fehler), schnee: schalter(x.schnee, false, 'effekt.schnee', fehler) };

  if (fehler.length) return { ok: false, fehler, id: ID.test(id) ? id : '' };
  farben = farbenAbleiten(farben, hell);
  return { ok: true, design: { format: FORMAT, id, name, stichwort, autor, hell, farben, schrift, titel, ecken, pillen, bewegung, effekt } };
}

// Name in der gewünschten Sprache (sonst de, en, pl, was da ist)
export function anzeigeText(feld, sprache) {
  if (!feld) return '';
  return feld[sprache] || feld.de || feld.en || feld.pl || Object.values(feld)[0] || '';
}

const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const klein = (s) => s.toLocaleLowerCase('de');
const ohneEingebaut = (d) => { const { eingebaut, ...rest } = d; return rest; };

// Neue Dateien in den Bestand einordnen. `dateien` = [{ name, roh }] (roh = geparstes JSON oder { fehler: '…' } bei unlesbaren Dateien),
// `bestand` = bereits vorhandene Designs (eingebaute mit `eingebaut: true`). Eingebaute werden nie überschrieben.
// Liefert { neu: [Design], bericht: [{ datei, art: 'uebernommen'|'umbenannt'|'uebersprungen', text }] }.
export function designsEinordnen(dateien, bestand, sprache = 'de') {
  const bericht = [];
  const neu = [];
  const eingebaut = new Set(bestand.filter((d) => d.eingebaut).map((d) => d.id));
  const alle = [...bestand];
  const eigene = bestand.filter((d) => !d.eingebaut).length;
  const frei = (id) => !alle.some((d) => d.id === id);
  const nameFrei = (n) => !alle.some((d) => Object.values(d.name).some((v) => klein(v) === klein(n)));
  let gezaehlt = 0;
  for (const { name: datei, roh } of dateien) {
    if (++gezaehlt > MAX_DATEIEN) { bericht.push({ datei, art: 'uebersprungen', text: `Zu viele Dateien auf einmal (höchstens ${MAX_DATEIEN})` }); continue; }
    if (roh && roh.fehler) { bericht.push({ datei, art: 'uebersprungen', text: roh.fehler }); continue; }
    const r = designPruefen(roh);
    if (!r.ok) { bericht.push({ datei, art: 'uebersprungen', text: `Ungültig: ${r.fehler.slice(0, 3).join('; ')}${r.fehler.length > 3 ? ` (+${r.fehler.length - 3} weitere)` : ''}` }); continue; }
    let d = r.design;
    if (eigene + neu.length >= MAX_EIGENE) { bericht.push({ datei, art: 'uebersprungen', text: `Schon ${MAX_EIGENE} eigene Designs, mehr passen nicht` }); continue; }
    const vorhanden = alle.find((a) => a.id === d.id);
    if (vorhanden && !vorhanden.eingebaut && gleich(ohneEingebaut(vorhanden), d)) {
      bericht.push({ datei, art: 'uebersprungen', text: `„${anzeigeText(d.name, sprache)}“ ist schon da (gleiche Datei)` });
      continue;
    }
    const notizen = [];
    if (vorhanden) {
      let n = 2;
      const stamm = d.id.slice(0, 28);
      while (!frei(`${stamm}-${n}`)) n++;
      notizen.push(`Id „${d.id}“ ${eingebaut.has(d.id) ? 'gehört einem eingebauten Design' : 'gibt es schon'}, jetzt „${stamm}-${n}“`);
      d = { ...d, id: `${stamm}-${n}` };
    }
    if (Object.values(d.name).some((v) => !nameFrei(v))) {
      let n = 2;
      const nenn = (k) => Object.fromEntries(Object.entries(d.name).map(([sp, v]) => [sp, `${[...v].slice(0, 40 - String(k).length - 3).join('')} (${k})`]));
      while (Object.values(nenn(n)).some((v) => !nameFrei(v))) n++;
      d = { ...d, name: nenn(n) };
      notizen.push(`Name gab es schon, jetzt „${anzeigeText(d.name, sprache)}“`);
    }
    alle.push({ ...d, eingebaut: false });
    neu.push(d);
    bericht.push({ datei, art: notizen.length ? 'umbenannt' : 'uebernommen', text: notizen.length ? notizen.join('; ') : `„${anzeigeText(d.name, sprache)}“ übernommen` });
  }
  return { neu, bericht };
}

// Bewegungskurven und Titelschriften als CSS (gleiche Werte wie in der Abfahrtstafel)
export const KURVE_CSS = {
  standard: 'cubic-bezier(.4, 0, .2, 1)',
  sanft: 'cubic-bezier(.22, 1, .36, 1)',
  expo: 'cubic-bezier(.19, 1, .22, 1)',
  papier: 'cubic-bezier(.44, 0, .56, 1)',
};
export const SCHRIFT_CSS = Object.fromEntries(SCHRIFT_LISTE.map(([id, , , css]) => [id, css]));

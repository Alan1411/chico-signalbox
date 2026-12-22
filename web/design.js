// Aussehen anwenden: Farbschema, Signalfarbe, Hintergrund und Durchsicht (Variablen in theme.css).
// Die Wahl kommt aus den Einstellungen; eine Kopie in localStorage verhindert das Aufblitzen beim Laden. Das eigene Bild bleibt nur auf diesem Gerät.
import { effektStarten, schneeStarten } from './look-effekte.js';
import { anzeigeText, designPruefen, KURVE_CSS, SCHRIFT_CSS } from './design-modell.js';
import { SPRACHE } from './sprache.js';

export const SCHEMEN = [['dunkel', 'Dunkel'], ['schwarz', 'Schwarz'], ['hell', 'Hell'], ['weiss', 'Weiß']];
export const AKZENTE = [['orange', 'Orange', '#ff4a1c'], ['blau', 'Blau', '#3d8bff'], ['gruen', 'Grün', '#22b56b'], ['violett', 'Violett', '#9a6bff'], ['pink', 'Pink', '#f0468f']];
export const HINTERGRUENDE = [['ton', 'Einfarbig'], ['verlauf', 'Farbverlauf'], ['raster', 'Raster'], ['bild', 'Eigenes Bild']];
export const SCHRIFTEN = [['tafel', 'Tafel'], ['system', 'System'], ['verdana', 'Verdana'], ['serif', 'Serifen'], ['mono', 'Schreibmaschine']];
export const istHell = (theme) => theme === 'hell' || theme === 'weiss';

// Ganze Designs (Einstellung `look`). Sie stehen als Dateien auf dem Server: eingebaute in designs/, eigene (Knopf „Designs einfügen“)
// in data/designs/. Die Abfahrtstafel ist das Original und bleibt im Code; Farbschema, Signalfarbe und Schriftart gelten nur für sie.
// Jedes andere Design bringt Farben, Titelschrift, Ecken, Bewegung und Effekt mit (Format und Prüfung: design-modell.js).
// Jedes Design außer der Tafel kann eine eigene Signal- und Schriftfarbe bekommen (Einstellung `lookFarben`, je Design { akzent, schrift } als #rrggbb);
// der bewegte Hintergrund dreht dann seinen Farbton mit (CSS hue-rotate, in der App dieselbe Matrix im Shader).
// vorschau: [Grund, Fläche, Schrift, Signal]
const TAFEL = { id: 'tafel', name: 'Abfahrtstafel', vorbild: 'Das Original', vorschau: ['#131517', '#1f2327', '#e7e9eb', '#ff4a1c'] };
// Eine Design-Datei als Eintrag der Liste (Name und Stichwort in der Sprache der Oberfläche)
export function lookAusDatei(d, eingebaut) {
  const f = d.farben;
  return { id: d.id, name: anzeigeText(d.name, SPRACHE), vorbild: anzeigeText(d.stichwort, SPRACHE), vorschau: [f.bg, f.card2, f.text, f.accent],
    effekt: d.effekt.art === 'keiner' ? undefined : d.effekt.art, glas: d.effekt.glas, schnee: d.effekt.schnee, hell: d.hell, datei: d, eingebaut };
}
export const LOOKS = [TAFEL];
const KASTEN = 'kz-looks';
const einsetzen = (liste) => { LOOKS.length = 0; LOOKS.push(TAFEL, ...liste); };
try { einsetzen((JSON.parse(localStorage.getItem(KASTEN)) || []).map((x) => lookAusDatei(x.d, x.e))); } catch {}
// Navigation (Einstellung `navigation`): Gleisleiste oben, Seitenleiste links oder rechts (mit Kategorien und vollen Namen), Leiste unten
export const NAVIGATION = [['oben', 'Oben'], ['links', 'Links'], ['rechts', 'Rechts'], ['unten', 'Unten']];
// Ohne Wahl gilt „Werkstatt“
export const STANDARD_LOOK = 'werkstatt';
export const lookVon = (id) => (vorschau && vorschau.id === id ? vorschau : LOOKS.find((l) => l.id === id) || LOOKS.find((l) => l.id === STANDARD_LOOK) || TAFEL);
let letzte = null;
// Vorschau im Designer (index.html?vorschau=1 im iframe): ein Design nur in dieser Seite zeigen, nichts in localStorage merken
const VORSCHAU = new URLSearchParams(location.search).has('vorschau');
let vorschau = null;
export function vorschauZeigen(d) {
  vorschau = lookAusDatei({ ...d, id: 'vorschau-design' }, false);
  designAnwenden(letzte || {});
}

// Designs vom Server holen (eingebaute ohne, eigene mit Anmeldung), merken und das gewählte Design neu anwenden
export async function looksLaden() {
  try {
    const roh = await fetch('/designs/index.json').then((r) => (r.ok ? r.json() : { designs: [] }));
    const eigene = VORSCHAU ? { eigene: null } : await fetch('/api/designs').then((r) => (r.ok ? r.json() : { eigene: null })).catch(() => ({ eigene: null }));
    const alt = LOOKS.filter((l) => !l.eingebaut && l.id !== 'tafel');
    const liste = [
      ...(roh.designs || []).map((d) => ({ d, e: true })),
      ...(eigene.eigene ? eigene.eigene : alt.map((l) => l.datei)).map((d) => ({ d, e: false })),
    ].filter((x) => designPruefen(x.d).ok);
    einsetzen(liste.map((x) => lookAusDatei(x.d, x.e)));
    if (!VORSCHAU) localStorage.setItem(KASTEN, JSON.stringify(liste));
    if (letzte) designAnwenden(letzte);
    window.dispatchEvent(new Event('kz-looks'));
  } catch { /* offline: der Zwischenspeicher bleibt */ }
}

export function designAnwenden(e) {
  letzte = e;
  if (vorschau) e = { ...e, look: vorschau.id, lookFarben: {} };
  const h = document.documentElement;
  const look = lookVon(e?.look);
  const eigen = look.id === 'tafel';
  const d = {
    look: look.id,
    theme: eigen ? e?.theme || 'dunkel' : look.hell ? 'hell' : 'dunkel',
    akzent: eigen ? e?.akzent || 'orange' : 'orange',
    hintergrund: eigen ? e?.hintergrund || 'ton' : 'ton',
    durchsicht: Math.min(70, Math.max(look.glas || 0, Number(e?.durchsicht) || 0)),
    schrift: eigen ? e?.schrift || 'tafel' : 'tafel',
    farben: eigen ? {} : lookFarbenVon(e, look.id),
  };
  h.dataset.look = d.look;
  h.dataset.nav = NAVIGATION.some(([id]) => id === e?.navigation) ? e.navigation : 'links';
  h.dataset.theme = d.theme;
  h.dataset.akzent = d.akzent;
  h.dataset.schrift = d.schrift;
  h.dataset.hintergrund = d.hintergrund;
  h.toggleAttribute('data-glas', d.durchsicht > 0);
  dateiAnwenden(h, eigen ? null : look.datei);
  const { akzent, schrift } = d.farben;
  const setz = (k, v) => { if (v) h.style.setProperty(k, v); }; // leer = Wert des Designs bleibt (dateiAnwenden hat vorher alles geräumt)
  setz('--accent', akzent);
  setz('--accent-2', akzent && `color-mix(in srgb, ${akzent} 80%, ${look.hell ? '#000' : '#fff'})`);
  setz('--focus', akzent && `color-mix(in srgb, ${akzent} 80%, ${look.hell ? '#000' : '#fff'})`);
  setz('--on-accent', akzent && (helligkeit(akzent) > 0.55 ? '#000000' : '#ffffff'));
  setz('--farbton', akzent && `${Math.round(farbton(akzent) - farbton(look.vorschau[3]))}deg`);
  setz('--text', schrift);
  setz('--text-2', schrift && `color-mix(in srgb, ${schrift} 72%, var(--bg))`);
  setz('--text-3', schrift && `color-mix(in srgb, ${schrift} 55%, var(--bg))`);
  h.style.setProperty('--deck', `${100 - d.durchsicht}%`);
  const bild = d.hintergrund === 'bild' && localStorage.getItem('kz-bild');
  if (bild) h.style.setProperty('--bild', `url("${bild}")`); else h.style.removeProperty('--bild');
  const syntax = document.getElementById('hljs-theme');
  if (syntax) syntax.href = `/vendor/hljs-${istHell(d.theme) ? 'light' : 'dark'}.css`;
  effektStarten(look.effekt);
  schneeStarten(look.schnee || e?.schnee === true);
  if (!VORSCHAU) localStorage.setItem('kz-design', JSON.stringify(d));
}

// Werte einer Design-Datei als CSS-Variablen und Merkmale an <html> (theme.css hat nur noch allgemeine Regeln dafür)
const DATEI_VARS = ['--bg', '--bg-2', '--card', '--card-2', '--hover', '--border', '--border-2', '--text', '--text-2', '--text-3', '--accent', '--accent-2', '--on-accent', '--focus',
  '--font', '--display', '--r-sm', '--r', '--r-lg', '--t', '--titel-groesse', '--titel-gewicht', '--titel-abstand', '--titel-stil', '--titel-gross', '--farbton'];
function dateiAnwenden(h, d) {
  for (const k of DATEI_VARS) h.style.removeProperty(k);
  for (const k of ['datei', 'pillen', 'effekt']) h.removeAttribute(`data-${k}`);
  if (!d) return;
  const f = d.farben, setz = (k, v) => v !== '' && h.style.setProperty(k, v);
  [['--bg', f.bg], ['--bg-2', f.bg2], ['--card', f.card], ['--card-2', f.card2], ['--hover', f.hover], ['--border', f.border], ['--border-2', f.border2],
    ['--text', f.text], ['--text-2', f.text2], ['--text-3', f.text3], ['--accent', f.accent], ['--accent-2', f.accent2], ['--on-accent', f.onAccent], ['--focus', f.accent2],
    ['--font', d.schrift && d.schrift !== 'geist' ? SCHRIFT_CSS[d.schrift] : ''], ['--display', SCHRIFT_CSS[d.titel.schrift]], ['--r-sm', `${d.ecken.klein}px`], ['--r', `${d.ecken.normal}px`], ['--r-lg', `${d.ecken.gross}px`],
    ['--t', `${d.bewegung.dauer}ms ${KURVE_CSS[d.bewegung.kurve]}`], ['--titel-groesse', `${d.titel.groesse}px`], ['--titel-gewicht', String(d.titel.gewicht)],
    ['--titel-abstand', `${d.titel.abstand}em`], ['--titel-stil', d.titel.kursiv ? 'italic' : 'normal'], ['--titel-gross', d.titel.grossbuchstaben ? 'uppercase' : 'none'],
  ].forEach(([k, v]) => setz(k, v));
  h.setAttribute('data-datei', '');
  h.toggleAttribute('data-pillen', d.pillen);
  h.dataset.effekt = d.effekt.art;
}

const HEX = /^#[0-9a-f]{6}$/i;
export function lookFarbenVon(e, id) {
  const f = e?.lookFarben?.[id] || {};
  return { akzent: HEX.test(f.akzent) ? f.akzent : '', schrift: HEX.test(f.schrift) ? f.schrift : '' };
}
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const helligkeit = (hex) => { const [r, g, b] = rgb(hex); return 0.299 * r + 0.587 * g + 0.114 * b; };
// Farbton in Grad (HSL), für hue-rotate des bewegten Hintergrunds
export function farbton(hex) {
  const [r, g, b] = rgb(hex);
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (!d) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

// Bild verkleinern und auf diesem Gerät merken (localStorage fasst nur wenige MB)
export async function bildMerken(datei) {
  const img = await createImageBitmap(datei);
  const f = Math.min(1, 1920 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * f);
  c.height = Math.round(img.height * f);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  localStorage.setItem('kz-bild', c.toDataURL('image/jpeg', 0.82));
}

try { designAnwenden(JSON.parse(localStorage.getItem('kz-design'))); } catch {}

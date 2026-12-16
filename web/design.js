// Aussehen anwenden: Farbschema, Signalfarbe, Hintergrund und Durchsicht (Variablen in theme.css).
// Die Wahl kommt aus den Einstellungen; eine Kopie in localStorage verhindert das Aufblitzen beim Laden. Das eigene Bild bleibt nur auf diesem Gerät.
import { effektStarten, schneeStarten } from './look-effekte.js';

export const SCHEMEN = [['dunkel', 'Dunkel'], ['schwarz', 'Schwarz'], ['hell', 'Hell'], ['weiss', 'Weiß']];
export const AKZENTE = [['orange', 'Orange', '#ff4a1c'], ['blau', 'Blau', '#3d8bff'], ['gruen', 'Grün', '#22b56b'], ['violett', 'Violett', '#9a6bff'], ['pink', 'Pink', '#f0468f']];
export const HINTERGRUENDE = [['ton', 'Einfarbig'], ['verlauf', 'Farbverlauf'], ['raster', 'Raster'], ['bild', 'Eigenes Bild']];
export const SCHRIFTEN = [['tafel', 'Tafel'], ['system', 'System'], ['verdana', 'Verdana'], ['serif', 'Serifen'], ['mono', 'Schreibmaschine']];
export const istHell = (theme) => theme === 'hell' || theme === 'weiss';

// Ganze Designs (Einstellung `look`). Jedes bringt eigene Farben, Schriften, Ecken, Bewegung und oft einen bewegten Hintergrund mit;
// Farbschema, Signalfarbe und Schriftart gelten nur für die „Abfahrtstafel“. Dieselben Werte stehen in windows-app/src/theme.rs (LOOKS).
// Jedes andere Design kann eine eigene Signal- und Schriftfarbe bekommen (Einstellung `lookFarben`, je Design { akzent, schrift } als #rrggbb);
// der bewegte Hintergrund dreht dann seinen Farbton mit (CSS hue-rotate, in der App dieselbe Matrix im Shader).
// vorschau: [Grund, Fläche, Schrift, Signal]
export const LOOKS = [
  { id: 'tafel', name: 'Abfahrtstafel', vorbild: 'Das Original', vorschau: ['#131517', '#1f2327', '#e7e9eb', '#ff4a1c'] },
  { id: 'werkstatt', name: 'Werkstatt', vorbild: 'Schwarz mit Filmkorn', vorschau: ['#000000', '#1a1a1a', '#e6e6e6', '#ff4d00'], effekt: 'koernung' },
  { id: 'sog', name: 'Sog', vorbild: 'Pink, große Buchstaben', vorschau: ['#000000', '#1a1a1a', '#efefef', '#ff98a2'] },
  { id: 'glut', name: 'Glut', vorbild: 'Glühender Verlauf', vorschau: ['#0b0605', '#3a1408', '#fff4ee', '#ff430a'], effekt: 'glut', glas: 45 },
  { id: 'nachtzug', name: 'Nachtzug', vorbild: 'Sternenhimmel', vorschau: ['#0a0f19', '#151e2e', '#f6f6f4', '#fa5532'], effekt: 'sterne', glas: 25 },
  { id: 'studio', name: 'Studio', vorbild: 'Pixel-Raster', vorschau: ['#181818', '#242424', '#dfdfdf', '#8b78ff'], effekt: 'raster', glas: 20 },
  { id: 'galerie', name: 'Galerie', vorbild: 'Serif, runde Karten', vorschau: ['#09090b', '#27272a', '#f4f4f5', '#3f6ff8'] },
  { id: 'papier', name: 'Papier', vorbild: 'Hell und kursiv', vorschau: ['#fcfcfa', '#ffffff', '#0a0a0a', '#0000ee'], hell: true },
  { id: 'winter', name: 'Winter', vorbild: 'Schneefall', vorschau: ['#0b1420', '#16243a', '#eef6ff', '#7cc8ff'], effekt: 'winter', glas: 25, schnee: true },
  { id: 'fusion', name: 'Fusion', vorbild: 'Alle 10 Seiten zusammen', vorschau: ['#07070c', '#15131f', '#f3f1ee', '#ff5a36'], effekt: 'fusion', glas: 40 },
];
// Navigation (Einstellung `navigation`): Gleisleiste oben, Seitenleiste links oder rechts (mit Kategorien und vollen Namen), Leiste unten
export const NAVIGATION = [['oben', 'Oben'], ['links', 'Links'], ['rechts', 'Rechts'], ['unten', 'Unten']];
// Ohne Wahl gilt „Werkstatt“
export const STANDARD_LOOK = 'werkstatt';
const lookVon = (id) => LOOKS.find((l) => l.id === id) || LOOKS.find((l) => l.id === STANDARD_LOOK);

export function designAnwenden(e) {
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
  h.dataset.nav = NAVIGATION.some(([id]) => id === e?.navigation) ? e.navigation : 'oben';
  h.dataset.theme = d.theme;
  h.dataset.akzent = d.akzent;
  h.dataset.schrift = d.schrift;
  h.dataset.hintergrund = d.hintergrund;
  h.toggleAttribute('data-glas', d.durchsicht > 0);
  const { akzent, schrift } = d.farben;
  const setz = (k, v) => (v ? h.style.setProperty(k, v) : h.style.removeProperty(k));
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
  localStorage.setItem('kz-design', JSON.stringify(d));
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

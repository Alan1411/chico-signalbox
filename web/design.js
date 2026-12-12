// Aussehen anwenden: Farbschema, Signalfarbe, Hintergrund und Durchsicht (Variablen in theme.css).
// Die Wahl kommt aus den Einstellungen; eine Kopie in localStorage verhindert das Aufblitzen beim Laden. Das eigene Bild bleibt nur auf diesem Gerät.
export const SCHEMEN = [['dunkel', 'Dunkel'], ['schwarz', 'Schwarz'], ['hell', 'Hell'], ['weiss', 'Weiß']];
export const AKZENTE = [['orange', 'Orange', '#ff4a1c'], ['blau', 'Blau', '#3d8bff'], ['gruen', 'Grün', '#22b56b'], ['violett', 'Violett', '#9a6bff'], ['pink', 'Pink', '#f0468f']];
export const HINTERGRUENDE = [['ton', 'Einfarbig'], ['verlauf', 'Farbverlauf'], ['raster', 'Raster'], ['bild', 'Eigenes Bild']];
export const SCHRIFTEN = [['tafel', 'Tafel'], ['system', 'System'], ['verdana', 'Verdana'], ['serif', 'Serifen'], ['mono', 'Schreibmaschine']];
export const istHell = (theme) => theme === 'hell' || theme === 'weiss';

export function designAnwenden(e) {
  const h = document.documentElement;
  const d = { theme: e?.theme || 'dunkel', akzent: e?.akzent || 'orange', hintergrund: e?.hintergrund || 'ton', durchsicht: Math.min(70, Math.max(0, Number(e?.durchsicht) || 0)), schrift: e?.schrift || 'tafel' };
  h.dataset.theme = d.theme;
  h.dataset.akzent = d.akzent;
  h.dataset.schrift = d.schrift;
  h.dataset.hintergrund = d.hintergrund;
  h.toggleAttribute('data-glas', d.durchsicht > 0);
  h.style.setProperty('--deck', `${100 - d.durchsicht}%`);
  const bild = d.hintergrund === 'bild' && localStorage.getItem('kz-bild');
  if (bild) h.style.setProperty('--bild', `url("${bild}")`); else h.style.removeProperty('--bild');
  const syntax = document.getElementById('hljs-theme');
  if (syntax) syntax.href = `/vendor/hljs-${istHell(d.theme) ? 'light' : 'dark'}.css`;
  localStorage.setItem('kz-design', JSON.stringify(d));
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

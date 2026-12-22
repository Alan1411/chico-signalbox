// Deutsch (Original), English, Polski. Die Seiten bleiben deutsch geschrieben; übersetzt wird beim Anzeigen:
// jeder Text und title/placeholder/aria-label, der in sprachen.json steht. Eigene Inhalte (Notizen, Code, Terminal) bleiben unberührt.
// Neuer Text in der Oberfläche = ein Eintrag in sprachen.json: "Deutsch": ["English", "Polski"], veränderliche Teile als {}.
export const SPRACHEN = [['de', 'Deutsch'], ['en', 'English'], ['pl', 'Polski']];
const gemerkt = localStorage.getItem('kz-sprache');
export const SPRACHE = gemerkt === 'de' || gemerkt === 'pl' ? gemerkt : 'en';
export const LOCALE = { de: 'de-DE', en: 'en-GB', pl: 'pl-PL' }[SPRACHE];

const i = SPRACHE === 'pl' ? 1 : 0;
const woerter = SPRACHE === 'de' ? {} : await fetch('/sprachen.json').then((r) => r.json()).catch(() => ({}));
const wort = (k) => (Object.hasOwn(woerter, k) ? woerter[k][i] : null);
const muster = Object.keys(woerter).filter((k) => k.includes('{}')).sort((a, b) => b.length - a.length)
  .map((k) => [new RegExp(`^${k.split('{}').map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.*?)')}$`), woerter[k][i], k.includes(' · ')]);

function ausMuster(s, mitPunkt) {
  for (const [re, ziel, punkt] of muster) {
    const m = punkt === mitPunkt && re.exec(s);
    if (m) { let n = 1; return ziel.replace(/\{\}/g, () => kern(m[n++] ?? '')); } // „Gesendet {}“ mit „vor 3 Tagen“ darin
  }
  return null;
}
function kern(s) {
  const direkt = wort(s);
  if (direkt != null) return direkt;
  if (s.includes(' · ')) { // zusammengesetzte Zeilen Stück für Stück, sonst griffe ein {} über mehrere Stücke
    const u = ausMuster(s, true) ?? s.split(' · ').map(kern).join(' · ');
    if (u !== s) return u;
  }
  const u = ausMuster(s, false);
  if (u != null) return u;
  // Zahlen und Satzzeichen am Rand gehören nicht zum Eintrag: „7 offene Aufgaben“, „3 von 12“, „Zertifikat ·“
  const [, vorn, mitte, hinten] = /^([\d.,:·$€%\s]*)(.*?)([\d.,:·$€%\s]*)$/.exec(s);
  return mitte && mitte !== s ? vorn + (wort(mitte) ?? mitte) + hinten : s;
}

export function t(s) {
  if (SPRACHE === 'de' || typeof s !== 'string') return s;
  const [, vorn, mitte, hinten] = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
  if (!mitte) return s;
  const glatt = mitte.replace(/\s+/g, ' ');
  const u = kern(glatt);
  return u === glatt ? s : vorn + u + hinten;
}

if (SPRACHE !== 'de') {
  const ATTR = ['title', 'placeholder', 'aria-label'];
  const ROH = 'textarea, code, pre, script, style, .markdown, .xterm, [data-roh]';
  const attribut = (el, a) => { const v = el.getAttribute(a); if (v) { const u = t(v); if (u !== v) el.setAttribute(a, u); } };
  const text = (n) => { const u = t(n.data); if (u !== n.data) n.data = u; }; // nur schreiben, wenn anders (sonst Endlosschleife)
  const baum = (n) => {
    if (n.nodeType === 3) { if (!n.parentElement?.closest(ROH)) text(n); return; }
    if (n.nodeType !== 1) return;
    ATTR.forEach((a) => attribut(n, a));
    if (!n.closest(ROH)) n.childNodes.forEach(baum);
  };
  new MutationObserver((liste) => {
    for (const m of liste) {
      if (m.type === 'childList') m.addedNodes.forEach(baum);
      else if (m.type === 'characterData') baum(m.target);
      else attribut(m.target, m.attributeName);
    }
  }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTR });
  baum(document.documentElement);
  for (const name of ['confirm', 'prompt', 'alert']) {
    const original = window[name].bind(window);
    window[name] = (frage, ...rest) => original(String(frage).split('\n').map(t).join('\n'), ...rest);
  }
}
document.documentElement.lang = SPRACHE;

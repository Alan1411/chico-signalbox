// Gemeinsame Helfer: Daten-Store, API, Formatierung (deutsch), Toasts, Router.
import { html, useState, useEffect } from '/vendor/preact-htm.js';
import { marked } from '/vendor/marked.esm.js';
import { t, SPRACHE, LOCALE } from './sprache.js';

// ---------- Formatierung ----------
const NF = new Intl.NumberFormat(LOCALE);
export const zahl = (n) => (n == null || Number.isNaN(n) ? '–' : NF.format(Math.round(n)));
export const prozent = (n, stellen = 0) => (n == null || !Number.isFinite(n) ? '–' : `${n.toLocaleString(LOCALE, { maximumFractionDigits: stellen })} %`);
// Dezimalzahl in Eingabefeldern: Punkt auf Englisch, sonst Komma (gelesen wird beides)
export const dezimal = (n) => (SPRACHE === 'en' ? String(n) : String(n).replace('.', ','));
export const euro = (n) => (n == null ? '–' : n.toLocaleString(LOCALE, { style: 'currency', currency: 'EUR', maximumFractionDigits: n < 10 ? 2 : 0 }));
export function kurz(n) {
  if (n == null) return '–';
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toLocaleString(LOCALE, { maximumFractionDigits: 1 })} ${t('Mrd.')}`;
  if (a >= 1e6) return `${(n / 1e6).toLocaleString(LOCALE, { maximumFractionDigits: 1 })} ${t('Mio.')}`;
  if (a >= 1e4) return `${(n / 1e3).toLocaleString(LOCALE, { maximumFractionDigits: 0 })} ${t('Tsd.')}`;
  return zahl(n);
}
const p2 = (n) => String(n).padStart(2, '0');
export function datum(iso) {
  if (!iso) return '–';
  const d = typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(iso + 'T00:00:00') : new Date(iso);
  return Number.isNaN(d.getTime()) ? '–' : `${p2(d.getDate())}.${p2(d.getMonth() + 1)}.${d.getFullYear()}`;
}
export function datumZeit(iso) {
  if (!iso) return '–';
  const d = new Date(iso);
  return `${datum(iso)}, ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}
export function relativ(iso) {
  if (!iso) return '–';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return t('gerade eben');
  if (s < 3600) return t(`vor ${Math.floor(s / 60)} Min.`);
  if (s < 86400) return t(`vor ${Math.floor(s / 3600)} Std.`);
  if (s < 86400 * 7) { const n = Math.floor(s / 86400); return t(n === 1 ? 'gestern' : `vor ${n} Tagen`); }
  return datum(iso);
}
// lokaler Tagesschlüssel JJJJ-MM-TT
export const tagKey = (d = new Date()) => { d = new Date(d); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
export function wochenStart(d = new Date()) { d = new Date(d); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; }
export function kw(d) { d = new Date(d); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7)); const w1 = new Date(d.getFullYear(), 0, 4); return 1 + Math.round(((d - w1) / 864e5 - 3 + ((w1.getDay() + 6) % 7)) / 7); }

// ---------- Metadaten ----------
export const KIS = [
  { id: 'claude', name: 'Claude' },
  { id: 'codex', name: 'Codex' },
  { id: 'antigravity', name: 'Antigravity' },
];
// 'ich' ist nur der interne Schlüssel für „der Mensch“; der angezeigte Name kommt aus config.json
export const WER = [{ id: 'ich', name: 'Ich' }, ...KIS];
export const werName = (w) => WER.find((x) => x.id === w)?.name || w || '–';
export const kiFarbe = (k) => `var(--ki-${k})`;
export const STATUS = [
  { id: 'idee', name: 'Idee', farbe: 'var(--st-idee)' },
  { id: 'läuft', name: 'Läuft', farbe: 'var(--st-laeuft)' },
  { id: 'pausiert', name: 'Pausiert', farbe: 'var(--st-pausiert)' },
  { id: 'wartet', name: 'Wartet', farbe: 'var(--st-wartet)' },
  { id: 'fertig', name: 'Fertig', farbe: 'var(--st-fertig)' },
];
export const PRIO = [
  { id: 'hoch', name: 'Hoch', farbe: 'var(--prio-hoch)' },
  { id: 'mittel', name: 'Mittel', farbe: 'var(--prio-mittel)' },
  { id: 'niedrig', name: 'Niedrig', farbe: 'var(--prio-niedrig)' },
];
// echte Farbwerte für Chart.js aus den CSS-Variablen
export const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
export const farbe = (v) => (v.startsWith('var(') ? cssVar(v.slice(4, -1)) : v);

// ---------- Daten-Store ----------
export const DATEIEN = ['projekte', 'eingang', 'ablage', 'zwischenablage', 'verlauf', 'einstellungen', 'meldungen', 'bewerbungen', 'fristen', 'chats'];
export const S = { geladen: false, fehler: {} };
const hoerer = new Set();
S.version = 0;
const melden = () => { S.version++; hoerer.forEach((f) => f()); };
export function useStore() {
  const [, set] = useState(0);
  useEffect(() => {
    const f = () => set((n) => n + 1);
    hoerer.add(f);
    // Daten können schon da sein, bevor sich die Komponente anmeldet → einmal nachziehen
    if (S.version !== versionBeimRender) f();
    return () => hoerer.delete(f);
  }, []);
  const versionBeimRender = S.version;
  return S;
}
function uebernehmen(name, r) {
  S[name] = r.daten;
  S.fehler[name] = r.fehler;
}
// Vorschau (index.html?vorschau=1, im Designer): erfundene Daten aus vorschau-daten.js, kein Server, kein Login, nichts wird gespeichert
export const VORSCHAU = new URLSearchParams(location.search).has('vorschau');
const NUR_VORSCHAU = 'Nur Vorschau: hier wird nichts gespeichert';
// fetch mit Weiterleitung zur Login-Seite, wenn die Anmeldung fehlt (Internet-Betrieb)
export async function holen(pfad, opt) {
  if (VORSCHAU) return new Response(JSON.stringify({ fehler: NUR_VORSCHAU }), { status: 503, headers: { 'content-type': 'application/json' } });
  const r = await fetch(pfad, opt);
  if (r.status === 401) { sessionStorage.setItem('kz-nach', location.hash); location.replace('/login.html'); throw new Error('Nicht angemeldet'); }
  return r;
}
export async function ladeAlles() {
  try {
    const r = VORSCHAU ? (await import('./vorschau-daten.js')).vorschauDaten() : await (await holen('/api/alles')).json();
    for (const n of DATEIEN) uebernehmen(n, r[n]);
    S.konfig = r.konfig || null;
    if (r.konfig?.name) WER[0].name = r.konfig.name;
    S.serverFehler = null;
    S.bruecke = VORSCHAU ? r.bruecke : await (await holen('/api/bruecke')).json().catch(() => null);
  } catch (e) { S.serverFehler = 'Server nicht erreichbar. Läuft start.bat?'; }
  S.geladen = true;
  melden();
}
export async function ladeDatei(name) {
  try { uebernehmen(name, await (await holen(`/api/daten/${name}`)).json()); melden(); } catch {}
}
export async function api(pfad, opt = {}) {
  const r = await holen(pfad, opt.body !== undefined ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(opt.body) } : undefined);
  const j = await r.json().catch(() => ({ fehler: `HTTP ${r.status}` }));
  if (j.gesperrt) dispatchEvent(new Event('kz-gesperrt')); // die Sperre ist zugefallen: Wächter (tresor.js) zeigt wieder das Entsperren
  if (!r.ok || j.fehler) throw new Error(j.fehler || `HTTP ${r.status}`);
  return j;
}
// Dateigröße für Menschen (1,5 MB)
export function groesse(n) {
  if (n == null || n < 0) return '–';
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${zahl(n / 1024)} KB`;
  const f = (x) => x.toLocaleString(LOCALE, { maximumFractionDigits: 1 });
  return n < 1024 ** 3 ? `${f(n / 1024 ** 2)} MB` : `${f(n / 1024 ** 3)} GB`;
}
// Datei im Original (Rohdaten, nichts wird umgerechnet) ins Drive hochladen, mit Fortschritt (XHR, weil fetch keinen Upload-Fortschritt kennt)
export function dateiHochladen(ordner, f, fortschritt) {
  return new Promise((ok, nein) => {
    if (VORSCHAU) return nein(new Error(NUR_VORSCHAU));
    const x = new XMLHttpRequest();
    x.open('POST', `/api/dateien/hochladen?pfad=${encodeURIComponent(ordner)}&name=${encodeURIComponent(f.name)}`);
    x.setRequestHeader('content-type', 'application/octet-stream');
    x.upload.onprogress = (e) => e.lengthComputable && fortschritt?.(Math.round((e.loaded / e.total) * 100));
    x.onload = () => {
      if (x.status === 401) return location.replace('/login.html');
      if (x.status < 300) return ok();
      let text; try { text = JSON.parse(x.responseText).fehler; } catch {}
      nein(new Error(text || `Fehler ${x.status}`));
    };
    x.onerror = () => nein(new Error('Verbindung weg'));
    x.send(f);
  });
}
const DATEI_VON = { chat: 'chats', bewerbung: 'bewerbungen', frist: 'fristen',projekt: 'projekte', aufgabe: 'projekte', eingang: 'eingang', ablage: 'ablage', zwischenablage: 'zwischenablage', einstellungen: 'einstellungen', verlauf: 'verlauf' };
export async function aktion(typ, daten = {}) {
  if (VORSCHAU) {
    // Einstellungen (z. B. Startseite anpassen) lassen sich in der Vorschau ausprobieren, nur im Speicher dieser Seite
    if (typ === 'einstellungen.update') { S.einstellungen = { ...S.einstellungen, ...daten.patch }; melden(); return S.einstellungen; }
    toast(NUR_VORSCHAU); return null;
  }
  try {
    const r = await api('/api/aktion', { body: { typ, daten, wer: 'ich' } });
    await ladeDatei(DATEI_VON[typ.split('.')[0]]);
    if (typ !== 'einstellungen.update') ladeDatei('verlauf');
    return r.ergebnis;
  } catch (e) { toast(e.message, { fehler: true }); throw e; }
}

// Live-Updates
export function verbindeLive() {
  if (VORSCHAU) return;
  const es = new EventSource('/api/events');
  es.addEventListener('aenderung', async (ev) => {
    const { datei, extern, wer } = JSON.parse(ev.data);
    // neue Meldung (die auch aufs Handy geht) direkt als Hinweis zeigen
    if (datei === 'meldungen') {
      const vorher = S.meldungen?.eintraege.at(-1)?.id;
      await ladeDatei('meldungen');
      const m = S.meldungen?.eintraege.at(-1);
      if (m && m.id !== vorher) toast(`${m.titel}${m.text ? `: ${m.text}` : ''}`);
      return;
    }
    ladeDatei(datei);
    if (extern && datei !== 'zwischenablage') {
      const w = wer && wer !== 'ich' ? werName(wer) : 'Jemand';
      toast(`${w} hat ${datei}.json geändert`, { f: wer ? kiFarbe(wer) : undefined });
    }
  });
  es.addEventListener('tokens', () => { if (S.tokens) ladeTokens(); });
  es.addEventListener('bruecke', (ev) => { S.bruecke = JSON.parse(ev.data); melden(); });
  es.onerror = () => { S.offline = true; melden(); };
  es.onopen = () => { if (S.offline) { S.offline = false; ladeAlles(); } };
}

// ---------- Tokens (vom Server zusammengefasst) ----------
let tokensLaeuft = null;
export function ladeTokens() {
  tokensLaeuft ||= (VORSCHAU ? import('./vorschau-daten.js').then((m) => m.vorschauTokens()) : holen('/api/tokens').then((r) => r.json()))
    .then((t) => { S.tokens = t; }).catch((e) => { S.tokens = { fehler: `Tokens nicht ladbar: ${e.message}`, zeilen: [], quellen: {} }; })
    .finally(() => { tokensLaeuft = null; melden(); });
  return tokensLaeuft;
}
const OHNE_TOKENS = { aus: true, zeilen: [], rtk: [], quellen: {} };
export function useTokens() {
  useStore();
  const aus = S.konfig?.module?.tokens === false;
  useEffect(() => { if (S.geladen && !aus && !S.tokens) ladeTokens(); }, [S.geladen]);
  return aus ? OHNE_TOKENS : S.tokens;
}
// Zeile: [tag, stunde, ki, modell, projekt, input, output, cacheWrite, cacheRead, anfragen]
export const T = { tag: 0, stunde: 1, ki: 2, modell: 3, projekt: 4, in: 5, out: 6, cw: 7, cr: 8, n: 9 };
export const summe = (z) => z[T.in] + z[T.out] + z[T.cw] + z[T.cr];

// Verbrauch heute / diese Woche (Mo bis heute) / gleiche Spanne letzte Woche, pro KI und gesamt
export function verbrauch(t) {
  const heute = tagKey();
  const ws = wochenStart();
  const wsKey = tagKey(ws);
  const vws = new Date(ws); vws.setDate(vws.getDate() - 7);
  const vwEnde = new Date(); vwEnde.setDate(vwEnde.getDate() - 7);
  const vwsKey = tagKey(vws), vweKey = tagKey(vwEnde);
  const r = { heute: 0, woche: 0, vorwoche: 0, ki: {} };
  for (const z of t?.zeilen || []) {
    const n = summe(z);
    const k = (r.ki[z[T.ki]] ||= { heute: 0, woche: 0 });
    if (z[T.tag] === heute) { r.heute += n; k.heute += n; }
    if (z[T.tag] >= wsKey) { r.woche += n; k.woche += n; }
    if (z[T.tag] >= vwsKey && z[T.tag] <= vweKey) r.vorwoche += n;
  }
  return r;
}
// Limit-Warnungen: ab 80 % gelb, ab 100 % rot
export function limitWarnungen(t, einst) {
  const v = verbrauch(t);
  const w = [];
  for (const [ki, l] of Object.entries(einst?.limits || {})) {
    for (const [art, name] of [['tag', 'Tageslimit'], ['woche', 'Wochenlimit']]) {
      const limit = Number(l?.[art]);
      if (!limit) continue;
      const wert = v.ki[ki]?.[art === 'tag' ? 'heute' : 'woche'] || 0;
      const anteil = wert / limit;
      if (anteil >= 0.8) w.push({ ki, art, name, wert, limit, anteil, rot: anteil >= 1 });
    }
  }
  return w;
}

// ---------- Toasts ----------
export const toasts = [];
export function toast(text, { f, fehler } = {}) {
  const t = { id: Math.random(), text, f: fehler ? 'var(--danger)' : f };
  toasts.push(t);
  melden();
  setTimeout(() => { toasts.splice(toasts.indexOf(t), 1); melden(); }, fehler ? 6000 : 3500);
}

// ---------- Router (Hash) ----------
export function useRoute() {
  const [r, set] = useState(location.hash.slice(1) || '/');
  useEffect(() => { const f = () => set(location.hash.slice(1) || '/'); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return r;
}
export const geh = (pfad) => { location.hash = pfad; };

// ---------- Markdown ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const sicher = (u) => (/^(https?:|mailto:|obsidian:|#|\/)/i.test(String(u || '').trim()) ? String(u).trim() : '#');
marked.use({
  renderer: {
    html: ({ text }) => esc(text),
    link({ href, title, tokens }) {
      return `<a href="${esc(sicher(href))}"${title ? ` title="${esc(title)}"` : ''} target="_blank" rel="noopener noreferrer">${this.parser.parseInline(tokens)}</a>`;
    },
    image: ({ href, text }) => `<img src="${esc(sicher(href))}" alt="${esc(text)}" style="max-width:100%">`,
    code({ text, lang }) {
      const hl = window.hljs;
      let inner = esc(text);
      try { if (hl) inner = lang && hl.getLanguage(lang) ? hl.highlight(text, { language: lang }).value : hl.highlightAuto(text).value; } catch {}
      return `<pre><code class="hljs">${inner}</code></pre>`;
    },
  },
});
export const md = (text) => marked.parse(String(text || ''));
export function Markdown({ text }) {
  return html`<div class="markdown" dangerouslySetInnerHTML=${{ __html: md(text) }} />`;
}
export function hervorheben(code, sprache) {
  const hl = window.hljs;
  try { if (hl) return sprache && hl.getLanguage(sprache) ? hl.highlight(code, { language: sprache }).value : hl.highlightAuto(code).value; } catch {}
  return esc(code);
}

export async function kopieren(text) {
  try { await navigator.clipboard.writeText(text); toast('In die Zwischenablage kopiert'); } catch { toast('Kopieren nicht möglich', { fehler: true }); }
}

export function projektVon(id) { return S.projekte?.projekte.find((p) => p.id === id); }

// Kosten in Euro für eine Token-Zeile (Preis pro 1 Mio., längster passender Modell-Anfang). null = kein Preis.
export function preisFuer(modell, einst) {
  const preise = einst?.preise || {};
  const k = Object.keys(preise).filter((p) => String(modell).startsWith(p)).sort((a, b) => b.length - a.length)[0];
  return k ? preise[k] : null;
}
export function kosten(z, einst) {
  const p = preisFuer(z[T.modell], einst);
  if (!p) return null;
  const f = (p.waehrung === 'USD' ? Number(einst.usdZuEur) || 0.86 : 1) / 1e6;
  return (z[T.in] * (p.input || 0) + z[T.out] * (p.output || 0) + z[T.cw] * (p.cacheWrite || 0) + z[T.cr] * (p.cacheRead || 0)) * f;
}
export function projektName(id) {
  if (id === '~ohne') return 'Ohne Projektordner';
  if (String(id).startsWith('~')) return `${id.slice(1)} (kein Projekt)`;
  return projektVon(id)?.name || id;
}

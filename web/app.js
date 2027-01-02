import { html, render, useEffect, useLayoutEffect, useState, useErrorBoundary } from '/vendor/preact-htm.js';
import { Icon } from './icons.js';
import { SPRACHE, LOCALE } from './sprache.js';
import { designAnwenden, looksLaden, vorschauZeigen } from './design.js';
import { designPruefen } from './design-modell.js';
import { useStore, ladeAlles, verbindeLive, toasts, useRoute, geh, S, VORSCHAU } from './util.js';
import { Dialog, Fehler } from './komponenten.js';
import { Palette } from './palette.js';
import { Uebersicht } from './seiten/uebersicht.js';
import { Projekte, ProjektDetail, NeuesProjekt } from './seiten/projekte.js';
import { Eingang } from './seiten/eingang.js';
import { Tokens } from './seiten/tokens.js';
import { Statistik } from './seiten/statistik.js';
import { Zwischenablage } from './seiten/zwischenablage.js';
import { Dateien } from './seiten/dateien.js';
import { RemoteDesktop } from './seiten/rdp.js';
import { Einstellungen } from './seiten/einstellungen.js';
import { Laeufe } from './seiten/laeufe.js';
import { Bewerbungen } from './seiten/bewerbungen.js';
import { Fristen } from './seiten/fristen.js';
import { Anmeldedaten } from './seiten/anmeldedaten.js';
import { TerminalSeite } from './seiten/terminal.js';
import { Chats } from './seiten/chats.js';
import { Waechter } from './seiten/waechter.js';
import { Besucher } from './seiten/besucher.js';
import { ServerSeite } from './seiten/server.js';
import { Converter } from './seiten/converter.js';
import { useTresor, jetztSperren } from './tresor.js';

// Reihenfolge nach Gebrauch: Arbeit (1–4), KI-Zahlen (5–6), Alltag (7–10), Server und Zugang (11–13), zuletzt die Einstellungen (Zahnrad ganz rechts).
// Die Windows-App (windows-app/src/main.rs, SEITEN) hat dieselbe Reihenfolge: Nummern und Strg+Ziffer müssen übereinstimmen.
export const SEITEN = [
  { pfad: '/', gruppe: 'Arbeit', name: 'Übersicht', icon: 'uebersicht', C: Uebersicht },
  { pfad: '/projekte', gruppe: 'Arbeit', name: 'Projekte', icon: 'projekte', C: Projekte },
  { pfad: '/eingang', gruppe: 'Arbeit', name: 'Eingang', icon: 'eingang', C: Eingang },
  { pfad: '/laeufe', gruppe: 'Arbeit', modul: 'laeufe', name: 'Läufe', icon: 'laeufe', C: Laeufe },
  { pfad: '/tokens', gruppe: 'KI-Zahlen', modul: 'tokens', name: 'Tokens', icon: 'tokens', C: Tokens },
  { pfad: '/statistik', gruppe: 'KI-Zahlen', modul: 'statistik', name: 'Statistiken', icon: 'statistik', C: Statistik },
  { pfad: '/bewerbungen', gruppe: 'Alltag', modul: 'bewerbungen', name: 'Bewerbungen', icon: 'bewerbung', C: Bewerbungen },
  { pfad: '/fristen', gruppe: 'Alltag', modul: 'fristen', name: 'Fristen & Abos', kurz: 'Fristen', icon: 'kalender', C: Fristen },
  { pfad: '/dateien', gruppe: 'Alltag', modul: 'dateien', name: 'Dateien', icon: 'dateien', C: Dateien },
  { pfad: '/ablage', gruppe: 'Alltag', modul: 'zwischenablage', name: 'Zwischenablage & Ablage', kurz: 'Zwischenablage', icon: 'zwischenablage', C: Zwischenablage },
  { pfad: '/anmeldedaten', gruppe: 'Server & Zugang', modul: 'anmeldedaten', name: 'Anmeldedaten', icon: 'schloss', C: Anmeldedaten },
  { pfad: '/rdp', gruppe: 'Server & Zugang', modul: 'rdp', name: 'Remote-Desktop', kurz: 'Desktop', icon: 'desktop', C: RemoteDesktop },
  { pfad: '/terminal', gruppe: 'Server & Zugang', modul: 'terminal', name: 'Terminal', icon: 'terminal', C: TerminalSeite },
  { pfad: '/chats', gruppe: 'Server & Zugang', modul: 'chats', name: 'Chats', icon: 'chat', C: Chats },
  { pfad: '/waechter', gruppe: 'Server & Zugang', modul: 'waechter', name: 'Wächter', icon: 'waechter', C: Waechter },
  { pfad: '/besucher', gruppe: 'Server & Zugang', modul: 'besucher', name: 'Besucher', icon: 'besucher', C: Besucher },
  { pfad: '/server', gruppe: 'Server & Zugang', name: 'Server', icon: 'server', C: ServerSeite },
  { pfad: '/converter', gruppe: 'Server & Zugang', name: 'Converter', icon: 'converter', C: Converter },
  { pfad: '/einstellungen', name: 'Einstellungen', icon: 'einstellungen', C: Einstellungen },
];
const EINSTELLUNGEN = '/einstellungen';
// ohne die ausgeschalteten Module (config.json); die Gleisnummern rücken dann zusammen
const sichtbar = () => SEITEN.filter((x) => !x.modul || S.konfig?.module?.[x.modul] !== false);


export const KUERZEL = [
  ['Strg + K', 'Suche und Befehle'],
  ['Strg + N', 'Neues Projekt'],
  ['Strg + E', 'Zum Eingang'],
  ['Strg + 1 … 9 / 0', 'Seite 1 bis 10 wechseln'],
  ['Strg + ,', 'Einstellungen'],
  ['Strg + Alt + Umschalt', 'Remote-Desktop: zurück zur Leiste'],
  ['?', 'Diese Liste'],
  ['Enter', 'Im Eingang: speichern'],
  ['Shift + Enter', 'Im Eingang: neue Zeile'],
  ['Strg + V', 'Im Eingang: Bild einfügen'],
  ['Esc', 'Dialog schließen'],
];

// Render-Fehler einer Seite auf der Seite zeigen statt weißer Fläche
function Fehlergrenze({ children, k }) {
  const [fehler, zuruecksetzen] = useErrorBoundary((e) => { console.error(e); fehlerMelden(e); });
  useEffect(() => { if (fehler) zuruecksetzen(); }, [k]);
  return fehler ? html`<${Fehler} text=${`Diese Ansicht hatte einen Fehler: ${fehler.message}`} />` : children;
}
addEventListener('unhandledrejection', (e) => { console.error('Unbehandelt:', e.reason); fehlerMelden(e.reason); });
addEventListener('error', (e) => { if (e.message) fehlerMelden(e.error || `${e.message} (${e.filename}:${e.lineno})`); });

// Fehler der Oberfläche ins Fehler-Log des Servers (server/fehlerlog.js), höchstens zehn je Seitenaufruf; nur der Name der Seite, keine Inhalte
let gemeldet = 0;
function fehlerMelden(e) {
  if (VORSCHAU || ++gemeldet > 10) return;
  const text = e?.stack ? `${e.message}\n${e.stack}` : String(e);
  fetch('/api/fehlerlog', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: text.slice(0, 4000), seite: location.hash.split('/')[1] || 'uebersicht' }) }).catch(() => {});
}

// Tafeluhr im Kopfband (HH:MM, aktualisiert sich selbst)
const uhrzeit = () => new Date().toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
function Uhr() {
  const [z, setZ] = useState(uhrzeit());
  useEffect(() => { const i = setInterval(() => setZ(uhrzeit()), 10000); return () => clearInterval(i); }, []);
  return html`<time class="uhr" aria-label="Uhrzeit">${z}</time>`;
}

// globale Dialoge, damit Kürzel und Palette sie öffnen können
export const ui = { set: null };
export const oeffne = (was) => ui.set?.(was);

function App() {
  const s = useStore();
  const route = useRoute();
  const tresor = useTresor(); // ist gerade entsperrt? (für die Anzeige unten)
  const [dialog, setDialog] = useState(null);
  // Handy: die Seitenleiste liegt links über der Seite, der Menü-Knopf klappt sie auf und zu, jede Navigation schließt sie
  const [zu, setZu] = useState(true);
  const umschalten = () => setZu((z) => !z);
  useEffect(() => setZu(true), [route]);
  ui.set = setDialog;

  useEffect(() => {
    if (!s.einstellungen) return;
    designAnwenden(s.einstellungen);
    looksLaden();
    // andere Sprache: einmal neu laden, dann ist alles übersetzt
    const sprache = s.einstellungen.sprache || 'en';
    if (sprache !== SPRACHE) { localStorage.setItem('kz-sprache', sprache); location.reload(); }
    for (const [k, v] of Object.entries(s.einstellungen?.farben || {})) if (v) document.documentElement.style.setProperty(`--ki-${k}`, v);
  }, [s.einstellungen]);

  useEffect(() => {
    const f = (e) => {
      // Remote-Desktop und Terminal bekommen alle Tasten (Strg+E, Strg+K usw. gehören dort der Shell)
      if (e.defaultPrevented || e.target.closest?.('[data-rdp-tastatur], .rdp-anmeldung, [data-terminal-tastatur]')) return;
      const tippt = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
      if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); setDialog('palette'); return; }
      if (e.ctrlKey && e.key.toLowerCase() === 'n') { e.preventDefault(); setDialog('neuesProjekt'); return; }
      if (e.ctrlKey && e.key.toLowerCase() === 'e') { e.preventDefault(); setDialog(null); geh('/eingang'); return; }
      if (e.ctrlKey && e.key === ',') { e.preventDefault(); setDialog(null); geh(EINSTELLUNGEN); return; }
      if (e.ctrlKey && /^[0-9]$/.test(e.key)) { e.preventDefault(); setDialog(null); geh((sichtbar()[e.key === '0' ? 9 : Number(e.key) - 1] || sichtbar()[0]).pfad); return; }
      if (!tippt && e.key === '?') { e.preventDefault(); setDialog('kuerzel'); }
    };
    addEventListener('keydown', f);
    return () => removeEventListener('keydown', f);
  }, []);

  const teile = route.split('/').filter(Boolean);
  const seiten = sichtbar();
  const seite = seiten.find((x) => x.pfad === '/' + (teile[0] || '')) || seiten[0];
  const seitlich = !['oben', 'unten'].includes(s.einstellungen?.navigation);
  const [gruppenOffen, setGruppenOffen] = useState([]);
  // Ein Seitenwechsel klappt die passende Kategorie auf, offene bleiben offen
  useLayoutEffect(() => { if (seite.gruppe) setGruppenOffen((l) => (l.includes(seite.gruppe) ? l : [...l, seite.gruppe])); }, [route, seite]);
  // Die aktive Zelle bleibt auch in der schmalen waagerechten Leiste sichtbar.
  useEffect(() => { document.querySelector('.gleise:not(.seitlich) .gleis.aktiv')?.scrollIntoView({ inline: 'nearest', block: 'nearest' }); }, [route, seitlich]);
  // Nach dem Aufklappen (160 ms) rollt die Seitenleiste zur aktiven Seite, falls sie außerhalb liegt.
  useEffect(() => { const u = setTimeout(() => document.querySelector('.gleis-kategorien .gleis.aktiv')?.scrollIntoView({ block: 'nearest' }), 180); return () => clearTimeout(u); }, [route, seitlich]);
  let inhalt = html`<${seite.C} />`;
  let titel = seite.name;
  if (teile[0] === 'projekte' && teile[1]) { inhalt = html`<${ProjektDetail} id=${decodeURIComponent(teile[1])} />`; titel = 'Projekt'; }

  const neu = s.eingang?.eintraege.filter((e) => e.status === 'neu').length || 0;
  const offen = s.projekte?.projekte.filter((p) => !p.archiviert).reduce((n, p) => n + (p.aufgaben || []).filter((a) => !a.fertig).length, 0) || 0;
  const zahlen = { '/eingang': neu };

  const nr = seiten.indexOf(seite) + 1; // die Gleisnummer der Seite
  const gleisTitel = (x, i) => (i < 10 ? `${x.name} (Strg+${(i + 1) % 10})` : x.pfad === EINSTELLUNGEN ? `${x.name} (Strg+,)` : x.name);
  const gleis = (x, i) => html`<a key=${x.pfad} class=${`gleis ${x === seite ? 'aktiv' : ''} ${x.pfad === EINSTELLUNGEN ? 'zahnrad' : ''}`}
    href=${'#' + x.pfad} title=${gleisTitel(x, i)} aria-label=${x.name} aria-current=${x === seite ? 'page' : undefined}>
    <span class="nr">${i + 1}</span><span class="icon"><${Icon} n=${x.icon} /></span><span class="name">${seitlich ? x.name : x.kurz || x.name}</span>
    ${zahlen[x.pfad] ? html`<span class="zahl">${zahlen[x.pfad]}</span>` : null}</a>`;
  const gruppen = new Map();
  if (seitlich) seiten.forEach((x, i) => {
    if (!x.gruppe) return;
    if (!gruppen.has(x.gruppe)) gruppen.set(x.gruppe, []);
    gruppen.get(x.gruppe).push([x, i]);
  });
  const einstellungen = seiten.find((x) => x.pfad === EINSTELLUNGEN);

  // Aufbau wie ein Bahnhof: oben das Kopfband mit Marke, Suche und Uhr, darunter die Gleisleiste (alle Seiten als Gleisschilder),
  // in der Mitte die Tafel, unten die Zugzielzeile mit dem Stand. Auf dem Handy ersetzt ein Menü-Knopf oben links die Gleisleiste und öffnet alle Seiten.
  return html`<div class=${`layout ${zu ? 'gleise-zu' : ''}`}>
    <header class="kopf">
      <button class="menue-knopf" onClick=${umschalten} aria-expanded=${!zu} aria-label=${zu ? 'Seitenleiste aufklappen' : 'Seitenleiste einklappen'}><${Icon} n="menue" g=${20} />${zu && neu ? html`<span class="zahl">${neu}</span>` : null}</button>
      <a class="marke" href="#/" aria-label="Zur Übersicht"><img src="/favicon.svg?v=2" width="20" height="20" alt="" /><span>Chico Signalbox</span></a>
      <button class="suche-knopf" onClick=${() => setDialog('palette')} aria-label="Suche öffnen">
        <${Icon} n="suche" /><span>Suchen oder Befehl …</span><kbd>Strg K</kbd></button>
      ${s.offline && html`<span class="abzeichen punkt" style="--f: var(--danger)">Server getrennt</span>`}
      <span class=${`verbindung ${s.offline ? 'aus' : ''}`} role="img" aria-label=${s.offline ? 'Server getrennt' : 'Server verbunden'} title=${s.offline ? 'Server getrennt' : 'Server verbunden'}></span>
      <${Uhr} />
      <button class="knopf primaer" onClick=${() => setDialog('neuesProjekt')} aria-label="Neues Projekt"><${Icon} n="plus" /> <span>Neues Projekt</span></button>
    </header>
    <div class="gleise-schleier" onClick=${umschalten} aria-hidden="true"></div>
    <nav class=${seitlich ? 'gleise seitlich' : 'gleise'} aria-label="Hauptnavigation">
      ${seitlich ? html`
        <div class="gleis-kategorien">
          ${[...gruppen].map(([gruppe, eintraege], i) => {
            const aufgeklappt = gruppenOffen.includes(gruppe);
            const aktuell = gruppe === seite.gruppe;
            const zahl = aufgeklappt ? 0 : eintraege.reduce((n, [x]) => n + (zahlen[x.pfad] || 0), 0);
            const id = `gleis-kategorie-${i}`;
            return html`<div key=${gruppe}>
              <button type="button" class=${`gleis gleis-kategorie ${aktuell ? 'aktuell' : ''}`} aria-expanded=${aufgeklappt} aria-controls=${id}
                onClick=${() => setGruppenOffen((l) => (aufgeklappt ? l.filter((x) => x !== gruppe) : [...l, gruppe]))}>
                <${Icon} n="winkelRechts" g=${14} /><span class="name">${gruppe}</span>
                ${aktuell && html`<span class="gleis-aktuell" aria-label="Aktuelle Kategorie" role="img"></span>`}
                ${zahl > 0 && html`<span class="zahl">${zahl}</span>`}
              </button>
              <div id=${id} class=${`gleis-klappe ${aufgeklappt ? 'offen' : ''}`} inert=${!aufgeklappt}>
                <div>${eintraege.map(([x, j]) => gleis(x, j))}</div>
              </div>
            </div>`;
          })}
        </div>
        ${gleis(einstellungen, seiten.indexOf(einstellungen))}
      ` : seiten.map((x, i) => html`${x.gruppe && x.gruppe !== seiten[i - 1]?.gruppe ? html`<span class="gleis-gruppe" aria-hidden="true">${x.gruppe}</span>` : null}${gleis(x, i)}`)}
    </nav>
    <main class="haupt">
      <div class="inhalt" data-seite=${titel === 'Projekt' ? 'projekt' : seite.pfad} key=${teile[0] === 'projekte' ? route : seite.pfad}>
        <div class="tafelkopf"><h1>${titel}</h1><span class="gleisnr" title=${`Gleis ${nr}`}>${nr}</span></div>
        ${s.serverFehler && html`<div class="fehlerbox"><${Icon} n="warnung" />${s.serverFehler}</div>`}
        <${Fehlergrenze} k=${route}>${inhalt}</${Fehlergrenze}>
      </div>
    </main>
    <footer class="fuss">
      <span class=${`fuss-zelle ${s.offline ? 'aus' : 'an'}`}><span class="led"></span>${s.offline ? 'Server getrennt' : 'Server verbunden'}</span>
      <span class="fuss-zelle"><${Icon} n="checkKreis" g=${13} /> ${offen} offene Aufgaben</span>
      ${neu ? html`<a class="fuss-zelle" href="#/eingang">${neu} neu im Eingang</a>` : null}
      ${tresor?.verfuegbar && tresor.entsperrt ? html`<button class="fuss-zelle entsperrt" onClick=${() => jetztSperren().catch(() => {})} title="Terminal, Remote-Desktop, Anmeldedaten, Zugang und Sicherungen sofort sperren"><${Icon} n="schloss" g=${13} /> Entsperrt · jetzt sperren</button>` : null}
      <button class="fuss-zelle rechts" onClick=${() => setDialog('kuerzel')}><${Icon} n="tastatur" g=${13} /> Tastenkürzel <kbd>?</kbd></button>
    </footer>
    ${dialog === 'palette' && html`<${Palette} onClose=${() => setDialog(null)} seiten=${seiten} oeffne=${setDialog} />`}
    ${dialog === 'neuesProjekt' && html`<${NeuesProjekt} onClose=${() => setDialog(null)} />`}
    ${dialog === 'kuerzel' && html`<${Dialog} titel="Tastenkürzel" onClose=${() => setDialog(null)}>
      <table class="tabelle">${KUERZEL.map(([k, t]) => html`<tr><td style="width:160px"><kbd>${k}</kbd></td><td>${t}</td></tr>`)}</table></${Dialog}>`}
    <div class="toasts" aria-live="polite">${toasts.map((t) => html`<div class="toast" style=${{ '--f': t.f }} key=${t.id}>${t.text}</div>`)}</div>
  </div>`;
}

render(html`<${App} />`, document.getElementById('app'));
ladeAlles();
verbindeLive();
// Vorschau im Designer: das Elternfenster (gleiche Herkunft) schickt das Design, das hier gezeigt wird. Geprüft wie jede Design-Datei.
if (VORSCHAU) {
  addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.source !== parent) return;
    const r = designPruefen(e.data?.kzDesign);
    if (r.ok) vorschauZeigen(r.design);
  });
  parent.postMessage({ kzVorschauBereit: true }, location.origin);
}

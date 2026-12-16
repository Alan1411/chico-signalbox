import { html, render, useEffect, useState, useErrorBoundary } from '/vendor/preact-htm.js';
import { Icon } from './icons.js';
import { SPRACHE, LOCALE } from './sprache.js';
import { designAnwenden } from './design.js';
import { useStore, ladeAlles, verbindeLive, toasts, useRoute, geh, S } from './util.js';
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
  { pfad: '/einstellungen', name: 'Einstellungen', icon: 'einstellungen', C: Einstellungen },
];
const EINSTELLUNGEN = '/einstellungen';
// ohne die ausgeschalteten Module (config.json); die Gleisnummern rücken dann zusammen
const sichtbar = () => SEITEN.filter((x) => !x.modul || S.konfig?.module?.[x.modul] !== false);

// Die vier Seiten im Dock am unteren Rand (Handy); alle anderen liegen hinter „Mehr“
const DOCK = ['/', '/projekte', '/eingang', '/tokens'];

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
  const [fehler, zuruecksetzen] = useErrorBoundary((e) => console.error(e));
  useEffect(() => { if (fehler) zuruecksetzen(); }, [k]);
  return fehler ? html`<${Fehler} text=${`Diese Ansicht hatte einen Fehler: ${fehler.message}`} />` : children;
}
addEventListener('unhandledrejection', (e) => console.error('Unbehandelt:', e.reason));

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
  ui.set = setDialog;

  useEffect(() => {
    if (!s.einstellungen) return;
    designAnwenden(s.einstellungen);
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

  // die aktive Gleisschild-Zelle bleibt sichtbar, auch wenn die Leiste schmal ist und seitlich scrollt
  useEffect(() => { document.querySelector('.gleis.aktiv')?.scrollIntoView({ inline: 'nearest', block: 'nearest' }); }, [route]);

  const teile = route.split('/').filter(Boolean);
  const seiten = sichtbar();
  let seite = seiten.find((x) => x.pfad === '/' + (teile[0] || '')) || seiten[0];
  let inhalt = html`<${seite.C} />`;
  let titel = seite.name;
  if (teile[0] === 'projekte' && teile[1]) { inhalt = html`<${ProjektDetail} id=${decodeURIComponent(teile[1])} />`; titel = 'Projekt'; }

  const neu = s.eingang?.eintraege.filter((e) => e.status === 'neu').length || 0;
  const offen = s.projekte?.projekte.filter((p) => !p.archiviert).reduce((n, p) => n + (p.aufgaben || []).filter((a) => !a.fertig).length, 0) || 0;
  const zahlen = { '/eingang': neu, '/projekte': null };

  const nr = seiten.indexOf(seite) + 1; // die Gleisnummer der Seite
  const gleisTitel = (x, i) => (i < 10 ? `${x.name} (Strg+${(i + 1) % 10})` : x.pfad === EINSTELLUNGEN ? `${x.name} (Strg+,)` : x.name);
  const dockSeiten = DOCK.map((p) => seiten.find((x) => x.pfad === p)).filter(Boolean);

  // Aufbau wie ein Bahnhof: oben das Kopfband mit Marke, Suche und Uhr, darunter die Gleisleiste (alle Seiten als Gleisschilder),
  // in der Mitte die Tafel, unten die Zugzielzeile mit dem Stand. Auf dem Handy ersetzt ein Dock am unteren Rand die Gleisleiste.
  return html`<div class="layout">
    <header class="kopf">
      <a class="marke" href="#/" aria-label="Zur Übersicht"><${Icon} n="logo" g=${20} /><span>Chico Signalbox</span></a>
      <button class="suche-knopf" onClick=${() => setDialog('palette')} aria-label="Suche öffnen">
        <${Icon} n="suche" /><span>Suchen oder Befehl …</span><kbd>Strg K</kbd></button>
      ${s.offline && html`<span class="abzeichen punkt" style="--f: var(--danger)">Server getrennt</span>`}
      <span class=${`verbindung ${s.offline ? 'aus' : ''}`} role="img" aria-label=${s.offline ? 'Server getrennt' : 'Server verbunden'} title=${s.offline ? 'Server getrennt' : 'Server verbunden'}></span>
      <${Uhr} />
      <button class="knopf primaer" onClick=${() => setDialog('neuesProjekt')} aria-label="Neues Projekt"><${Icon} n="plus" /> <span>Neues Projekt</span></button>
    </header>
    <nav class="gleise" aria-label="Hauptnavigation">
      ${seiten.map((x, i) => html`${x.gruppe && x.gruppe !== seiten[i - 1]?.gruppe ? html`<span class="gleis-gruppe" aria-hidden="true">${x.gruppe}</span>` : null}
      <a class=${`gleis ${x === seite ? 'aktiv' : ''} ${x.pfad === EINSTELLUNGEN ? 'zahnrad' : ''}`} style=${{ '--i': i }} href=${'#' + x.pfad} title=${gleisTitel(x, i)} aria-label=${x.name} aria-current=${x === seite ? 'page' : undefined}>
        <span class="nr">${i + 1}</span><span class="icon"><${Icon} n=${x.icon} /></span><span class="name">${x.kurz || x.name}</span>
        ${zahlen[x.pfad] ? html`<span class="zahl">${zahlen[x.pfad]}</span>` : null}</a>`)}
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
    <nav class="dock" aria-label="Schnellzugriff">
      ${dockSeiten.map((x) => html`<a class=${`dock-zelle ${x === seite ? 'aktiv' : ''}`} href=${'#' + x.pfad}>
        <${Icon} n=${x.icon} g=${20} /><span>${x.kurz || x.name}</span>${zahlen[x.pfad] ? html`<span class="zahl">${zahlen[x.pfad]}</span>` : null}</a>`)}
      <button class=${`dock-zelle ${dockSeiten.includes(seite) ? '' : 'aktiv'}`} onClick=${() => setDialog('gleise')} aria-haspopup="dialog"><${Icon} n="mehr" g=${20} /><span>Mehr</span></button>
    </nav>
    ${dialog === 'gleise' && html`<${Dialog} titel="Alle Gleise" onClose=${() => setDialog(null)}>
      <div class="gleis-raster">${seiten.map((x, i) => html`<a class=${`gleis-kachel ${x === seite ? 'aktiv' : ''}`} href=${'#' + x.pfad} onClick=${() => setDialog(null)}>
        <span class="nr">${i + 1}</span><${Icon} n=${x.icon} g=${18} /><span>${x.kurz || x.name}</span></a>`)}</div></${Dialog}>`}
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

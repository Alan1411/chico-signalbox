import { html, useEffect, useRef, useState } from '/vendor/preact-htm.js';
import { api, toast, cssVar } from '../util.js';
import { Dialog, Fehler, Skeleton } from '../komponenten.js';
import { Icon } from '../icons.js';
import { Tresor, tresorNeuPruefen, jetztSperren } from '../tresor.js';

// xterm.js wird erst auf dieser Seite geladen
const skript = (src) => new Promise((ok, nein) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => nein(new Error(`${src} nicht ladbar`)); document.head.append(s); });
const stil = (href) => new Promise((ok, nein) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; l.onload = ok; l.onerror = () => nein(new Error(`${href} nicht ladbar`)); document.head.append(l); });
let xtermGeladen = null;
const ladeXterm = () => (xtermGeladen ||= Promise.all([stil('/vendor/xterm.css'), skript('/vendor/xterm.js').then(() => skript('/vendor/xterm-addon-fit.js'))]).catch((e) => { xtermGeladen = null; throw e; }));

const TASTEN = [['Esc', '\x1b'], ['Tab', '\t'], ['Strg+C', '\x03'], ['↑', '\x1b[A'], ['↓', '\x1b[B'], ['←', '\x1b[D'], ['→', '\x1b[C'], ['Enter', '\r']];

// Das Entsperren (Passwort + 2FA) macht der gemeinsame Wächter (tresor.js), hier geht es erst danach um das Terminal selbst
export function TerminalSeite() {
  return html`<${Tresor} titel="Terminal" hinweis="Das Terminal gibt dir eine Shell auf dem Server."><${TerminalInhalt} /></${Tresor}>`;
}

function TerminalInhalt() {
  const [status, setStatus] = useState(null);
  const [fehler, setFehler] = useState('');
  useEffect(() => { api('/api/terminal/status').then((s) => { setStatus(s); setFehler(''); }).catch((e) => setFehler(e.message)); }, []);
  if (fehler) return html`<${Fehler} text=${fehler} />`;
  if (!status) return html`<${Skeleton} zeilen=${4} />`;
  if (!status.verfuegbar) return html`<section class="karte"><div class="karte-kopf"><h2>Terminal</h2></div><p class="muted">${status.grund}</p></section>`;
  return html`<${Sitzung} leerlaufMin=${status.leerlaufMin} onGesperrt=${tresorNeuPruefen} />`;
}

function Sitzung({ leerlaufMin, onGesperrt }) {
  const box = useRef();
  const term = useRef();
  const ws = useRef();
  const [zustand, setZustand] = useState('verbinde'); // verbinde | offen | getrennt
  const [versuch, setVersuch] = useState(0);
  const [meldung, setMeldung] = useState('');

  const senden = (text) => {
    if (ws.current?.readyState !== WebSocket.OPEN) return;
    for (let i = 0; i < text.length; i += 4000) ws.current.send(JSON.stringify({ t: 'e', d: text.slice(i, i + 4000) }));
  };
  const einfuegen = (text) => { senden(text); term.current?.focus(); };

  useEffect(() => {
    let weg = false, beobachter, takt, fit, t, socket;
    (async () => {
      try { await ladeXterm(); } catch (e) { setZustand('getrennt'); setMeldung(e.message); return; }
      if (weg) return;
      t = new window.Terminal({
        cursorBlink: true, scrollback: 5000, fontSize: 14, fontFamily: cssVar('--mono') || 'monospace', convertEol: false,
        theme: { background: cssVar('--bg-2') || '#0f172a', foreground: cssVar('--text') || '#e2e8f0', cursor: cssVar('--accent') || '#818cf8' },
      });
      fit = new window.FitAddon.FitAddon();
      t.loadAddon(fit);
      // xterm.js schickt bei Strg+V selbst ^V an die Shell und bricht dabei das Einfügen des Browsers ab: Einfügen ging nur mit Strg+Umschalt+V.
      // Wir lassen Strg+V dem Browser (der fügt ein, xterm schickt den Text). Strg+C kopiert, wenn etwas markiert ist, sonst bleibt es ^C
      // (Abbrechen), wie im Windows Terminal.
      t.attachCustomKeyEventHandler((e) => {
        if (e.type !== 'keydown' || e.altKey || !(e.ctrlKey || e.metaKey) || e.shiftKey) return true;
        const taste = String(e.key).toLowerCase();
        return !(taste === 'v' || (taste === 'c' && t.hasSelection()));
      });
      t.open(box.current);
      fit.fit();
      term.current = t;
      const protokoll = location.protocol === 'https:' ? 'wss' : 'ws';
      socket = new WebSocket(`${protokoll}://${location.host}/api/terminal/ws?c=${t.cols}&z=${t.rows}`);
      socket.binaryType = 'arraybuffer';
      ws.current = socket;
      socket.onopen = () => { setZustand('offen'); setMeldung(''); t.focus(); };
      socket.onmessage = (ev) => {
        if (typeof ev.data !== 'string') return t.write(new Uint8Array(ev.data));
        try {
          const m = JSON.parse(ev.data);
          if (m.t === 'ende') {
            setMeldung(m.grund);
            if (/gesperrt|Inaktivität|Abgemeldet|widerrufen/.test(m.grund)) onGesperrt();
          }
        } catch {}
      };
      socket.onclose = () => { if (!weg) setZustand('getrennt'); };
      t.onData((d) => { if (socket.readyState === WebSocket.OPEN) for (let i = 0; i < d.length; i += 4000) socket.send(JSON.stringify({ t: 'e', d: d.slice(i, i + 4000) })); });
      beobachter = new ResizeObserver(() => {
        try { fit.fit(); } catch { return; }
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ t: 'g', c: t.cols, z: t.rows }));
      });
      beobachter.observe(box.current);
      takt = setInterval(() => { if (socket.readyState === WebSocket.OPEN) socket.send('{"t":"p"}'); }, 25000);
    })();
    return () => {
      weg = true; clearInterval(takt); beobachter?.disconnect();
      try { socket?.close(); } catch {}
      t?.dispose(); term.current = null; ws.current = null;
    };
  }, [versuch]);

  const sperren = async () => {
    try { await jetztSperren(); } catch (e) { toast(e.message, { fehler: true }); }
  };

  return html`<div class="terminal-seite">
    <section class="karte terminal-haupt">
      <div class="karte-kopf"><h2>Terminal</h2>
        <span class="abzeichen punkt" style=${{ '--f': zustand === 'offen' ? 'var(--ok)' : zustand === 'verbinde' ? 'var(--warn)' : 'var(--danger)' }}>${zustand === 'offen' ? 'Verbunden' : zustand === 'verbinde' ? 'Verbindet …' : 'Getrennt'}</span>
        <div class="rechts">
          ${zustand === 'getrennt' && html`<button class="knopf" onClick=${() => { setZustand('verbinde'); setVersuch(versuch + 1); }}><${Icon} n="neuladen" /> Neu verbinden</button>`}
          <button class="knopf" onClick=${sperren}><${Icon} n="schloss" /> Sperren</button>
        </div></div>
      ${meldung && html`<p class="muted terminal-meldung">${meldung}</p>`}
      <div class="terminal-box" ref=${box} data-terminal-tastatur></div>
      <div class="terminal-tasten" role="group" aria-label="Sondertasten">${TASTEN.map(([n, t]) => html`<button class="knopf klein" onClick=${() => einfuegen(t)}>${n}</button>`)}</div>
      <p class="muted klein">Sperrt sich nach ${leerlaufMin} Minuten ohne Eingabe. Beim Öffnen bekommst du eine Mitteilung aufs Handy.</p>
    </section>
    <${Befehle} onEinfuegen=${einfuegen} />
  </div>`;
}

function Befehle({ onEinfuegen }) {
  const [standard, setStandard] = useState([]); // fertige Befehle kommen erst nach dem Entsperren vom Server
  const [eigene, setEigene] = useState([]);
  const [suche, setSuche] = useState('');
  const [edit, setEdit] = useState(null);
  const laden = () => api('/api/terminal/befehle').then((r) => { setStandard(r.standard); setEigene(r.eintraege); }).catch((e) => toast(e.message, { fehler: true }));
  useEffect(() => { laden(); }, []);
  const gruppen = standard.map((g) => ({ name: g.gruppe, eintraege: g.befehle.map(([titel, befehl, notiz, achtung]) => ({ titel, befehl, notiz, achtung })) }));
  for (const e of eigene) {
    let g = gruppen.find((x) => x.name === e.gruppe);
    if (!g) gruppen.push((g = { name: e.gruppe, eintraege: [] }));
    g.eintraege.push({ ...e, eigen: true });
  }
  const q = suche.toLocaleLowerCase('de');
  const sichtbar = gruppen.map((g) => ({ ...g, eintraege: g.eintraege.filter((e) => !q || `${e.titel} ${e.befehl} ${e.notiz || ''} ${g.name}`.toLocaleLowerCase('de').includes(q)) })).filter((g) => g.eintraege.length);
  return html`<aside class="karte terminal-befehle" aria-label="Befehle">
    <div class="karte-kopf"><h2>Befehle</h2>
      <div class="rechts"><button class="knopf klein" onClick=${() => setEdit({})}><${Icon} n="plus" /> Eigener Befehl</button></div></div>
    <p class="muted klein">Klick fügt den Befehl ins Terminal ein. Ausgeführt wird erst, wenn du Enter drückst.</p>
    <label class="sr-only" for="befehl-suche">Befehle durchsuchen</label>
    <input id="befehl-suche" type="search" placeholder="Befehle suchen …" value=${suche} onInput=${(e) => setSuche(e.target.value)} />
    ${sichtbar.map((g, i) => html`<details open=${!!q || i === 0 || undefined} class="befehl-gruppe" key=${g.name}>
      <summary>${g.name} <span class="muted">(${g.eintraege.length})</span></summary>
      ${g.eintraege.map((e) => html`<div class="befehl-zeile" key=${e.id || e.befehl}>
        <button class=${`befehl ${e.achtung ? 'achtung' : ''}`} title=${e.achtung ? 'Verändert etwas. Wird nur eingefügt, erst Enter führt aus.' : 'In das Terminal einfügen'} onClick=${() => onEinfuegen(e.befehl)}>
          <strong>${e.achtung && html`<span class="befehl-achtung">Ändert etwas</span>`}${e.titel}</strong><code>${e.befehl}</code>${e.notiz && html`<small>${e.notiz}</small>`}</button>
        ${e.eigen && html`<button class="icon-knopf" aria-label=${`${e.titel} bearbeiten`} title="Bearbeiten" onClick=${() => setEdit(e)}><${Icon} n="stift" /></button>`}</div>`)}
    </details>`)}
    ${!sichtbar.length && html`<p class="muted">Kein Befehl gefunden.</p>`}
    ${edit && html`<${BefehlEditor} key=${edit.id || 'neu'} eintrag=${edit} gruppen=${gruppen.map((g) => g.name)} onClose=${() => setEdit(null)} onFertig=${() => { setEdit(null); laden(); }} />`}
  </aside>`;
}

function BefehlEditor({ eintrag, gruppen, onClose, onFertig }) {
  const [w, setW] = useState({ titel: eintrag.titel || '', gruppe: eintrag.gruppe || 'Eigene', befehl: eintrag.befehl || '', notiz: eintrag.notiz || '' });
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState('');
  const set = (k) => (ev) => setW({ ...w, [k]: ev.target.value });
  const los = async (fn) => {
    if (busy) return;
    setBusy(true); setFehler('');
    try { await fn(); onFertig(); } catch (x) { setFehler(x.message); setBusy(false); }
  };
  const speichern = (ev) => { ev.preventDefault(); los(() => api('/api/terminal/befehle/speichern', { body: { ...w, id: eintrag.id } })); };
  const loeschen = () => confirm(`Befehl „${eintrag.titel}“ löschen?`) && los(() => api('/api/terminal/befehle/loeschen', { body: { id: eintrag.id } }));
  return html`<${Dialog} titel=${eintrag.id ? 'Befehl bearbeiten' : 'Eigener Befehl'} onClose=${() => !busy && onClose()}>
    <form class="terminal-form" onSubmit=${speichern} autocomplete="off">
      <label>Titel (Pflichtfeld)<input autofocus required maxlength="80" value=${w.titel} onInput=${set('titel')} /></label>
      <label>Befehl (eine Zeile, Pflichtfeld)<input class="mono" required maxlength="1000" spellcheck="false" autocapitalize="off" autocorrect="off" value=${w.befehl} onInput=${set('befehl')} /></label>
      <label>Gruppe<input list="befehl-gruppen" maxlength="40" value=${w.gruppe} onInput=${set('gruppe')} /></label>
      <datalist id="befehl-gruppen">${gruppen.map((g) => html`<option value=${g} />`)}</datalist>
      <label>Notiz<input maxlength="300" value=${w.notiz} onInput=${set('notiz')} /></label>
      <p class="muted klein">Mehrere Befehle mit && oder ; verbinden. Der Befehl wird beim Klick nur eingefügt, nie sofort ausgeführt.</p>
      <${Fehler} text=${fehler} />
      <div class="zeile"><button type="submit" class="knopf primaer" disabled=${busy}>${busy ? 'Speichert …' : 'Speichern'}</button>
        <button type="button" class="knopf" disabled=${busy} onClick=${onClose}>Abbrechen</button>
        ${eintrag.id && html`<button type="button" class="knopf gefahr" style="margin-left:auto" disabled=${busy} onClick=${loeschen}>Löschen</button>`}</div>
    </form></${Dialog}>`;
}

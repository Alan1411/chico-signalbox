import { html, useEffect, useRef, useState } from '/vendor/preact-htm.js';
import Guacamole from '/vendor/guacamole-common.esm.min.js';
import { Icon } from '../icons.js';
import { api } from '../util.js';
import { Fehler } from '../komponenten.js';
import { Tresor } from '../tresor.js';

const ZIELE = { pc: 'Mein PC', vps: 'Server-Desktop' };
const FELDER = { username: 'Benutzername', password: 'Passwort', domain: 'Domäne (bei Bedarf)' };
const begrenzen = (n, min, max) => Math.max(min, Math.min(max, Math.round(n)));

function textSenden(stream, text, fehler) {
  const writer = new Guacamole.ArrayBufferWriter(stream);
  writer.onack = (s) => { if (s.isError()) fehler('Text konnte nicht übertragen werden'); };
  writer.sendData(new TextEncoder().encode(text).buffer);
  writer.sendEnd();
}

// Remote-Desktop steuert PC und Server: erst nach dem Entsperren (Passwort + 2FA, tresor.js)
export function RemoteDesktop() {
  return html`<${Tresor} titel="Remote-Desktop" hinweis="Der Remote-Desktop steuert deinen PC und den Server."><${RemoteDesktopInhalt} /></${Tresor}>`;
}

function RemoteDesktopInhalt() {
  const [status, setStatus] = useState(null), [fehler, setFehler] = useState('');
  const [ziel, setZiel] = useState(null), [meldung, setMeldung] = useState('');
  useEffect(() => {
    let aktiv = true;
    const laden = async () => {
      try { const s = await api('/api/rdp/status'); if (aktiv) { setStatus(s); setFehler(''); } }
      catch (e) { if (aktiv) { setStatus(null); setFehler(e.message); } }
    };
    laden(); const timer = setInterval(laden, 15000);
    return () => { aktiv = false; clearInterval(timer); };
  }, []);
  return html`<section class="rdp-seite">
    <p class="muted">Rechner auswählen und mit dem dortigen Benutzerkonto anmelden.</p>
    <${Fehler} text=${fehler} />
    ${meldung && html`<p role="status">${meldung}</p>`}
    <div class="raster raster-2">
      ${Object.entries(ZIELE).map(([id, name]) => {
        const bereit = status?.guacd && status[id];
        const hinweis = !status ? 'Status wird geprüft …' : !status.guacd ? 'guacd läuft nicht' : status[id] ? 'Erreichbar' :
          id === 'pc' ? 'PC aus oder RDP/PC-Brücke nicht an' : 'Server-Desktop aus oder xrdp nicht an';
        return html`<article class="karte rdp-ziel" key=${id}>
          <h2><${Icon} n="desktop" g=${24} /> ${name}</h2>
          <span class="abzeichen punkt" style=${{ '--f': bereit ? 'var(--ok)' : 'var(--text-2)' }}>${bereit ? 'Bereit' : 'Nicht verbunden'}</span>
          <p class="muted">${hinweis}</p>
          <button class="knopf primaer" disabled=${!bereit} onClick=${() => { setMeldung(''); setZiel(id); }}>Verbinden<span class="sr-only"> mit ${name}</span></button>
        </article>`;
      })}
    </div>
    ${ziel && html`<${Sitzung} key=${ziel} ziel=${ziel} onEnde=${(grund) => { setZiel(null); setMeldung(`Getrennt: ${grund}`); }} />`}
  </section>`;
}

function Sitzung({ ziel, onEnde }) {
  const flaeche = useRef(), huelle = useRef(), eingabe = useRef(), dialog = useRef(), verbindung = useRef();
  const [zustand, setZustand] = useState('Verbindet …'), [verbunden, setVerbunden] = useState(false);
  const [fehler, setFehler] = useState(''), [felder, setFelder] = useState(null), [ablage, setAblage] = useState('');
  const [ablageOffen, setAblageOffen] = useState(false), [hinweis, setHinweis] = useState('');

  useEffect(() => {
    const tunnel = new Guacamole.WebSocketTunnel('/api/rdp/tunnel');
    const client = new Guacamole.Client(tunnel), display = client.getDisplay(), element = display.getElement();
    let beendet = false, bereit = false, grund = '', resizeTimer;
    const ab = new AbortController(), listener = new Map();
    const vorher = document.activeElement;
    flaeche.current.appendChild(element);
    flaeche.current.focus();
    // Guacamole 1.5 hat kein Keyboard.destroy(): Listener am Dokument gezielt lösen und lokale Formulare ausnehmen.
    const tastaturZiel = {
      addEventListener(typ, fn, capture) {
        const f = (e) => {
          if (!bereit || !(flaeche.current?.contains(e.target) || e.target === eingabe.current)) return;
          if (e.type === 'keydown' && e.ctrlKey && e.altKey && e.shiftKey) {
            loslassen(); e.preventDefault(); huelle.current.querySelector('button').focus(); return;
          }
          fn(e);
        };
        listener.set(fn, f);
        document.addEventListener(typ, f, { capture, signal: ab.signal });
      },
      removeEventListener(typ, fn, capture) { document.removeEventListener(typ, listener.get(fn), capture); listener.delete(fn); },
    };
    const keyboard = new Guacamole.Keyboard(tastaturZiel);
    keyboard.onkeydown = (key) => { client.sendKeyEvent(1, key); return false; };
    keyboard.onkeyup = (key) => client.sendKeyEvent(0, key);
    const maus = new Guacamole.Mouse(element), touch = new Guacamole.Mouse.Touchscreen(element);
    for (const geraet of [maus, touch]) geraet.onEach(['mousedown', 'mouseup', 'mousemove'], (e) => {
      if (bereit) client.sendMouseState(e.state, true);
    });
    const loslassen = () => { keyboard.reset(); maus.reset(); touch.reset(); };
    window.addEventListener('blur', loslassen, { signal: ab.signal });
    document.addEventListener('focusout', loslassen, { signal: ab.signal });
    document.addEventListener('visibilitychange', loslassen, { signal: ab.signal });
    element.addEventListener('mousedown', () => flaeche.current.focus(), { signal: ab.signal });
    // Handys haben Pixeldichte 2–3: Desktop in echten Bildschirmpixeln anfordern und die DPI so wählen, dass Windows
    // mindestens ~1280 logische Pixel hat (sonst skaliert es z. B. 375×600 auf 300 % und das Bild bleibt schwarz).
    // Am PC (Pixeldichte 1) bleibt es Fläche in CSS-Pixeln und 96 DPI.
    const masse = () => {
      const dichte = Math.min(window.devicePixelRatio || 1, 3);
      const w = (flaeche.current.clientWidth || window.innerWidth) * dichte, h = (flaeche.current.clientHeight || window.innerHeight) * dichte;
      const faktor = Math.max(1, Math.min(dichte, Math.max(w, h) / 1280));
      return { breite: begrenzen(Math.round(w), 320, 3840), hoehe: begrenzen(Math.round(h), 240, 2160), dpi: begrenzen(Math.round(96 * faktor), 72, 300) };
    };
    const skalieren = () => {
      if (display.getWidth() && display.getHeight()) display.scale(Math.min(flaeche.current.clientWidth / display.getWidth(), flaeche.current.clientHeight / display.getHeight()));
    };
    const groesse = () => {
      skalieren(); clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => { if (bereit) { const m = masse(); client.sendSize(m.breite, m.hoehe); } }, 150);
    };
    const observer = new ResizeObserver(groesse);
    observer.observe(flaeche.current);
    display.onresize = skalieren;
    function trennen(text) {
      if (beendet) return;
      grund = text; loslassen(); bereit = false; beendet = true;
      ab.abort(); observer.disconnect(); clearTimeout(resizeTimer);
      keyboard.onkeydown = keyboard.onkeyup = null;
      dialog.current?.close(); setFelder(null); setAblage('');
      client.disconnect(); setVerbunden(false); setZustand(`Getrennt: ${grund}`);
    }
    client.onerror = (s) => { if (!beendet) { const text = s.message || 'Remote-Desktop nicht erreichbar'; setFehler(text); trennen(text); } };
    tunnel.onerror = (s) => client.onerror(s);
    client.onstatechange = (state) => {
      if (beendet) return;
      if (state === 3) { bereit = true; setVerbunden(true); const m = masse(); setZustand(`Verbunden (${m.breite} × ${m.hoehe}, ${m.dpi} DPI)`); groesse(); }
      else if (state === 2) setZustand('Warte auf den Desktop …');
      else if (state === 5) trennen(grund || 'Verbindung beendet');
    };
    client.onrequired = (namen) => {
      if (beendet) return;
      if (namen.some((n) => !Object.hasOwn(FELDER, n))) return trennen('Der Desktop fordert unbekannte Anmeldedaten an');
      loslassen(); setFelder([...new Set(namen)]); setZustand('Anmeldung erforderlich');
    };
    client.onclipboard = (stream, mimetype) => {
      if (!/^text\/plain(?:;|$)/i.test(mimetype)) return stream.sendAck('Nur Text wird unterstützt', 0x30f);
      const reader = new Guacamole.ArrayBufferReader(stream), decoder = new TextDecoder();
      let text = '', zuGross = false;
      reader.ondata = (daten) => {
        if (beendet || zuGross) return;
        text += decoder.decode(daten, { stream: true });
        if (text.length > 100000) { zuGross = true; text = ''; setHinweis('Zwischenablage zu groß (höchstens 100.000 Zeichen).'); }
      };
      reader.onend = () => { if (!beendet && !zuGross) { setAblage(text + decoder.decode()); setHinweis('Text vom Desktop empfangen'); } };
    };
    verbindung.current = { client, trennen, get grund() { return grund; } };
    try { client.connect(new URLSearchParams({ ziel, ...masse() }).toString()); }
    catch { trennen('Verbindung konnte nicht gestartet werden'); }
    return () => {
      trennen('Seite verlassen'); display.onresize = null; element.remove(); verbindung.current = null;
      if (document.fullscreenElement === huelle.current) document.exitFullscreen().catch(() => {});
      vorher?.focus();
    };
  }, [ziel]);

  useEffect(() => {
    if (felder && dialog.current && !dialog.current.open) { dialog.current.showModal(); dialog.current.querySelector('input')?.focus(); }
  }, [felder]);

  const schliessen = () => { const v = verbindung.current; v?.trennen(v.grund || 'Von dir getrennt'); onEnde(v?.grund || 'Von dir getrennt'); };
  const anmelden = (e) => {
    e.preventDefault();
    const form = e.currentTarget, daten = new FormData(form), client = verbindung.current.client;
    for (const name of felder) textSenden(client.createArgumentValueStream('text/plain', name), String(daten.get(name) || ''), setFehler);
    form.reset(); dialog.current.close(); setFelder(null); setZustand('Anmeldung wird geprüft …'); flaeche.current.focus();
  };
  const vollbild = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (huelle.current.requestFullscreen) await huelle.current.requestFullscreen();
      else setHinweis('Dieser Browser unterstützt kein Vollbild. Die Ansicht nutzt bereits die gesamte Browserfläche.');
    } catch { setHinweis('Vollbild konnte nicht geöffnet werden.'); }
  };
  const sicherheitsTasten = () => {
    const c = verbindung.current.client, keys = [0xffe3, 0xffe9, 0xffff];
    for (const k of keys) c.sendKeyEvent(1, k);
    for (const k of keys.reverse()) c.sendKeyEvent(0, k);
    flaeche.current.focus();
  };
  return html`<section class="rdp-sitzung" ref=${huelle} aria-label=${`Remote-Desktop: ${ZIELE[ziel]}`}>
    <div class="rdp-leiste">
      <strong>${ZIELE[ziel]}</strong><span role="status">${zustand}</span>
      <button class="knopf" onClick=${schliessen}>${zustand.startsWith('Getrennt') ? 'Zurück' : 'Trennen'}</button>
      <button class="knopf" onClick=${vollbild}>Vollbild</button>
      <button class="knopf" disabled=${!verbunden} onClick=${sicherheitsTasten}>Strg+Alt+Entf</button>
      <button class="knopf" disabled=${!verbunden} onClick=${() => eingabe.current.focus()}><${Icon} n="tastatur" /> Tastatur</button>
      <button class="knopf" disabled=${!verbunden} aria-expanded=${ablageOffen} onClick=${() => setAblageOffen(!ablageOffen)}>Zwischenablage</button>
    </div>
    <${Fehler} text=${fehler} />
    ${hinweis && html`<div class="rdp-hinweis" role="status">${hinweis}</div>`}
    <div key="display" class="rdp-flaeche" ref=${flaeche} tabindex="0" role="application" data-rdp-tastatur="true" aria-label="Remote-Desktop steuern. Strg+Alt+Umschalt wechselt zur Leiste."></div>
    <input class="rdp-eingabe" ref=${eingabe} tabindex="-1" data-rdp-tastatur="true" aria-label="Tastatureingabe für den Remote-Desktop"
      autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck=${false} onInput=${(e) => { if (!e.isComposing) e.currentTarget.value = ''; }} />
    ${ablageOffen && html`<div class="rdp-ablage">
      <label class="feld">Zwischenablage (Text)<textarea rows="2" maxlength="100000" value=${ablage} onInput=${(e) => setAblage(e.target.value)} /></label>
      <button class="knopf" disabled=${!verbunden} onClick=${() => {
        textSenden(verbindung.current.client.createClipboardStream('text/plain'), ablage, setFehler); setHinweis('Text an den Desktop gesendet');
      }}>An Desktop senden</button>
    </div>`}
    <dialog class="rdp-anmeldung" ref=${dialog} aria-labelledby="rdp-login-titel" onCancel=${(e) => { e.preventDefault(); schliessen(); }}>
      <form onSubmit=${anmelden} autocomplete="off">
        <h2 id="rdp-login-titel">Anmelden bei ${ZIELE[ziel]}</h2>
        <p class="muted">Benutzerkonto dieses Rechners. Die Eingaben werden nicht gespeichert.</p>
        ${felder?.map((name) => html`<label class="feld" key=${name}>${FELDER[name]}
          <input name=${name} type=${name === 'password' ? 'password' : 'text'} required=${name !== 'domain'} maxlength="4096"
            autocomplete="off" autocapitalize="off" spellcheck=${false} /></label>`)}
        <div class="zeile"><button class="knopf primaer" type="submit">Anmelden</button><button class="knopf" type="button" onClick=${schliessen}>Abbrechen</button></div>
      </form>
    </dialog>
  </section>`;
}

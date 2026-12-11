// „Entsperren“ für alles Sensible (Terminal, Remote-Desktop, Anmeldedaten, Zugang, Sicherungen): Passwort + frischer 2FA-Code.
// Die eigentliche Prüfung macht der Server (entsperren.js); hier steht nur die Oberfläche.
// Wer entsperrt hat, ist bis zu 15 Minuten ohne Aktion entsperrt, für alle diese Bereiche zusammen.
import { html, useEffect, useState } from '/vendor/preact-htm.js';
import { api } from './util.js';
import { Fehler, Skeleton } from './komponenten.js';
import { Icon } from './icons.js';

export const tresorNeuPruefen = () => dispatchEvent(new Event('kz-tresor'));

// Stand holen und aktuell halten (alle 15 s, nach Entsperren/Sperren und wenn der Server „gesperrt“ meldet)
export function useTresor() {
  const [z, setZ] = useState(null); // { verfuegbar, entsperrt, leerlaufMin }
  const laden = () => api('/api/entsperren/status').then(setZ).catch((e) => setZ((alt) => alt || { verfuegbar: true, entsperrt: false, fehler: e.message }));
  useEffect(() => {
    laden();
    const takt = setInterval(laden, 15000);
    const f = () => laden();
    addEventListener('kz-tresor', f); addEventListener('kz-gesperrt', f);
    return () => { clearInterval(takt); removeEventListener('kz-tresor', f); removeEventListener('kz-gesperrt', f); };
  }, []);
  return z;
}

export async function jetztSperren() {
  try { await api('/api/sperren', { body: {} }); } finally { tresorNeuPruefen(); }
}

// Umhüllt eine Seite oder einen Abschnitt: solange gesperrt, steht hier nur das Entsperren.
// Lokal am PC (ohne Login) gibt es nichts zu entsperren, dann kommt der Inhalt direkt.
export function Tresor({ titel, hinweis, extra, children }) {
  const z = useTresor();
  if (!z) return html`<${Skeleton} zeilen=${3} />`;
  if (!z.verfuegbar || z.entsperrt) return children;
  return html`<${Gate} titel=${titel} hinweis=${hinweis} extra=${extra} leerlaufMin=${z.leerlaufMin || 15} fehler=${z.fehler} />`;
}

function Gate({ titel, hinweis, extra, leerlaufMin, fehler: ladefehler }) {
  const [passwort, setPasswort] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState('');
  const senden = async (ev) => {
    ev.preventDefault();
    if (busy) return;
    setBusy(true); setFehler('');
    try { await api('/api/entsperren', { body: { passwort, code } }); setPasswort(''); setCode(''); tresorNeuPruefen(); }
    catch (e) { setFehler(e.message); setCode(''); setBusy(false); }
  };
  return html`<section class="karte entsperren">
    <div class="karte-kopf"><h2>${titel}: entsperren</h2></div>
    <p class="muted">${hinweis} Zur Sicherheit brauchst du dafür noch einmal dein Login-Passwort und einen frischen 2FA-Code. Nach ${leerlaufMin} Minuten ohne Aktion sperrt es sich wieder. Das Entsperren gilt zusammen für Terminal, Remote-Desktop, Anmeldedaten, Zugang und Sicherungen.</p>
    <form class="terminal-form" onSubmit=${senden}>
      <label>Passwort<input type="password" autofocus required autocomplete="current-password" value=${passwort} onInput=${(e) => setPasswort(e.target.value)} /></label>
      <label>2FA-Code<input inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required value=${code} onInput=${(e) => setCode(e.target.value)} /></label>
      <${Fehler} text=${fehler || ladefehler} />
      <div class="zeile"><button type="submit" class="knopf primaer" disabled=${busy}><${Icon} n="schloss" /> ${busy ? 'Prüft …' : 'Entsperren'}</button>${extra}</div>
      <p class="muted klein">Jeder Code gilt nur einmal. Hast du dich gerade erst angemeldet, warte auf den nächsten Code.</p>
    </form></section>`;
}

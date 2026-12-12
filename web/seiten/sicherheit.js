// Einstellungen → Sicherheit (server/sicherheit.js): die Schalter für alles, was an Rechner und Geheimnisse geht.
import { html, useState, useEffect } from '/vendor/preact-htm.js';
import { api, toast, useStore } from '../util.js';
import { Fehler } from '../komponenten.js';
import { t } from '../sprache.js';

const RISIKO = 'Auf eigenes Risiko: Wer in dein Konto kommt, kann damit Befehle auf deinem Server ausführen und deinen PC fernsteuern. Wirklich einschalten?';
const DESKTOP = 'sudo bash ~/kommandozentrale/scripts/vps-rdp-einrichten.sh --desktop';
const neuerKanal = () => `https://ntfy.sh/kz-${[...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('')}`;

const SCHALTER = [
  ['hello', 'Hello Claude und Chats', 'Claude darf am PC alles. Aufträge starten nur nach Anmeldung und deiner Bestätigung.'],
  ['fern', 'Terminal und Remote-Desktop', 'Auf eigenes Risiko. Immer erst nach dem Entsperren mit Passwort und 2FA-Code.'],
  ['dauerhaft', 'Windows-App dauerhaft entsperrt', 'Aus: Auch die App fragt vor Terminal und Remote-Desktop erneut nach Passwort und 2FA-Code.'],
];
const DAUER = [[0, 'nie (nur nach 90 Tagen ohne Nutzung)'], [1, '1 Stunde'], [8, '8 Stunden'], [24, '1 Tag'], [168, '7 Tage']];

export function Sicherheit() {
  // Schalter für ausgeschaltete Module (config.json) gar nicht erst zeigen
  const m = useStore().konfig?.module || {};
  const fern = m.terminal !== false || m.rdp !== false;
  const da = { hello: m.chats !== false, fern, dauerhaft: fern };
  const [s, setS] = useState(null);
  useEffect(() => { api('/api/sicherheit').then(setS).catch((e) => setS({ fehler: e.message })); }, []);
  const [ntfy, setNtfy] = useState(null);
  if (!s) return null;
  if (s.fehler) return html`<${Fehler} text=${s.fehler} />`;
  const setze = (patch) => api('/api/sicherheit', { body: patch }).then((neu) => { setS(neu); setNtfy(null); toast('Gespeichert'); }).catch((e) => toast(e.message, { fehler: true }));
  const schalten = (k, ev) => {
    if (k === 'fern' && ev.target.checked && !confirm(t(RISIKO))) { ev.target.checked = false; return; }
    setze({ [k]: ev.target.checked });
  };
  const testen = () => api('/api/sicherheit/ntfy-test', { body: {} }).then(() => toast('Testmeldung geschickt')).catch((e) => toast(e.message, { fehler: true }));
  const kanal = ntfy ?? s.ntfy ?? '';
  return html`<section class="karte"><div class="karte-kopf"><h2>Sicherheit</h2></div>
    <div style="display:grid;gap:14px">
      ${SCHALTER.filter(([k]) => da[k]).map(([k, name, hinweis]) => html`<label class="zeile" style="align-items:flex-start">
        <input type="checkbox" checked=${s[k]} onChange=${(e) => schalten(k, e)} />
        <span>${name}<br /><span class="muted klein">${hinweis}</span></span></label>`)}
      <label class="feld">Windows-App muss sich neu anmelden nach
        <select value=${s.appStunden} onChange=${(e) => setze({ appStunden: Number(e.target.value) })}>${DAUER.map(([w, n]) => html`<option value=${w} selected=${w === s.appStunden}>${n}</option>`)}</select></label>
      ${!fern && html`<p class="muted klein">Terminal und Remote-Desktop gibt es nur mit eigener Domain auf einem Linux-Server.</p>`}
      ${fern && html`<div class="feld">Server-Desktop einrichten
        <code style="word-break:break-all">${DESKTOP}</code>
        <div class="zeile"><button type="button" class="knopf" onClick=${() => navigator.clipboard.writeText(DESKTOP).then(() => toast('Kopiert'))}>Befehl kopieren</button></div>
        <span class="muted klein">Auf dem Server ausführen. „Mein PC“ richtest du in der Windows-App unter Einstellungen ein.</span></div>`}
      <label class="feld">Meldungen aufs Handy (ntfy-Adresse)
        <input type="url" placeholder="https://ntfy.sh/dein-geheimer-kanal" value=${kanal} onInput=${(e) => setNtfy(e.target.value)} /></label>
      <p class="muted klein">Installiere die App „ntfy“ am Handy und abonniere denselben Kanal. Wer den Namen kennt, kann mitlesen, deshalb einen langen Zufallsnamen nehmen.</p>
      <div class="zeile" style="flex-wrap:wrap">
        <button type="button" class="knopf primaer" onClick=${() => setze({ ntfy: kanal })}>Speichern</button>
        <button type="button" class="knopf" onClick=${() => setNtfy(neuerKanal())}>Zufälligen Kanal erzeugen</button>
        <button type="button" class="knopf" disabled=${!s.ntfy} onClick=${testen}>Test schicken</button>
      </div>
    </div></section>`;
}

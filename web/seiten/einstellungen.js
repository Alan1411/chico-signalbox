import { html, useState, useEffect } from '/vendor/preact-htm.js';
import { Icon } from '../icons.js';
import { useStore, aktion, api, toast, KIS, WER, werName, datum, datumZeit, zahl, cssVar, dezimal } from '../util.js';
import { Fehler, Skeleton, Leer, WerPunkt } from '../komponenten.js';
import { Tresor } from '../tresor.js';
import { GaesteChat } from './gaestechat.js';
import { SPRACHEN } from '../sprache.js';
import { SCHEMEN, AKZENTE, HINTERGRUENDE, bildMerken, designAnwenden, SCHRIFTEN, LOOKS, STANDARD_LOOK, NAVIGATION, lookFarbenVon, looksLaden, lookVon } from '../design.js';
import { Sicherheit } from './sicherheit.js';

// Abmelden braucht kein Entsperren (und steht deshalb auch im Entsperr-Fenster zur Verfügung)
const abmelden = async () => { await api('/api/logout', { body: {} }).catch(() => {}); location.replace('/login.html'); };

const STANDARD_FARBEN = { claude: '#e07a5f', codex: '#34d399', antigravity: '#60a5fa', ich: '#f472b6', rtk: '#fbbf24' };

function Abschnitt({ titel, children, onSpeichern, geaendert }) {
  return html`<section class="karte">
    <div class="karte-kopf"><h2>${titel}</h2>${onSpeichern && html`<div class="rechts">
      <button class="knopf klein primaer" onClick=${onSpeichern} disabled=${!geaendert}><${Icon} n="check" /> Speichern</button></div>`}</div>
    ${children}</section>`;
}

// lokale Kopie eines Einstellungs-Teils, speichert per einstellungen.update
function useEntwurf(wert) {
  const [e, setE] = useState(wert);
  useEffect(() => setE(wert), [JSON.stringify(wert)]);
  return [e, setE, JSON.stringify(e) !== JSON.stringify(wert)];
}
const speichern = (patch, text = 'Gespeichert') => aktion('einstellungen.update', { patch }).then(() => toast(text));

export function Einstellungen() {
  const s = useStore();
  if (!s.geladen) return html`<div class="karte"><${Skeleton} zeilen=${10} /></div>`;
  const e = s.einstellungen;
  const an = (modul) => s.konfig?.module?.[modul] !== false;
  return html`
    <${Fehler} text=${s.fehler.einstellungen} />
    <${Tresor} titel="Zugang" hinweis="Hier legst du API-Schlüssel an und meldest Geräte ab."
      extra=${html`<button type="button" class="knopf gefahr" style="margin-left:auto" onClick=${abmelden}>Abmelden</button>`}><${Zugang} /></${Tresor}>
    <${Tresor} titel="Sicherheit" hinweis="Hello Claude, PC-Entsperren, Terminal, Remote-Desktop und die Windows-App ein- oder ausschalten."><${Sicherheit} /></${Tresor}>
    <${Verbindung} e=${e} b=${s.bruecke} />
    <div class="raster raster-2">
      <${Pfade} e=${e} />
      <${Darstellung} e=${e} />
    </div>
    <div class="raster raster-2">
      ${an('tokens') && html`<${Limits} e=${e} />`}
      ${an('zwischenablage') && html`<${ZwEinst} e=${e} />`}
    </div>
    <div class="raster raster-2">
      ${an('briefing') && html`<${Briefing} e=${e} />`}
    </div>
    ${an('tokens') && html`<${Preise} e=${e} />`}
    <${Tresor} titel="Chat auf der Login-Seite" hinweis="PIN setzen und Nachrichten verwalten."><${GaesteChat} /></${Tresor}>
    <${Tresor} titel="Sicherungen" hinweis="Sicherungen enthalten alle deine Daten und lassen sich zurückspielen."><${Sicherung} /></${Tresor}>
    <${Tresor} titel="Fehler-Logs" hinweis="Für die Fehlersuche: was auf dem Server passiert ist."><${FehlerLogs} /></${Tresor}>`;
}

const ART = { browser: 'Browser', app: 'App', schluessel: 'API-Schlüssel' };

// Nur im Internet-Betrieb: angemeldete Geräte, API-Schlüssel (PC-Brücke, kz.js), Abmelden
function Zugang() {
  const [z, setZ] = useState(null);
  const [neu, setNeu] = useState(null); // frisch erzeugter Schlüssel, wird nur einmal gezeigt
  const laden = () => api('/api/zugang').then(setZ).catch((e) => setZ({ fehler: e.message, sitzungen: [] }));
  useEffect(() => { laden(); }, []);
  if (!z || z.lokal) return null;
  const versuch = (fn) => async () => { try { await fn(); } catch (e) { toast(e.message, { fehler: true }); } laden(); };
  const schluessel = versuch(async () => {
    const name = prompt('Name für den Schlüssel (z. B. „PC-Brücke“)');
    if (name?.trim()) setNeu((await api('/api/zugang/schluessel', { body: { name } })).schluessel);
  });
  const widerrufen = (x) => versuch(async () => {
    if (confirm(x.art === 'schluessel' ? `API-Schlüssel „${x.name}“ widerrufen? Was ihn benutzt, kommt nicht mehr rein.` : `„${x.name}“ abmelden?`))
      await api('/api/zugang/widerrufen', { body: { id: x.id } });
  });
  const alle = versuch(async () => {
    if (confirm('Alle anderen Browser und Apps abmelden? API-Schlüssel bleiben gültig.')) { await api('/api/zugang/alle-abmelden', { body: {} }); toast('Überall abgemeldet'); }
  });
  return html`<${Abschnitt} titel="Zugang">
    <div class="zeile" style="margin-bottom:12px">
      <button class="knopf primaer" onClick=${schluessel}><${Icon} n="plus" /> API-Schlüssel erzeugen</button>
      <button class="knopf" onClick=${alle}>Überall abmelden</button>
      <button class="knopf gefahr" onClick=${abmelden} style="margin-left:auto">Abmelden</button></div>
    ${z.fehler && html`<${Fehler} text=${z.fehler} />`}
    ${neu && html`<div class="hinweisbox" style="margin-bottom:12px">Neuer Schlüssel. Er wird <b>nur jetzt</b> angezeigt, gleich in die <code>.env</code> am PC eintragen (<code>KZ_SCHLUESSEL=…</code>):
      <div class="zeile" style="margin-top:6px"><code class="mono" style="word-break:break-all">${neu}</code>
        <button class="knopf klein" onClick=${() => navigator.clipboard.writeText(neu).then(() => toast('Kopiert'))}><${Icon} n="kopieren" /> Kopieren</button>
        <button class="icon-knopf" aria-label="Schlüssel ausblenden" onClick=${() => setNeu(null)}><${Icon} n="x" /></button></div></div>`}
    <div class="tabelle-huelle"><table class="tabelle"><thead><tr><th>Name</th><th>Art</th><th>Zuletzt benutzt</th><th>Läuft ab</th><th></th></tr></thead><tbody>
      ${z.sitzungen.map((x) => html`<tr key=${x.id}><td>${x.name}${x.id === z.ich ? html` <span class="abzeichen" style="--f: var(--ok)">dieses Gerät</span>` : ''}${x.dauerhaft ? html` <span class="abzeichen" style="--f: var(--warn)" title="Braucht für Terminal, Remote-Desktop und Anmeldedaten kein Passwort und keinen 2FA-Code mehr. „Sperren“ in der App oder Abmelden nimmt es zurück.">dauerhaft entsperrt</span>` : ''}</td>
        <td>${ART[x.art] || x.art}</td><td>${datumZeit(x.zuletzt)}</td><td>${x.ablauf ? datum(x.ablauf) : 'nie'}</td>
        <td style="text-align:right"><button class="knopf klein gefahr" onClick=${widerrufen(x)}>${x.art === 'schluessel' ? 'Widerrufen' : 'Abmelden'}</button></td></tr>`)}
    </tbody></table></div>
  </${Abschnitt}>`;
}

// PC-Brücke (live) und wann der VPS-Claude den Eingang abarbeitet
function Verbindung({ e, b }) {
  if (!b || b.lokal) return null;
  const modus = e.vpsClaude || 'pcAus';
  const MODI = [['aus', 'Aus'], ['pcAus', 'Nur wenn der PC aus ist'], ['immer', 'Immer']];
  return html`<div class="raster raster-2">
    <${Abschnitt} titel="PC-Brücke">
      <div class="zeile"><span class="abzeichen" style=${{ '--f': b.verbunden ? 'var(--ok)' : 'var(--text-3)' }}>${b.verbunden ? 'verbunden' : 'nicht verbunden'}</span>
        <span class="muted klein">${b.verbunden ? `${b.name} seit ${datumZeit(b.seit)}` : 'Am PC start.bat starten (Desktop-Verknüpfung „Chico Signalbox“).'}</span></div>
      <div class="muted klein" style="margin-top:10px">Die Brücke liefert die Token-Zahlen, die Zwischenablage und Git vom PC und öffnet Ordner, VS Code oder Claude am PC.</div>
    </${Abschnitt}>
    <${Abschnitt} titel="VPS-Claude">
      <div class="gruppe" role="group" aria-label="VPS-Claude">
        ${MODI.map(([id, name]) => html`<button class=${modus === id ? 'aktiv' : ''} onClick=${() => speichern({ vpsClaude: id }, `VPS-Claude: ${name}`)}>${name}</button>`)}</div>
      <div class="muted klein" style="margin-top:10px">Claude auf dem VPS arbeitet neue Eingangs-Punkte ab: sortieren, planen, Aufgaben anlegen, Notizen schreiben. An den Code-Projekten auf dem PC arbeitet er nicht. Verbraucht dein Claude-Limit.</div>
    </${Abschnitt}>
  </div>`;
}

function Pfade({ e }) {
  const [p, setP, geaendert] = useEntwurf(e.pfade);
  const feld = (k, name, hilfe) => html`<label class="feld">${name}<input class="mono" value=${p[k] || ''} onInput=${(ev) => setP({ ...p, [k]: ev.target.value })} />
    ${hilfe && html`<span class="muted" style="font-size:11px">${hilfe}</span>`}</label>`;
  return html`<${Abschnitt} titel="Pfade" geaendert=${geaendert} onSpeichern=${() => speichern({ pfade: { ...p, projektordner: (Array.isArray(p.projektordner) ? p.projektordner : String(p.projektordner).split('\n')).map((x) => x.trim()).filter(Boolean) } }, 'Pfade gespeichert – Token-Daten werden neu eingelesen')}>
    <div style="display:grid;gap:10px">
      <label class="feld">Projektordner (einer pro Zeile)<textarea class="mono" rows="2" value=${Array.isArray(p.projektordner) ? p.projektordner.join('\n') : p.projektordner}
        onInput=${(ev) => setP({ ...p, projektordner: ev.target.value })} /></label>
      ${feld('obsidianVault', 'Obsidian-Vault')}
      ${feld('claudeLogs', 'Claude-Code-Logs', 'Ordner mit den .jsonl-Dateien (~/.claude/projects)')}
      ${feld('codexLogs', 'Codex-Logs', '~/.codex/sessions')}
      ${feld('agyLogs', 'Antigravity-Daten', '~/.gemini/antigravity-cli')}
    </div></${Abschnitt}>`;
}

const SCHRIFTFARBEN = [['weiss', 'Weiß', '#ffffff'], ['creme', 'Creme', '#f5ead8'], ['eis', 'Eis', '#d8ecff'], ['mint', 'Mint', '#c9f5df'], ['rosa', 'Rosa', '#ffd6e4']];

function Darstellung({ e }) {
  // Designs kommen vom Server (designs/ und data/designs/); nach dem Laden oder Einfügen neu zeichnen
  const [, neuZeichnen] = useState(0);
  const [bericht, setBericht] = useState(null);
  useEffect(() => { const f = () => neuZeichnen((n) => n + 1); window.addEventListener('kz-looks', f); return () => window.removeEventListener('kz-looks', f); }, []);
  const designsEinfuegen = async (ev) => {
    const dateien = [...ev.target.files];
    ev.target.value = '';
    if (!dateien.length) return;
    try {
      const liste = await Promise.all(dateien.slice(0, 55).map(async (d) => (d.size > 16 * 1024 ? { name: d.name, zuGross: true } : { name: d.name, text: await d.text() })));
      const r = await api('/api/designs/import', { body: { dateien: liste } });
      setBericht(r.bericht);
      await looksLaden();
    } catch (x) { toast(x.message || 'Designs konnten nicht gespeichert werden', { fehler: true }); }
  };
  const designLoeschen = async (id) => {
    try { await api('/api/designs/loeschen', { body: { id } }); await looksLaden(); speichern({ look: STANDARD_LOOK }, 'Design entfernt'); } catch (x) { toast(x.message || 'Nicht möglich', { fehler: true }); }
  };
  const [f, setF, geaendert] = useEntwurf({ ...STANDARD_FARBEN, ...(e.farben || {}) });
  const durchsicht = Number(e.durchsicht) || 0;
  const hintergrund = e.hintergrund || 'ton';
  const wahl = (name, liste, aktiv, patch) => html`<div class="zeile" style="margin-bottom:12px;flex-wrap:wrap"><span style="min-width:110px">${name}</span>
    <div class="gruppe" role="group" aria-label=${name}>${liste.map(([id, text, farbe]) => html`<button style="white-space:nowrap" class=${aktiv === id ? 'aktiv' : ''} aria-pressed=${aktiv === id} onClick=${() => speichern(patch(id))}>
      ${farbe && html`<span aria-hidden="true" style=${`display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:5px;background:${farbe}`}></span>`}${text}</button>`)}</div></div>`;
  const bildWaehlen = async (ev) => {
    const datei = ev.target.files[0];
    ev.target.value = '';
    if (!datei) return;
    try { await bildMerken(datei); } catch { return toast('Das Bild konnte nicht gespeichert werden', { fehler: true }); }
    if (hintergrund === 'bild') designAnwenden(e); else speichern({ hintergrund: 'bild' });
  };
  // Direkt nach dem Laden der Seite kennt LOOKS nur die Tafel (die anderen holt looksLaden): dann gilt, was gerade wirklich zu sehen ist
  const aktiv = lookVon(e.look), look = aktiv.id;
  // Eigene Signal- und Schriftfarbe je Design (nicht bei der Abfahrtstafel): Original, Vorschläge oder frei gewählt
  const lf = lookFarbenVon(e, look);
  const lfPatch = (art, v) => ({ lookFarben: { [look]: { ...lf, [art]: v } } });
  const farbWahl = (name, art, liste) => html`<div class="zeile" style="margin-bottom:12px;flex-wrap:wrap"><span style="min-width:110px">${name}</span>
    <div class="gruppe" role="group" aria-label=${name}>
      <button class=${lf[art] ? '' : 'aktiv'} aria-pressed=${!lf[art]} onClick=${() => lf[art] && speichern(lfPatch(art, ''), name)}>Original</button>
      ${liste.map(([, text, farbe]) => html`<button style="white-space:nowrap" class=${lf[art] === farbe ? 'aktiv' : ''} aria-pressed=${lf[art] === farbe} onClick=${() => speichern(lfPatch(art, farbe), name)}>
        <span aria-hidden="true" style=${`display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:5px;background:${farbe}`}></span>${text}</button>`)}
    </div>
    <input type="color" value=${lf[art] || aktiv.vorschau[art === 'akzent' ? 3 : 2]} aria-label=${`${name} frei wählen`}
      style="width:40px;height:30px;padding:0;border:0;background:none;margin-left:6px"
      onInput=${(ev) => designAnwenden({ ...e, lookFarben: { ...e.lookFarben, ...lfPatch(art, ev.target.value).lookFarben } })}
      onChange=${(ev) => speichern(lfPatch(art, ev.target.value), name)} /></div>`;
  return html`<${Abschnitt} titel="Darstellung" geaendert=${geaendert} onSpeichern=${() => speichern({ farben: f }, 'Farben gespeichert')}>
    <div data-roh>${wahl('🌐', SPRACHEN, e.sprache || 'en', (sprache) => ({ sprache }))}</div>
    <div class="muted klein" style="margin-bottom:8px">Designs</div>
    <div class="looks" role="radiogroup" aria-label="Designs">
      ${LOOKS.map((l) => html`<button class=${`look ${look === l.id ? 'aktiv' : ''}`} role="radio" aria-checked=${look === l.id} data-vorschau=${l.id}
        style=${{ '--v-bg': l.vorschau[0], '--v-fl': l.vorschau[1], '--v-tx': l.vorschau[2], '--v-ak': l.vorschau[3] }} onClick=${() => look !== l.id && speichern({ look: l.id }, 'Design gewechselt')}>
        <span class="look-bild" aria-hidden="true"><span class="look-titel">Aa</span><span class="look-flaeche"><i></i><i></i><i></i></span><span class="look-knopf"></span></span>
        <span class="look-name">${l.name}</span><span class="look-vorbild">${l.vorbild}</span></button>`)}
    </div>
    <div class="zeile" style="margin-bottom:12px;flex-wrap:wrap;gap:8px">
      <label class="knopf" style="cursor:pointer">Designs einfügen<input type="file" accept=".json,application/json" multiple hidden onChange=${designsEinfuegen} /></label>
      ${aktiv.eingebaut === false && html`<button class="knopf" onClick=${() => designLoeschen(look)}>Dieses Design entfernen</button>`}
      <a class="knopf" href="/designer.html" target="_blank" rel="noopener">Designer öffnen</a>
      <span class="muted klein">Die Dateien werden auf dem Server gespeichert und gelten dann auf allen Geräten.</span>
    </div>
    ${bericht && html`<ul class="muted klein" style="margin:0 0 12px;padding-left:18px" aria-live="polite">${bericht.map((b) => html`<li><strong>${b.datei}</strong>: ${b.art === 'uebernommen' ? 'übernommen' : b.art === 'umbenannt' ? 'übernommen, umbenannt' : 'übersprungen'} – ${b.text}</li>`)}</ul>`}
    ${wahl('Navigation', NAVIGATION, e.navigation || 'links', (navigation) => ({ navigation }))}
    ${look === 'winter' ? html`<div class="zeile" style="margin-bottom:12px"><span style="min-width:110px">Schneefall</span><span class="muted klein">Beim Design Winter schneit es immer.</span></div>`
      : wahl('Schneefall', [['aus', 'Aus'], ['an', 'An']], e.schnee === true ? 'an' : 'aus', (v) => ({ schnee: v === 'an' }))}
    ${look === 'tafel' ? html`
      ${wahl('Farbschema', SCHEMEN, e.theme || 'dunkel', (theme) => ({ theme }))}
      ${wahl('Schriftart', SCHRIFTEN, e.schrift || 'tafel', (schrift) => ({ schrift }))}
      ${wahl('Signalfarbe', AKZENTE, e.akzent || 'orange', (akzent) => ({ akzent }))}
      ${wahl('Hintergrund', HINTERGRUENDE, hintergrund, (h) => ({ hintergrund: h }))}
      ${hintergrund === 'bild' && html`<div class="zeile" style="margin-bottom:12px"><label class="knopf klein"><${Icon} n="upload" /> Bild wählen<input type="file" accept="image/*" hidden onChange=${bildWaehlen} /></label>
        <span class="muted klein">Das Bild bleibt nur auf diesem Gerät.</span></div>`}`
    : html`${farbWahl('Signalfarbe', 'akzent', AKZENTE)}${farbWahl('Schriftfarbe', 'schrift', SCHRIFTFARBEN)}`}
    <label class="zeile" style="margin-bottom:14px"><span style="min-width:110px">Durchsicht</span>
      <input type="range" min="0" max="70" step="5" value=${durchsicht} onInput=${(ev) => designAnwenden({ ...e, durchsicht: ev.target.value })}
        onChange=${(ev) => { const d = Number(ev.target.value); speichern(d && hintergrund === 'ton' ? { durchsicht: d, hintergrund: 'verlauf' } : { durchsicht: d }); }} />
      <span class="num">${durchsicht} %</span></label>
    <div class="muted klein" style="margin-bottom:8px">Eine Farbe pro KI – gilt überall (Diagramme, Abzeichen, Verlauf).</div>
    <div class="formular">
      ${[...WER, { id: 'rtk', name: 'rtk' }].map((w) => html`<label class="zeile" style="gap:8px">
        <input type="color" value=${f[w.id]} onInput=${(ev) => setF({ ...f, [w.id]: ev.target.value })} style="width:40px;height:30px;padding:0;border:0;background:none" aria-label=${`Farbe ${w.name}`} />${w.name}</label>`)}
    </div>
    <button class="knopf klein" style="margin-top:10px" onClick=${() => { for (const k of Object.keys(STANDARD_FARBEN)) document.documentElement.style.removeProperty(`--ki-${k}`); speichern({ farben: {} }, 'Standardfarben'); }}>Standardfarben</button>
  </${Abschnitt}>`;
}

function Limits({ e }) {
  const [l, setL, geaendert] = useEntwurf(e.limits);
  const zahlOderNull = (v) => (v === '' || v == null ? null : Math.max(0, Number(String(v).replace(/\./g, ''))) || null);
  return html`<${Abschnitt} titel="Token-Limits" geaendert=${geaendert} onSpeichern=${() => speichern({ limits: l }, 'Limits gespeichert')}>
    <div class="muted klein" style="margin-bottom:10px">Warnung ab 80 % (gelb) und 100 % (rot). Leer = kein Limit. Woche = Montag bis heute.</div>
    <table class="tabelle"><thead><tr><th>KI</th><th class="num">Tageslimit</th><th class="num">Wochenlimit</th></tr></thead><tbody>
      ${KIS.map((k) => html`<tr><td><${WerPunkt} w=${k.id} /> ${k.name}</td>
        ${['tag', 'woche'].map((a) => html`<td><input type="text" inputmode="numeric" class="num" placeholder="kein Limit" value=${l[k.id]?.[a] ?? ''}
          onInput=${(ev) => setL({ ...l, [k.id]: { ...(l[k.id] || {}), [a]: zahlOderNull(ev.target.value) } })} aria-label=${`${a === 'tag' ? 'Tageslimit' : 'Wochenlimit'} ${k.name}`} /></td>`)}</tr>`)}
    </tbody></table></${Abschnitt}>`;
}

function ZwEinst({ e }) {
  const [z, setZ, geaendert] = useEntwurf(e.zwischenablage);
  return html`<${Abschnitt} titel="Zwischenablage" geaendert=${geaendert} onSpeichern=${() => speichern({ zwischenablage: { ...z, max: Math.max(10, Number(z.max) || 1000),
      ausgeschlosseneApps: (Array.isArray(z.ausgeschlosseneApps) ? z.ausgeschlosseneApps : String(z.ausgeschlosseneApps).split('\n')).map((x) => x.trim()).filter(Boolean) } })}>
    <div style="display:grid;gap:10px">
      <label class="zeile"><input type="checkbox" checked=${z.aktiv} onChange=${(ev) => setZ({ ...z, aktiv: ev.target.checked })} /> Wächter aktiv (speichert, was du kopierst)</label>
      <label class="feld">Höchstens so viele Einträge (gepinnte zählen nicht)<input type="number" min="10" value=${z.max} onInput=${(ev) => setZ({ ...z, max: ev.target.value })} style="max-width:160px" /></label>
      <label class="feld">Ausgeschlossene Apps (Programmname, einer pro Zeile)
        <textarea class="mono" rows="5" value=${Array.isArray(z.ausgeschlosseneApps) ? z.ausgeschlosseneApps.join('\n') : z.ausgeschlosseneApps}
          onInput=${(ev) => setZ({ ...z, ausgeschlosseneApps: ev.target.value })} /></label>
      <div class="muted klein">Immer ausgeschlossen: Inhalte, die Passwort-Manager als geheim markieren, und Texte, die wie Passwort, Token oder API-Key aussehen.</div>
    </div></${Abschnitt}>`;
}

// Morgen-Briefing aufs Handy (server/briefing.js): An/Aus, Uhrzeit und ein Testknopf
function Briefing({ e }) {
  const [b, setB, geaendert] = useEntwurf(e.briefing || { aktiv: true, uhrzeit: '07:30' });
  const [antwort, setAntwort] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const testen = async () => {
    setLaeuft(true);
    try { setAntwort(await api('/api/briefing/jetzt', { body: {} })); } catch (x) { toast(x.message, { fehler: true }); }
    setLaeuft(false);
  };
  return html`<${Abschnitt} titel="Morgen-Briefing" geaendert=${geaendert} onSpeichern=${() => speichern({ briefing: { aktiv: !!b.aktiv, uhrzeit: b.uhrzeit || '07:30' } })}>
    <div style="display:grid;gap:10px">
      <label class="zeile"><input type="checkbox" checked=${b.aktiv} onChange=${(ev) => setB({ ...b, aktiv: ev.target.checked })} /> Jeden Morgen aufs Handy schicken</label>
      <label class="feld">Uhrzeit (deutsche Zeit)<input type="time" value=${b.uhrzeit} onInput=${(ev) => setB({ ...b, uhrzeit: ev.target.value })} style="max-width:160px" /></label>
      <div class="muted klein">Termine, Fristen & Abos, fällige Aufgaben, Bewerbungen und neuer Eingang. Es kommt nur, wenn etwas ansteht, höchstens einmal am Tag und nur über den Internet-Server. War der Server zur Uhrzeit aus, kommt es noch bis 6 Stunden danach.</div>
      <div class="zeile"><button class="knopf" onClick=${testen} disabled=${laeuft}><${Icon} n="senden" /> Jetzt als Test schicken</button></div>
      ${antwort && html`<pre class="mono klein" style="white-space:pre-wrap;margin:0">${`${antwort.titel}\n${antwort.text}`}</pre>`}
    </div></${Abschnitt}>`;
}

function Preise({ e }) {
  const [p, setP, g1] = useEntwurf(e.preise || {});
  const [kurs, setKurs, g2] = useEntwurf(e.usdZuEur ?? 0.86);
  const zeilen = Object.entries(p);
  const setze = (m, k, v) => setP({ ...p, [m]: { ...p[m], [k]: k === 'waehrung' ? v : Number(String(v).replace(',', '.')) || 0 } });
  const neu = () => { const m = prompt('Modellname oder Anfang davon (z. B. gpt-6-astra)'); if (m?.trim()) setP({ ...p, [m.trim()]: { input: 0, output: 0, cacheWrite: 0, cacheRead: 0, waehrung: 'EUR' } }); };
  return html`<${Abschnitt} titel="Preise pro Modell" geaendert=${g1 || g2} onSpeichern=${() => speichern({ preise: p, usdZuEur: Number(String(kurs).replace(',', '.')) || 0.86 }, 'Preise gespeichert')}>
    <div class="zeile muted klein" style="margin-bottom:10px">Preis pro 1 Mio. Tokens. Der längste passende Modell-Anfang gilt. USD wird umgerechnet mit
      <input type="text" value=${kurs} onInput=${(ev) => setKurs(ev.target.value)} style="width:70px" class="num" aria-label="USD zu EUR" /> € pro $ (bitte gelegentlich prüfen).</div>
    <div class="tabelle-huelle"><table class="tabelle"><thead><tr><th>Modell</th><th class="num">Input</th><th class="num">Output</th><th class="num">Cache schreiben</th><th class="num">Cache lesen</th><th>Währung</th><th></th></tr></thead><tbody>
      ${zeilen.map(([m, w]) => html`<tr key=${m}><td class="mono klein">${m}</td>
        ${['input', 'output', 'cacheWrite', 'cacheRead'].map((k) => html`<td><input type="text" inputmode="decimal" class="num" style="min-width:70px" value=${dezimal(w[k] ?? 0)}
          onChange=${(ev) => setze(m, k, ev.target.value)} aria-label=${`${k} ${m}`} /></td>`)}
        <td><select value=${w.waehrung || 'EUR'} onChange=${(ev) => setze(m, 'waehrung', ev.target.value)} style="width:auto"><option>EUR</option><option>USD</option></select></td>
        <td><button class="icon-knopf" aria-label=${`${m} entfernen`} onClick=${() => { const n = { ...p }; delete n[m]; setP(n); }}><${Icon} n="loeschen" /></button></td></tr>`)}
    </tbody></table></div>
    <button class="knopf klein" style="margin-top:10px" onClick=${neu}><${Icon} n="plus" /> Modell hinzufügen</button>
    <div class="muted klein" style="margin-top:8px">Codex (ChatGPT Plus) und Antigravity laufen über Abos – ohne Eintrag zeigt die Tokens-Seite „kein Preis“.</div>
  </${Abschnitt}>`;
}

// Fehler-Logs (server/fehlerlog.js) als eine Textdatei, zum Anhängen an eine Fehlermeldung
function FehlerLogs() {
  return html`<${Abschnitt} titel="Fehler-Logs">
    <div class="muted klein" style="margin-bottom:12px">Signalbox schreibt immer mit, was passiert: Anfragen, Verbindungen, Fehler und Abstürze, nie Inhalte. Passwörter, Tokens und Mailadressen werden entfernt. Dateinamen können vorkommen: kurz durchsehen, bevor du die Datei weitergibst.</div>
    <a class="knopf" href="/api/fehlerlog" download><${Icon} n="download" /> Logs herunterladen</a>
  </${Abschnitt}>`;
}

function Sicherung() {
  const [s, setS] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const laden = () => api('/api/sicherungen').then(setS).catch((e) => setS({ fehler: e.message, liste: [] }));
  useEffect(() => { laden(); }, []);
  const sichern = async () => { setLaeuft(true); try { const r = await api('/api/sichern', { body: {} }); toast(`Gesichert: ${r.name}`); laden(); } catch (e) { toast(e.message, { fehler: true }); } setLaeuft(false); };
  const wiederherstellen = async (name) => {
    if (!confirm(`„${name}“ wiederherstellen?\n\nDer aktuelle Stand wird vorher automatisch gesichert.`)) return;
    setLaeuft(true);
    try { const r = await api('/api/wiederherstellen', { body: { name } }); toast(`Wiederhergestellt. Vorheriger Stand: ${r.vorher}`); laden(); } catch (e) { toast(e.message, { fehler: true }); }
    setLaeuft(false);
  };
  const hochladen = async (ev) => {
    const datei = ev.target.files[0];
    if (!datei) return;
    const dataUrl = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(datei); });
    try { const r = await api('/api/sicherung-hochladen', { body: { name: datei.name, dataUrl } }); toast(`Hochgeladen: ${r.name}`); laden(); } catch (e) { toast(e.message, { fehler: true }); }
    ev.target.value = '';
  };
  return html`<${Abschnitt} titel="Daten sichern">
    <div class="zeile" style="margin-bottom:12px">
      <button class="knopf primaer" onClick=${sichern} disabled=${laeuft}><${Icon} n="datenbank" /> Daten sichern (zip)</button>
      <label class="knopf"><${Icon} n="upload" /> Sicherung hochladen<input type="file" accept=".zip" hidden onChange=${hochladen} /></label>
      <span class="muted klein mono" style="margin-left:auto">${s?.ordner || ''}</span>
    </div>
    ${s?.fehler && html`<${Fehler} text=${s.fehler} />`}
    ${!s ? html`<${Skeleton} zeilen=${3} />` : s.liste.length === 0 ? html`<${Leer} icon="datenbank">Noch keine Sicherung. Zusätzlich legt die App vor jedem Schreiben automatisch eine Kopie in data/backup/ an.</${Leer}>`
      : html`<table class="tabelle"><thead><tr><th>Datei</th><th>Zeit</th><th class="num">Größe</th><th></th></tr></thead><tbody>
        ${s.liste.map((x) => html`<tr><td class="mono klein">${x.name}</td><td class="num" style="text-align:left">${datumZeit(x.zeit)}</td><td class="num">${zahl(x.groesse / 1024)} KB</td>
          <td style="text-align:right;white-space:nowrap"><a class="knopf klein" href=${`/api/sicherung/${x.name}`} download><${Icon} n="download" /> Laden</a>
          <button class="knopf klein gefahr" onClick=${() => wiederherstellen(x.name)} disabled=${laeuft}><${Icon} n="neuladen" /> Wiederherstellen</button></td></tr>`)}
      </tbody></table>`}
  </${Abschnitt}>`;
}

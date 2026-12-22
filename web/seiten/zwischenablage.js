import { html, useState, useEffect } from '/vendor/preact-htm.js';
import { Icon } from '../icons.js';
import { t as uebersetzt } from '../sprache.js';
import { useStore, aktion, toast, relativ, datumZeit, zahl, kopieren, hervorheben, Markdown } from '../util.js';
import { Leer, Fehler, Skeleton, Dialog } from '../komponenten.js';

const hole = (k, d) => { try { return JSON.parse(localStorage.getItem(`kz.${k}`)) ?? d; } catch { return d; } };
const merke = (k, v) => { try { localStorage.setItem(`kz.${k}`, JSON.stringify(v)); } catch {} };
const ABLAGE_ARTEN = [{ id: 'snippet', name: 'Snippet', icon: 'code' }, { id: 'link', name: 'Link', icon: 'link' }, { id: 'prompt', name: 'Prompt', icon: 'funken' }, { id: 'befehl', name: 'Befehl', icon: 'terminal' }];

async function bildKopieren(pfad) {
  try {
    const blob = await (await fetch(`/${pfad}`)).blob();
    await navigator.clipboard.write([new ClipboardItem({ [blob.type || 'image/png']: blob })]);
    toast('Bild in die Zwischenablage kopiert');
  } catch (e) { toast(`Bild kopieren ging nicht: ${e.message}`, { fehler: true }); }
}

export function Zwischenablage() {
  const [reiter, setReiter] = useState(hole('zwreiter', 'zw'));
  useEffect(() => merke('zwreiter', reiter), [reiter]);
  const [ablageVorlage, setVorlage] = useState(null);
  return html`
    <div class="reiter" role="tablist">
      <button role="tab" aria-selected=${reiter === 'zw'} class=${reiter === 'zw' ? 'aktiv' : ''} onClick=${() => setReiter('zw')}>Zwischenablage</button>
      <button role="tab" aria-selected=${reiter === 'ablage'} class=${reiter === 'ablage' ? 'aktiv' : ''} onClick=${() => setReiter('ablage')}>Ablage</button>
    </div>
    ${reiter === 'zw' ? html`<${ZwListe} inAblage=${(v) => { setVorlage(v); setReiter('ablage'); }} />` : html`<${Ablage} vorlage=${ablageVorlage} fertig=${() => setVorlage(null)} />`}`;
}

function ZwListe({ inAblage }) {
  const s = useStore();
  const [q, setQ] = useState('');
  const [art, setArt] = useState('');
  const [bild, setBild] = useState(null);
  if (!s.geladen) return html`<div class="karte"><${Skeleton} zeilen=${8} /></div>`;
  const ein = s.einstellungen.zwischenablage;
  const alle = s.zwischenablage.eintraege;
  const w = q.toLowerCase();
  const liste = alle.filter((e) => (!art || (art === 'gepinnt' ? e.gepinnt : e.art === art)) && (!w || `${e.inhalt || ''} ${e.app || ''}`.toLowerCase().includes(w)))
    .sort((a, b) => (b.gepinnt - a.gepinnt) || String(b.zuletzt).localeCompare(String(a.zuletzt)));
  const pause = () => aktion('einstellungen.update', { patch: { zwischenablage: { aktiv: !ein.aktiv } } }).then(() => toast(ein.aktiv ? 'Wächter pausiert' : 'Wächter läuft wieder'));

  return html`
    <${Fehler} text=${s.fehler.zwischenablage} />
    ${!ein.aktiv && html`<div class="hinweisbox zeile"><${Icon} n="pause" /> Der Zwischenablage-Wächter ist pausiert. Neue Kopien werden nicht gespeichert.</div>`}
    <div class="zeile">
      <input type="search" class="wachsen" placeholder="Zwischenablage durchsuchen …" value=${q} onInput=${(e) => setQ(e.target.value)} aria-label="Durchsuchen" style="max-width:360px" />
      <div class="gruppe" role="group" aria-label="Art">${[['', 'Alle'], ['text', 'Text'], ['link', 'Links'], ['bild', 'Bilder'], ['gepinnt', 'Gepinnt']].map(([k, n]) =>
        html`<button class=${art === k ? 'aktiv' : ''} aria-pressed=${art === k} onClick=${() => setArt(k)}>${n}</button>`)}</div>
      <span class="muted klein" style="margin-left:auto">${zahl(alle.length)} Einträge (max. ${zahl(ein.max)}, gepinnte bleiben)</span>
      <button class="knopf klein" onClick=${pause}><${Icon} n=${ein.aktiv ? 'pause' : 'play'} /> ${ein.aktiv ? 'Pausieren' : 'Fortsetzen'}</button>
      <button class="knopf klein gefahr" onClick=${() => confirm('Alle Einträge außer den gepinnten löschen?') && aktion('zwischenablage.loeschen', { alle: true })}><${Icon} n="loeschen" /> Leeren</button>
    </div>
    <section class="karte" style="padding:0">
      ${liste.length === 0 ? html`<${Leer} icon="zwischenablage">${alle.length ? 'Nichts gefunden.' : 'Noch nichts kopiert. Der Wächter startet mit start.bat und speichert alles, was du kopierst (außer Passwörtern).'}</${Leer}>`
        : liste.slice(0, 300).map((e) => html`<div class="clip" key=${e.id}>
          <div style="flex:1;min-width:0">
            ${e.art === 'bild' ? html`<img src=${`/${e.bild}`} alt="kopiertes Bild" style="cursor:zoom-in" onClick=${() => setBild(e.bild)} />`
              : e.art === 'link' ? html`<a href=${e.inhalt} target="_blank" rel="noopener noreferrer" class="vorschau" style="display:block">${e.inhalt}</a>`
              : html`<div class="vorschau" title=${e.inhalt.length > 400 ? `${zahl(e.inhalt.length)} Zeichen` : ''}>${e.inhalt.slice(0, 600)}</div>`}
            <div class="klein muted zeile" style="margin-top:4px;gap:10px">
              ${e.gepinnt && html`<span class="abzeichen" style="--f: var(--accent)">gepinnt</span>`}
              <span title=${datumZeit(e.zuletzt)}>${relativ(e.zuletzt)}</span>
              ${e.app && html`<span>${uebersetzt('aus')} ${e.app.replace(/\.exe$/i, '')}</span>`}
              ${e.anzahl > 1 && html`<span>${e.anzahl}× kopiert</span>`}
            </div>
          </div>
          <div class="aktionen">
            <button class="icon-knopf" title="Wieder kopieren" aria-label="Wieder in die Zwischenablage kopieren" onClick=${() => (e.art === 'bild' ? bildKopieren(e.bild) : kopieren(e.inhalt))}><${Icon} n="kopieren" /></button>
            <button class="icon-knopf" title=${e.gepinnt ? 'Lösen' : 'Anpinnen'} aria-label="Anpinnen" style=${e.gepinnt ? { color: 'var(--accent)' } : null} onClick=${() => aktion('zwischenablage.update', { id: e.id, gepinnt: !e.gepinnt })}><${Icon} n="pin" /></button>
            ${e.art !== 'bild' && html`<button class="icon-knopf" title="In die Ablage verschieben" aria-label="In die Ablage verschieben" onClick=${() => inAblage({ inhalt: e.inhalt, art: e.art === 'link' ? 'link' : 'snippet', zwId: e.id })}><${Icon} n="archiv" /></button>`}
            <button class="icon-knopf" title="Löschen" aria-label="Löschen" onClick=${() => aktion('zwischenablage.loeschen', { id: e.id })}><${Icon} n="loeschen" /></button>
          </div></div>`)}
    </section>
    ${bild && html`<${Dialog} titel="Bild aus der Zwischenablage" onClose=${() => setBild(null)} breit=${true}><img src=${`/${bild}`} alt="" style="max-width:100%" /></${Dialog}>`}`;
}

function Ablage({ vorlage, fertig }) {
  const s = useStore();
  const [ordner, setOrdner] = useState(null);
  const [q, setQ] = useState('');
  const [tag, setTag] = useState('');
  const [bearbeite, setBearbeite] = useState(null);
  const [offen, setOffen] = useState({});
  useEffect(() => { if (vorlage) setBearbeite({ titel: '', tags: '', ordner: ordner || '', sprache: '', ...vorlage }); }, [vorlage]);
  if (!s.geladen) return html`<div class="karte"><${Skeleton} zeilen=${8} /></div>`;
  const a = s.ablage;
  const w = q.toLowerCase();
  const liste = a.eintraege.filter((e) => (ordner == null || e.ordner === ordner) && (!tag || (e.tags || []).includes(tag))
    && (!w || `${e.titel} ${e.inhalt} ${(e.tags || []).join(' ')}`.toLowerCase().includes(w))).sort((x, y) => String(y.aktualisiert).localeCompare(String(x.aktualisiert)));
  const tags = [...new Set(a.eintraege.flatMap((e) => e.tags || []))].sort();
  const neuerOrdner = () => { const n = prompt('Name des neuen Ordners'); if (n?.trim()) aktion('ablage.ordner', { neu: n.trim() }); };
  const ordnerUmbenennen = (o) => { const n = prompt('Neuer Name', o); if (n?.trim() && n !== o) aktion('ablage.ordner', { alt: o, neu: n.trim() }).then(() => setOrdner(n.trim())); };

  return html`
    <${Fehler} text=${s.fehler.ablage} />
    <div class="zwei-spalten">
      <nav class="karte ordnerliste" aria-label="Ordner">
        <button class=${ordner == null ? 'aktiv' : ''} onClick=${() => setOrdner(null)}><${Icon} n="archiv" /> Alles<span class="anz">${a.eintraege.length}</span></button>
        ${a.ordner.map((o) => html`<button class=${ordner === o ? 'aktiv' : ''} onClick=${() => setOrdner(o)} onDblClick=${() => ordnerUmbenennen(o)} title="Doppelklick zum Umbenennen">
          <${Icon} n="projekte" /> ${o}<span class="anz">${a.eintraege.filter((e) => e.ordner === o).length}</span></button>`)}
        <button onClick=${neuerOrdner} class="muted"><${Icon} n="plus" /> Neuer Ordner</button>
        ${ordner && html`<button class="muted" onClick=${() => confirm(`Ordner „${ordner}“ löschen? Die Einträge bleiben erhalten (ohne Ordner).`) && aktion('ablage.ordner', { loeschen: ordner }).then(() => setOrdner(null))}><${Icon} n="loeschen" /> Ordner löschen</button>`}
      </nav>
      <div style="min-width:0;display:grid;gap:12px">
        <div class="zeile">
          <input type="search" class="wachsen" placeholder="Ablage durchsuchen …" value=${q} onInput=${(e) => setQ(e.target.value)} aria-label="Ablage durchsuchen" />
          <select value=${tag} onChange=${(e) => setTag(e.target.value)} style="width:auto" aria-label="Tag"><option value="">Alle Tags</option>${tags.map((t) => html`<option value=${t}>${t}</option>`)}</select>
          <button class="knopf primaer" onClick=${() => setBearbeite({ titel: '', inhalt: '', art: 'snippet', ordner: ordner || '', tags: '', sprache: '' })}><${Icon} n="plus" /> Neu</button>
        </div>
        ${liste.length === 0 ? html`<div class="karte"><${Leer} icon="archiv">${a.eintraege.length ? 'Nichts gefunden.' : 'Die Ablage ist leer. Lege Snippets, Links, Prompts und Befehle an, die du oft brauchst – oder verschiebe etwas aus der Zwischenablage hierher.'}</${Leer}></div>`
          : liste.map((e) => { const typ = ABLAGE_ARTEN.find((x) => x.id === e.art) || ABLAGE_ARTEN[0]; const auf = offen[e.id];
            return html`<article class="karte" key=${e.id}>
              <div class="karte-kopf" style="margin-bottom:8px">
                <${Icon} n=${typ.icon} />
                <strong style="cursor:pointer" onClick=${() => setOffen({ ...offen, [e.id]: !auf })}>${e.titel}</strong>
                <span class="tag">${typ.name}</span>${e.ordner && html`<span class="tag">${e.ordner}</span>`}
                ${(e.tags || []).map((t) => html`<span class="tag" style="cursor:pointer" onClick=${() => setTag(t)}>#${t}</span>`)}
                <div class="rechts">
                  <button class="icon-knopf" title="Kopieren" aria-label="Kopieren" onClick=${() => kopieren(e.inhalt)}><${Icon} n="kopieren" /></button>
                  <button class="icon-knopf" title="Bearbeiten" aria-label="Bearbeiten" onClick=${() => setBearbeite({ ...e, tags: (e.tags || []).join(', ') })}><${Icon} n="stift" /></button>
                  <button class="icon-knopf" title="Löschen" aria-label="Löschen" onClick=${() => confirm(`„${e.titel}“ löschen?`) && aktion('ablage.loeschen', { id: e.id })}><${Icon} n="loeschen" /></button>
                </div></div>
              ${e.art === 'link' ? html`<a href=${e.inhalt.trim()} target="_blank" rel="noopener noreferrer" class="mono">${e.inhalt.trim()}</a>`
                : e.art === 'prompt' ? html`<div style=${auf ? null : { maxHeight: '140px', overflow: 'hidden' }}><${Markdown} text=${e.inhalt} /></div>`
                : html`<div class="markdown"><pre style=${auf ? { margin: 0 } : { margin: 0, maxHeight: '160px', overflow: 'hidden' }}><code class="hljs" dangerouslySetInnerHTML=${{ __html: hervorheben(e.inhalt, e.sprache) }} /></pre></div>`}
              ${e.inhalt.split('\n').length > 7 && html`<button class="knopf klein" style="margin-top:6px" onClick=${() => setOffen({ ...offen, [e.id]: !auf })}>${auf ? 'Weniger' : 'Alles zeigen'}</button>`}
            </article>`; })}
      </div>
    </div>
    ${bearbeite && html`<${AblageDialog} e=${bearbeite} ordner=${a.ordner} onClose=${() => { setBearbeite(null); fertig(); }} />`}`;
}

function AblageDialog({ e, ordner, onClose }) {
  const [f, setF] = useState(e);
  const set = (k) => (ev) => setF({ ...f, [k]: ev.target.value });
  const speichern = async () => {
    if (!f.inhalt?.trim()) return toast('Inhalt fehlt', { fehler: true });
    const daten = { titel: f.titel, inhalt: f.inhalt, art: f.art, ordner: f.ordner || null, tags: f.tags, sprache: f.sprache || null };
    if (f.id) await aktion('ablage.update', { id: f.id, ...daten });
    else {
      await aktion('ablage.neu', daten);
      if (f.zwId) await aktion('zwischenablage.loeschen', { id: f.zwId });
      toast('In der Ablage gespeichert');
    }
    onClose();
  };
  return html`<${Dialog} titel=${f.id ? 'Ablage-Eintrag bearbeiten' : 'Neu in der Ablage'} onClose=${onClose} breit=${true}
    fuss=${html`<button class="knopf" onClick=${onClose}>Abbrechen</button><button class="knopf primaer" onClick=${speichern}><${Icon} n="check" /> Speichern</button>`}>
    <div class="formular">
      <label class="feld breit">Titel<input autofocus value=${f.titel} onInput=${set('titel')} placeholder="leer = erste Zeile" /></label>
      <label class="feld">Art<select value=${f.art} onChange=${set('art')}>${ABLAGE_ARTEN.map((x) => html`<option value=${x.id}>${x.name}</option>`)}</select></label>
      <label class="feld">Ordner<input list="ablage-ordner" value=${f.ordner || ''} onInput=${set('ordner')} placeholder="ohne Ordner" />
        <datalist id="ablage-ordner">${ordner.map((o) => html`<option value=${o} />`)}</datalist></label>
      <label class="feld">Tags (mit Komma)<input value=${f.tags} onInput=${set('tags')} /></label>
      <label class="feld">Sprache (für Hervorhebung)<input value=${f.sprache || ''} onInput=${set('sprache')} placeholder="z. B. bash, powershell, js" /></label>
      <label class="feld breit">Inhalt (Markdown bei Prompts)<textarea rows="12" class="mono" value=${f.inhalt} onInput=${set('inhalt')}
        onKeyDown=${(ev) => ev.key === 'Enter' && ev.ctrlKey && speichern()} /></label>
    </div></${Dialog}>`;
}

import { html, useState, useRef } from '/vendor/preact-htm.js';
import { Icon } from '../icons.js';
import { useStore, aktion, api, holen, toast, datumZeit, relativ, werName, PRIO, projektVon, geh } from '../util.js';
import { Leer, Fehler, Skeleton, WerAbzeichen, PrioAbzeichen, Dialog } from '../komponenten.js';

const ARTEN = [{ id: 'aufgabe', name: 'Aufgabe' }, { id: 'idee', name: 'Idee' }, { id: 'bug', name: 'Bug' }, { id: 'frage', name: 'Frage' }];
const STATUS = {
  neu: { name: 'Neu', f: 'var(--accent)' },
  gelesen: { name: 'Von Claude gelesen', f: 'var(--ki-claude)' },
  erledigt: { name: 'Erledigt', f: 'var(--ok)' },
  verschoben: { name: 'In Projekt verschoben', f: 'var(--st-fertig)' },
};

// Datei im Original anhängen (Bild, PDF, Video, HEIC … nichts wird verkleinert oder umgerechnet) → Pfad relativ zu data/
async function anhangHochladen(datei) {
  const r = await holen(`/api/anhang/roh?name=${encodeURIComponent(datei.name || 'datei')}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: datei });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.fehler || `Fehler ${r.status}`);
  return j.pfad;
}
const BILD = /\.(png|jpe?g|gif|webp)$/i;
const anhangName = (p) => p.split('/').pop().replace(/^datei-[0-9a-f]{6}-/, '');
// Bilder als Vorschau, alles andere als Dateiname zum Herunterladen
function AnhangAnzeige({ pfad, onBild, onEntfernen }) {
  const knopf = onEntfernen && html`<button class="icon-knopf" style=${BILD.test(pfad) ? 'position:absolute;top:0;right:0;background:var(--card)' : ''} aria-label="Anhang entfernen" onClick=${onEntfernen}><${Icon} n="x" g=${12} /></button>`;
  return BILD.test(pfad)
    ? html`<span style="position:relative"><img src=${`/${pfad}`} alt=${anhangName(pfad)} onClick=${onBild ? () => onBild(pfad) : null} />${knopf}</span>`
    : html`<span class="tag" style="display:inline-flex;align-items:center;gap:4px"><${Icon} n="datei" g=${12} />${onEntfernen ? anhangName(pfad) : html`<a href=${`/${pfad}`} download=${anhangName(pfad)}>${anhangName(pfad)}</a>`}${knopf}</span>`;
}

// Eingabefeld, das auch die Übersicht nutzt (Schnell-Eingabe)
export function EingangEingabe({ gross = true, platzhalter }) {
  const s = useStore();
  const [text, setText] = useState('');
  const [art, setArt] = useState('aufgabe');
  const [wichtig, setWichtig] = useState('mittel');
  const [projekt, setProjekt] = useState('');
  const [bilder, setBilder] = useState([]);
  const [laedt, setLaedt] = useState(false);
  const feld = useRef();

  const [speichert, setSpeichert] = useState(false);
  const senden = async () => {
    if ((!text.trim() && !bilder.length) || laedt || speichert) return;
    setSpeichert(true);
    try { await aktion('eingang.neu', { text: text.trim(), art, wichtigkeit: wichtig, projekt: projekt || null, anhaenge: bilder }); } finally { setSpeichert(false); }
    setText(''); setBilder([]);
    toast('Im Eingang gespeichert – Claude arbeitet ihn beim nächsten Start ab');
    feld.current?.focus();
  };
  const anhaengen = async (dateien) => {
    if (!dateien.length) return;
    setLaedt(true);
    const r = await Promise.allSettled(dateien.map(anhangHochladen));
    setBilder((b) => [...b, ...r.filter((x) => x.status === 'fulfilled').map((x) => x.value)]);
    r.forEach((x, i) => x.status === 'rejected' && toast(`${dateien[i].name || 'Datei'}: ${x.reason.message}`, { fehler: true }));
    setLaedt(false);
  };
  const einfuegen = (e) => {
    const dateien = [...(e.clipboardData?.files || [])];
    if (!dateien.length) return;
    e.preventDefault();
    anhaengen(dateien);
  };
  return html`<div class=${gross ? 'eingabe-gross' : ''} onDragOver=${(e) => e.preventDefault()} onDrop=${(e) => { e.preventDefault(); anhaengen([...e.dataTransfer.files]); }}>
    <textarea ref=${feld} rows=${gross ? 4 : 2} value=${text} placeholder=${platzhalter || 'Was soll Claude machen? Enter speichert, Shift+Enter = neue Zeile. Bilder und Dateien per Strg+V oder hineinziehen, sie bleiben im Original.'}
      aria-label="Neuer Eingangs-Punkt" onInput=${(e) => setText(e.target.value)} onPaste=${einfuegen}
      onKeyDown=${(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); senden(); } }} />
    ${(bilder.length > 0 || laedt) && html`<div class="anhaenge">
      ${bilder.map((b) => html`<${AnhangAnzeige} pfad=${b} onEntfernen=${() => setBilder(bilder.filter((x) => x !== b))} />`)}
      ${laedt && html`<div class="skeleton" style="width:72px;height:72px"></div>`}</div>`}
    <div class="zeile" style="margin-top:8px">
      <select value=${art} onChange=${(e) => setArt(e.target.value)} style="width:auto" aria-label="Art">${ARTEN.map((a) => html`<option value=${a.id}>${a.name}</option>`)}</select>
      <select value=${wichtig} onChange=${(e) => setWichtig(e.target.value)} style="width:auto" aria-label="Wichtigkeit">${PRIO.map((p) => html`<option value=${p.id}>Wichtigkeit: ${p.name}</option>`)}</select>
      <select value=${projekt} onChange=${(e) => setProjekt(e.target.value)} style="width:auto;max-width:260px" aria-label="Projekt">
        <option value="">Kein Projekt</option>
        ${(s.projekte?.projekte || []).filter((p) => !p.archiviert).sort((a, b) => a.name.localeCompare(b.name, 'de')).map((p) => html`<option value=${p.id}>${p.name}</option>`)}</select>
      <label class="knopf" title="Bilder oder Dateien im Original anhängen"><${Icon} n="upload" /> Datei
        <input type="file" multiple hidden onChange=${(e) => { anhaengen([...e.target.files]); e.target.value = ''; }} /></label>
      <button class="knopf primaer" style="margin-left:auto" onClick=${senden} disabled=${(!text.trim() && !bilder.length) || laedt || speichert}><${Icon} n="senden" /> In den Eingang</button>
    </div></div>`;
}

export function Eingang() {
  const s = useStore();
  const [filter, setFilter] = useState('offen');
  const [bild, setBild] = useState(null);
  if (!s.geladen) return html`<div class="karte"><${Skeleton} zeilen=${6} /></div>`;
  const alle = s.eingang.eintraege.slice().reverse();
  const liste = alle.filter((e) => filter === 'alle' || (filter === 'offen' ? ['neu', 'gelesen'].includes(e.status) : ['erledigt', 'verschoben'].includes(e.status)));
  const zahl = (f) => alle.filter((e) => (f === 'offen' ? ['neu', 'gelesen'].includes(e.status) : ['erledigt', 'verschoben'].includes(e.status))).length;

  return html`
    <${Fehler} text=${s.fehler.eingang} />
    <section class="karte"><${EingangEingabe} /></section>
    <section class="karte">
      <div class="karte-kopf"><h2>Eingang</h2>
        <div class="rechts"><div class="gruppe" role="group" aria-label="Filter">
          ${[['offen', `Offen (${zahl('offen')})`], ['fertig', `Erledigt (${zahl('fertig')})`], ['alle', `Alle (${alle.length})`]].map(([k, n]) =>
            html`<button class=${filter === k ? 'aktiv' : ''} aria-pressed=${filter === k} onClick=${() => setFilter(k)}>${n}</button>`)}</div></div></div>
      ${liste.length === 0 ? html`<${Leer} icon="eingang">${filter === 'offen' ? 'Nichts offen. Schreib oben rein, was Claude machen soll.' : 'Hier ist noch nichts.'}</${Leer}>`
        : liste.map((e) => html`<${Punkt} e=${e} key=${e.id} zeigeBild=${setBild} />`)}
    </section>
    ${bild && html`<${Dialog} titel="Anhang" onClose=${() => setBild(null)} breit=${true}><img src=${`/${bild}`} alt="Anhang" style="max-width:100%" /></${Dialog}>`}`;
}

function Punkt({ e, zeigeBild }) {
  const st = STATUS[e.status] || STATUS.neu;
  const p = e.projekt && projektVon(e.projekt);
  const ep = e.ergebnisProjekt && projektVon(e.ergebnisProjekt);
  return html`<div class="eingang-punkt">
    <div style="flex:1;min-width:0">
      <div class="zeile klein" style="margin-bottom:4px">
        <span class="abzeichen punkt" style=${{ '--f': st.f }}>${st.name}</span>
        <span class="tag">${ARTEN.find((a) => a.id === e.art)?.name || e.art}</span>
        ${e.wichtigkeit !== 'mittel' && html`<${PrioAbzeichen} p=${e.wichtigkeit} />`}
        ${p && html`<a href=${`#/projekte/${encodeURIComponent(p.id)}`}>${p.name}</a>`}
        <span class="muted" title=${datumZeit(e.erstellt)}>${relativ(e.erstellt)}</span>
        ${e.wer !== 'ich' && html`<span class="muted">von <${WerAbzeichen} w=${e.wer} /></span>`}
      </div>
      <div class="text">${e.text}</div>
      ${e.anhaenge?.length > 0 && html`<div class="anhaenge">${e.anhaenge.map((a) => html`<${AnhangAnzeige} pfad=${a} onBild=${zeigeBild} />`)}</div>`}
      ${e.ergebnis && html`<div class="klein zeile" style="margin-top:6px;padding:6px 10px;background:color-mix(in srgb, var(--ok) 10%, var(--card-2));border-radius:6px;gap:6px;flex-wrap:nowrap;align-items:flex-start">
        <span style="color:var(--ok);flex:none"><${Icon} n="checkKreis" g=${14} /></span><span><strong>Ergebnis:</strong> ${e.ergebnis}${ep && html` → <a href=${`#/projekte/${encodeURIComponent(ep.id)}`}>${ep.name}</a>`}
        ${e.bearbeitet && html`<span class="muted"> · ${datumZeit(e.bearbeitet)}</span>`}</span></div>`}
    </div>
    <div class="zeile" style="align-items:flex-start;flex-wrap:nowrap">
      ${['neu', 'gelesen'].includes(e.status)
        ? html`<button class="icon-knopf" title="Selbst als erledigt markieren" aria-label="Als erledigt markieren" onClick=${() => aktion('eingang.update', { id: e.id, status: 'erledigt' })}><${Icon} n="check" /></button>`
        : html`<button class="icon-knopf" title="Wieder öffnen" aria-label="Wieder öffnen" onClick=${() => aktion('eingang.update', { id: e.id, status: 'neu' })}><${Icon} n="neuladen" /></button>`}
      <button class="icon-knopf" title="Löschen" aria-label="Löschen" onClick=${() => confirm('Diesen Eingangs-Punkt löschen?') && aktion('eingang.loeschen', { id: e.id })}><${Icon} n="loeschen" /></button>
    </div>
  </div>`;
}

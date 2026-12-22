// Dateimanager für deinen Cloud-Speicher (über rclone auf dem Server). Pfad steht in der Adresse: #/dateien/Ordner/Unterordner
import { html, useState, useEffect } from '/vendor/preact-htm.js';
import { Icon } from '../icons.js';
import { SPRACHE } from '../sprache.js';
import { api, toast, useRoute, geh, datumZeit, groesse, dateiHochladen } from '../util.js';
import { Fehler, Skeleton, Leer, Dialog } from '../komponenten.js';
import { TeilenDialog, LinksDialog } from './freigaben.js';
import { SpeicherDialog } from './speicher.js';

const ANSEHEN = /\.(pdf|png|jpe?g|gif|webp|heic|mp4|mov|mp3|m4a|wav|txt|md|json|csv|log)$/i;
const LINKS = SPRACHE === 'pl' ? 'Linki' : 'Links'; // nicht über sprachen.json (data-roh am Knopf): dort ist „Links“ die Richtung (Left)
const BILD = /\.(png|jpe?g|gif|webp)$/i;
const ladenUrl = (p, inline) => `/api/dateien/laden?${inline ? 'inline=1&' : ''}pfad=${encodeURIComponent(p)}`;
const verbinden = (a, b) => (a ? `${a}/${b}` : b);
const zuOrdner = (p) => geh(`/dateien${p ? '/' + p.split('/').map(encodeURIComponent).join('/') : ''}`);

export function Dateien() {
  const route = useRoute();
  const pfad = route.split('/').slice(2).filter(Boolean).map(decodeURIComponent).join('/');
  const [d, setD] = useState(null);
  const [suche, setSuche] = useState('');
  const [hoch, setHoch] = useState(null); // { name, prozent }
  const [ziehen, setZiehen] = useState(false);
  const [teilen, setTeilen] = useState(null); // null | 'senden' | Eintrag aus der Liste
  const [schieben, setSchieben] = useState(null); // Eintrag, der in einen anderen Ordner soll
  const [linksOffen, setLinksOffen] = useState(false);
  const [links, setLinks] = useState(0); // aktive Freigabe-Links
  const linksZaehlen = () => api('/api/freigaben').then((r) => setLinks(r.eintraege.filter((e) => !e.abgelaufen).length)).catch(() => {});
  useEffect(() => { linksZaehlen(); }, []);
  const [cloud, setCloud] = useState(null);
  const [speicherOffen, setSpeicherOffen] = useState(false);
  const cloudLaden = () => api('/api/cloud').then(setCloud).catch(() => {});
  useEffect(() => { cloudLaden(); }, []);
  const speicher = cloud?.aktiv?.name || 'Google Drive';

  const laden = () => api(`/api/dateien?pfad=${encodeURIComponent(pfad)}`).then(setD).catch((e) => setD({ fehler: e.message, eintraege: [] }));
  useEffect(() => { setD(null); setSuche(''); laden(); }, [pfad]);

  const versuch = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, { fehler: true }); } laden(); };

  // Hochladen mit Fortschritt, die Dateien kommen unverändert ins Drive
  const hochladen = async (dateien) => {
    for (const f of dateien) {
      setHoch({ name: f.name, prozent: 0 });
      try {
        await dateiHochladen(pfad, f, (prozent) => setHoch({ name: f.name, prozent }));
        toast(`Hochgeladen: ${f.name}`);
      } catch (e) { toast(`${f.name}: ${e.message}`, { fehler: true }); }
    }
    setHoch(null);
    laden();
  };

  const neuerOrdner = versuch(async () => {
    const name = prompt('Name des neuen Ordners')?.trim();
    if (name) await api('/api/dateien/ordner', { body: { pfad: verbinden(pfad, name) } });
  });
  const umbenennen = (e) => versuch(async () => {
    const name = prompt('Neuer Name', e.name)?.trim();
    if (name && name !== e.name) await api('/api/dateien/umbenennen', { body: { von: verbinden(pfad, e.name), nach: verbinden(pfad, name) } });
  });
  const loeschen = (e) => versuch(async () => {
    if (confirm(`${e.ordner ? 'Ordner' : 'Datei'} „${e.name}“ löschen?${e.ordner ? '\nAlles darin wird mitgelöscht.' : ''}\n\n${cloud?.aktiv && !cloud.aktiv.papierkorb ? 'Achtung: endgültig gelöscht, kein Papierkorb.' : `Landet im Papierkorb von ${speicher}.`}`))
      await api('/api/dateien/loeschen', { body: { pfad: verbinden(pfad, e.name), ordner: e.ordner } });
  });

  const teile = pfad ? pfad.split('/') : [];
  const liste = (d?.eintraege || []).filter((e) => !suche || e.name.toLowerCase().includes(suche.toLowerCase()));

  return html`<section class=${`karte ${ziehen ? 'ziel-aktiv' : ''}`}
      onDragOver=${(e) => { e.preventDefault(); setZiehen(true); }} onDragLeave=${() => setZiehen(false)}
      onDrop=${(e) => { e.preventDefault(); setZiehen(false); if (e.dataTransfer.files.length) hochladen([...e.dataTransfer.files]); }}>
    <div class="karte-kopf" style="flex-wrap:wrap">
      <nav class="pfad" aria-label="Ordnerpfad">
        <button class="knopf klein" onClick=${() => zuOrdner('')}><${Icon} n="dateien" /> ${speicher}</button>
        ${teile.map((t, i) => html`<span class="muted">/</span><button class="knopf klein" onClick=${() => zuOrdner(teile.slice(0, i + 1).join('/'))}>${t}</button>`)}
      </nav>
      <div class="rechts">
        <input type="search" placeholder="In diesem Ordner suchen" value=${suche} onInput=${(e) => setSuche(e.target.value)} style="width:200px" aria-label="Suchen" />
        ${cloud && html`<button class="knopf klein" onClick=${() => setSpeicherOffen(true)} title="Google Drive, iCloud, OneDrive, Dropbox und andere">Speicher verbinden</button>`}
        <button class="knopf klein" onClick=${neuerOrdner}><${Icon} n="ordnerPlus" /> Ordner</button>
        <button class="knopf klein" onClick=${() => setTeilen('senden')} title="Dateien oder Fotos im Original per Link verschicken"><${Icon} n="senden" /> Senden</button>
        <button class="knopf klein" data-roh onClick=${() => setLinksOffen(true)} title="Freigabe-Links ansehen oder zurückziehen"><${Icon} n="link" /> ${LINKS}${links ? ` (${links})` : ''}</button>
        <label class="knopf klein primaer"><${Icon} n="upload" /> Hochladen<input type="file" multiple hidden onChange=${(e) => { hochladen([...e.target.files]); e.target.value = ''; }} /></label>
      </div>
    </div>
    ${hoch && html`<div class="hinweisbox" style="margin-bottom:10px">Lädt hoch: ${hoch.name} (${hoch.prozent} %)</div>`}
    ${d?.fehler && html`<${Fehler} text=${d.fehler} />`}
    ${!d ? html`<${Skeleton} zeilen=${8} />` : !liste.length && !d.fehler ? html`<${Leer} icon="dateien">${suche ? 'Nichts gefunden.' : 'Dieser Ordner ist leer. Dateien hierher ziehen oder „Hochladen“.'}</${Leer}>`
      : html`<div class="tabelle-huelle" style="max-height:none"><table class="tabelle dateien"><thead><tr><th>Name</th><th class="num">Größe</th><th>Geändert</th><th></th></tr></thead><tbody>
        ${teile.length > 0 && html`<tr><td colspan="4"><button class="link-knopf" onClick=${() => zuOrdner(teile.slice(0, -1).join('/'))}><${Icon} n="zurueck" /> eine Ebene hoch</button></td></tr>`}
        ${liste.map((e) => {
          const p = verbinden(pfad, e.name);
          return html`<tr key=${e.name}>
            <td>${e.ordner
              ? html`<button class="link-knopf" onClick=${() => zuOrdner(p)}><${Icon} n="ordner" /> ${e.name}</button>`
              : html`<a class="link-knopf" href=${ladenUrl(p, ANSEHEN.test(e.name))} target=${ANSEHEN.test(e.name) ? '_blank' : null} rel="noopener"
                  ><${Icon} n=${BILD.test(e.name) ? 'bild' : 'datei'} /> ${e.name}</a>`}</td>
            <td class="num">${e.ordner ? '' : groesse(e.groesse)}</td>
            <td class="muted klein" style="white-space:nowrap">${e.geaendert ? datumZeit(e.geaendert) : ''}</td>
            <td style="text-align:right;white-space:nowrap">
              ${!e.ordner && html`<a class="icon-knopf" href=${ladenUrl(p)} download=${e.name} aria-label=${`${e.name} herunterladen`} title="Herunterladen"><${Icon} n="download" /></a>`}
              <button class="icon-knopf" onClick=${() => setTeilen(e)} aria-label=${`${e.name} per Link teilen`} title="Per Link teilen (Original)"><${Icon} n="link" /></button>
              <button class="icon-knopf" onClick=${umbenennen(e)} aria-label=${`${e.name} umbenennen`} title="Umbenennen"><${Icon} n="stift" /></button>
              <button class="icon-knopf" onClick=${() => setSchieben(e)} aria-label=${`${e.name} verschieben`} title="In einen anderen Ordner verschieben"><${Icon} n="verschieben" /></button>
              <button class="icon-knopf" onClick=${loeschen(e)} aria-label=${`${e.name} löschen`} title="Löschen"><${Icon} n="loeschen" /></button></td></tr>`;
        })}
      </tbody></table></div>`}
  </section>
  ${teilen && html`<${TeilenDialog} eintrag=${teilen === 'senden' ? null : teilen} pfad=${pfad} onClose=${() => { setTeilen(null); laden(); }} danach=${linksZaehlen} />`}
  ${schieben && html`<${VerschiebenDialog} eintrag=${schieben} pfad=${pfad} speicher=${speicher} onClose=${() => setSchieben(null)} fertig=${() => { setSchieben(null); laden(); }} />`}
  ${speicherOffen && html`<${SpeicherDialog} cloud=${cloud} onClose=${() => setSpeicherOffen(false)} danach=${() => { cloudLaden(); linksZaehlen(); setD(null); zuOrdner(''); laden(); }} />`}
  ${linksOffen && html`<${LinksDialog} onClose=${() => setLinksOffen(false)} danach=${linksZaehlen} />`}`;
}

// Zielordner wählen und dorthin verschieben (Server: /api/dateien/umbenennen mit dem neuen Pfad)
function VerschiebenDialog({ eintrag, pfad, speicher, onClose, fertig }) {
  const quelle = verbinden(pfad, eintrag.name);
  const [ort, setOrt] = useState(pfad);
  const [ordner, setOrdner] = useState(null);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState('');
  useEffect(() => {
    let weg = false;
    setOrdner(null);
    api(`/api/dateien?pfad=${encodeURIComponent(ort)}`).then((r) => { if (!weg) setOrdner(r.eintraege.filter((e) => e.ordner)); },
      (e) => { if (!weg) { setOrdner([]); setFehler(e.message); } });
    return () => { weg = true; };
  }, [ort]);
  const innen = (p) => eintrag.ordner && (p === quelle || p.startsWith(quelle + '/')); // ein Ordner passt nicht in sich selbst
  const teile = ort ? ort.split('/') : [];
  const los = async () => {
    setBusy(true); setFehler('');
    try {
      await api('/api/dateien/umbenennen', { body: { von: quelle, nach: verbinden(ort, eintrag.name) } });
      toast(`Verschoben nach ${teile.at(-1) || speicher}`);
      fertig();
    } catch (e) { setFehler(e.message); setBusy(false); }
  };
  return html`<${Dialog} titel=${`„${eintrag.name}“ verschieben`} onClose=${onClose} fuss=${html`
      <button class="knopf" onClick=${onClose}>Abbrechen</button>
      <button class="knopf primaer" disabled=${busy || ort === pfad || innen(ort)} onClick=${los}><${Icon} n="verschieben" /> ${busy ? 'Verschiebt …' : 'Hierher verschieben'}</button>`}>
    <nav class="pfad" aria-label="Zielordner" style="margin-bottom:10px">
      <button class="knopf klein" onClick=${() => setOrt('')}><${Icon} n="dateien" /> ${speicher}</button>
      ${teile.map((t, i) => html`<span class="muted">/</span><button class="knopf klein" onClick=${() => setOrt(teile.slice(0, i + 1).join('/'))}>${t}</button>`)}
    </nav>
    ${!ordner ? html`<${Skeleton} zeilen=${5} />` : html`<div class="tabelle-huelle" style="max-height:50vh"><table class="tabelle dateien"><tbody>
      ${teile.length > 0 && html`<tr><td><button class="link-knopf" onClick=${() => setOrt(teile.slice(0, -1).join('/'))}><${Icon} n="zurueck" /> eine Ebene hoch</button></td></tr>`}
      ${ordner.map((o) => {
        const p = verbinden(ort, o.name);
        return html`<tr key=${o.name}><td>${innen(p) ? html`<span class="muted"><${Icon} n="ordner" /> ${o.name}</span>`
          : html`<button class="link-knopf" onClick=${() => setOrt(p)}><${Icon} n="ordner" /> ${o.name}</button>`}</td></tr>`;
      })}
      ${!ordner.length && html`<tr><td class="muted">Hier sind keine Unterordner.</td></tr>`}
    </tbody></table></div>`}
    <p class="muted klein" style="margin-top:10px">${ort === pfad ? 'Liegt schon hier. Öffne den Ordner, in den es soll.' : innen(ort) ? 'Ein Ordner kann nicht in sich selbst.' : 'Wird in den geöffneten Ordner verschoben.'}</p>
    <${Fehler} text=${fehler} />
  </${Dialog}>`;
}

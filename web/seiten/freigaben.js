// Freigabe-Links (server/teilen.js): Dateien und Fotos in Originalqualität an andere schicken.
// Wer den Link hat, lädt ohne Login herunter, bis er abläuft oder zurückgezogen wird.
import { html, useState, useEffect } from '/vendor/preact-htm.js';
import { Icon } from '../icons.js';
import { api, toast, datumZeit, tagKey, groesse, dateiHochladen } from '../util.js';
import { Dialog, Skeleton } from '../komponenten.js';

const TAGE = [[1, '1 Tag'], [7, '7 Tage'], [30, '30 Tage']];
export const linkVon = (token) => `${location.origin}/t/${token}`;

export async function linkKopieren(token) {
  try { await navigator.clipboard.writeText(linkVon(token)); toast('Link kopiert'); }
  catch { toast('Kopieren ging nicht: Link markieren und Strg+C drücken', { fehler: true }); }
}

// Mit `eintrag` (Datei oder Ordner aus dem Drive, in `pfad`) wird nur der Link erzeugt.
// Ohne `eintrag` („Senden“) werden erst die gewählten Dateien unverändert nach Geteilt/<Titel> ins Drive geladen.
export function TeilenDialog({ eintrag, pfad, onClose, danach }) {
  const [tage, setTage] = useState(7);
  const [dateien, setDateien] = useState([]);
  const [titel, setTitel] = useState('');
  const [arbeit, setArbeit] = useState(null); // { text }
  const [fertig, setFertig] = useState(null); // vom Server: { token, bis, name }

  const los = async () => {
    try {
      let rel = [pfad, eintrag?.name].filter(Boolean).join('/');
      if (!eintrag) {
        const jetzt = new Date();
        const name = `${titel.trim().replace(/[\\/]/g, '-') || 'Freigabe'} ${tagKey(jetzt)} ${jetzt.toTimeString().slice(0, 5).replace(':', '')}`;
        rel = `Geteilt/${name}`;
        for (const [i, f] of dateien.entries()) {
          const nr = `${i + 1}/${dateien.length}`;
          setArbeit({ text: `Lädt hoch ${nr}: ${f.name} (0 %)` });
          await dateiHochladen(rel, f, (p) => setArbeit({ text: `Lädt hoch ${nr}: ${f.name} (${p} %)` }));
        }
      }
      setArbeit({ text: 'Link wird erstellt …' });
      setFertig(await api('/api/freigaben', { body: { pfad: rel, tage } }));
      danach?.();
    } catch (e) { toast(e.message, { fehler: true }); }
    setArbeit(null);
  };

  const summe = dateien.reduce((s, f) => s + f.size, 0);
  const bis = fertig && new Date(fertig.bis);
  return html`<${Dialog} titel=${fertig ? 'Link bereit' : eintrag ? `„${eintrag.name}“ teilen` : 'Dateien oder Fotos senden'} onClose=${onClose}
    fuss=${fertig ? html`<button class="knopf primaer" onClick=${onClose}>Fertig</button>` : html`
      <button class="knopf" onClick=${onClose} disabled=${!!arbeit}>Abbrechen</button>
      <button class="knopf primaer" onClick=${los} disabled=${!!arbeit || (!eintrag && !dateien.length)}><${Icon} n="link" /> Link erstellen</button>`}>
    ${fertig ? html`
      <p class="klein muted" style="margin-top:0">Wer diesen Link hat, lädt ${fertig.ordner ? 'die Dateien' : 'die Datei'} im Original herunter, ohne Anmeldung. Gültig bis ${datumZeit(fertig.bis)}.</p>
      <div class="zeile" style="flex-wrap:nowrap">
        <input readonly value=${linkVon(fertig.token)} onFocus=${(e) => e.target.select()} aria-label="Link" style="flex:1;min-width:0" />
        <button class="knopf" onClick=${() => linkKopieren(fertig.token)}><${Icon} n="kopieren" /> Kopieren</button>
        ${navigator.share && html`<button class="knopf" onClick=${() => navigator.share({ title: fertig.name, url: linkVon(fertig.token) }).catch(() => {})}><${Icon} n="senden" /> Teilen …</button>`}
      </div>
      <p class="klein muted">Zurückziehen geht jederzeit unter „Links“.</p>`
    : html`
      ${!eintrag && html`
        <p class="klein muted" style="margin-top:0">Die Dateien kommen unverändert ins Drive (Ordner „Geteilt“), nichts wird verkleinert oder komprimiert.</p>
        <label class="knopf"><${Icon} n="upload" /> Dateien oder Fotos wählen
          <input type="file" multiple hidden disabled=${!!arbeit} onChange=${(e) => { setDateien([...e.target.files]); e.target.value = ''; }} /></label>
        ${dateien.length > 0 && html`<p class="klein" style="margin:8px 0">${dateien.length} ${dateien.length === 1 ? 'Datei' : 'Dateien'}, ${groesse(summe)}:
          <span class="muted">${dateien.slice(0, 4).map((f) => f.name).join(', ')}${dateien.length > 4 ? ' …' : ''}</span></p>`}
        <label style="display:grid;gap:4px;margin:12px 0" class="klein muted">Titel (optional)
          <input value=${titel} onInput=${(e) => setTitel(e.target.value)} placeholder="z. B. Urlaub Italien" maxlength="80" disabled=${!!arbeit} /></label>`}
      ${eintrag && html`<p class="klein muted" style="margin-top:0">${eintrag.ordner ? 'Alle Dateien im Ordner (auch in Unterordnern) werden einzeln zum Download angeboten.' : 'Die Datei wird im Original angeboten.'}</p>`}
      <div class="zeile klein"><span class="muted">Gültig für</span>
        <div class="gruppe" role="group" aria-label="Gültigkeit">${TAGE.map(([t, n]) => html`<button class=${tage === t ? 'aktiv' : ''} aria-pressed=${tage === t} onClick=${() => setTage(t)} disabled=${!!arbeit}>${n}</button>`)}</div></div>
      ${arbeit && html`<div class="hinweisbox" style="margin-top:12px" role="status">${arbeit.text}</div>`}`}
  </${Dialog}>`;
}

// Liste der Links: kopieren, zurückziehen
export function LinksDialog({ onClose, danach }) {
  const [liste, setListe] = useState(null);
  const laden = () => api('/api/freigaben').then((r) => setListe(r.eintraege)).catch((e) => setListe({ fehler: e.message }));
  useEffect(() => { laden(); }, []);
  const zurueck = async (e) => {
    if (!confirm(`Link zu „${e.name}“ zurückziehen?\n\nWer ihn hat, kommt dann nicht mehr an die Dateien. Im Drive bleibt alles liegen.`)) return;
    try { await api('/api/freigaben/loeschen', { body: { id: e.id } }); toast('Link zurückgezogen'); } catch (err) { toast(err.message, { fehler: true }); }
    laden(); danach?.();
  };
  return html`<${Dialog} titel="Freigabe-Links" onClose=${onClose} breit=${true}>
    ${!liste ? html`<${Skeleton} zeilen=${3} />` : liste.fehler ? html`<p class="muted">${liste.fehler}</p>`
      : !liste.length ? html`<p class="muted" style="margin:0">Keine Links. Bei einer Datei oder einem Ordner auf das Link-Symbol klicken oder oben „Senden“ wählen.</p>`
      : html`<div class="tabelle-huelle" style="max-height:none"><table class="tabelle"><thead><tr><th>Was</th><th>Gültig bis</th><th class="num">Abrufe</th><th></th></tr></thead><tbody>
        ${liste.map((e) => html`<tr key=${e.id} style=${e.abgelaufen ? 'opacity:.55' : null}>
          <td><${Icon} n=${e.ordner ? 'ordner' : 'datei'} /> ${e.name}</td>
          <td class="klein" style="white-space:nowrap">${e.abgelaufen ? 'abgelaufen' : datumZeit(e.bis)}</td>
          <td class="num" title=${e.zuletzt ? `zuletzt ${datumZeit(e.zuletzt)}` : 'noch nie'}>${e.downloads}</td>
          <td style="text-align:right;white-space:nowrap">
            ${!e.abgelaufen && html`<button class="icon-knopf" onClick=${() => linkKopieren(e.token)} title="Link kopieren" aria-label=${`Link zu ${e.name} kopieren`}><${Icon} n="kopieren" /></button>`}
            <button class="icon-knopf" onClick=${() => zurueck(e)} title="Zurückziehen" aria-label=${`Link zu ${e.name} zurückziehen`}><${Icon} n="loeschen" /></button></td></tr>`)}
      </tbody></table></div>`}
  </${Dialog}>`;
}

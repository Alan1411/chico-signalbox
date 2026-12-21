// Seite „Converter“: Bilder umwandeln (bleibt komplett im Browser), PDF, Audio, Video und Office über den Server.
import { html, useState } from '/vendor/preact-htm.js';
import { toast } from '../util.js';
import { bilderZuPdf } from '../converter-pdf.js';

const BILD = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
const stamm = (name) => name.replace(/\.[^.]+$/, '') || 'datei';
const ARTEN = [
  ['pdf', /\.pdf$/i, [['png', 'PNG (jede Seite ein Bild)'], ['txt', 'Text']]],
  ['video', /\.(mp4|mov|mkv|webm|avi|m4v|mpe?g|ts|wmv|3gp)$/i, [['mp4', 'MP4'], ['mp3', 'MP3 (nur Ton)'], ['webm', 'WebM'], ['gif', 'GIF (höchstens 30 Sekunden)'], ['wav', 'WAV (nur Ton)']]],
  ['ton', /\.(mp3|wav|m4a|aac|ogg|opus|flac|wma|aiff?|amr)$/i, [['mp3', 'MP3'], ['wav', 'WAV'], ['m4a', 'M4A'], ['ogg', 'OGG'], ['opus', 'Opus'], ['flac', 'FLAC']]],
  ['office', /\.(docx?|xlsx?|pptx?|odt|ods|odp|rtf|txt|csv)$/i, [['pdf', 'PDF']]],
  ['bild', /./, [['pdf', 'PDF (alle Bilder in einer Datei)'], ['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WebP']]],
];
const artVon = (f) => ARTEN.find(([, muster]) => muster.test(f.name))[0];

async function hochladen(pfad, datei) {
  const r = await fetch(pfad, { method: 'POST', body: datei });
  if (r.ok) return r;
  throw new Error((await r.json().catch(() => ({}))).fehler || `HTTP ${r.status}`);
}

function laden(blob, name) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

async function bildUmwandeln(datei, typ) {
  const bild = await createImageBitmap(datei).catch(() => { throw new Error(`${datei.name}: Dieses Bildformat kann der Browser nicht lesen`); });
  const c = Object.assign(document.createElement('canvas'), { width: bild.width, height: bild.height });
  const g = c.getContext('2d');
  if (typ === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); } // JPG kennt keine Durchsicht
  g.drawImage(bild, 0, 0);
  const blob = await new Promise((ok) => c.toBlob(ok, typ, 0.92));
  if (!blob) throw new Error(`${datei.name}: Bild ist zu groß`);
  return { blob, b: c.width, h: c.height };
}

export function Converter() {
  const [dateien, setDateien] = useState([]);
  const [ziel, setZiel] = useState('pdf');
  const [laeuft, setLaeuft] = useState(false);
  const art = dateien.length ? artVon(dateien[0]) : 'bild';
  const gemischt = dateien.some((d) => artVon(d) !== art);
  const ziele = ARTEN.find(([a]) => a === art)[2];
  const wahl = ziele.some(([w]) => w === ziel) ? ziel : ziele[0][0];
  const nimm = (liste) => setDateien([...liste]);

  async function umwandeln() {
    setLaeuft(true);
    try {
      if (art === 'pdf') {
        for (const d of dateien) {
          const r = await (await hochladen(`/api/converter/pdf?als=${wahl}`, d)).json();
          if (wahl === 'txt') laden(new Blob([r.text], { type: 'text/plain;charset=utf-8' }), `${stamm(d.name)}.txt`);
          else r.seiten.forEach((x, i) => laden(new Blob([Uint8Array.from(atob(x), (z) => z.charCodeAt(0))], { type: 'image/png' }), `${stamm(d.name)}-${i + 1}.png`));
        }
      } else if (art !== 'bild') {
        for (const d of dateien) {
          const r = await hochladen(`/api/converter/datei?als=${wahl}&name=${encodeURIComponent(d.name)}`, d);
          laden(await r.blob(), `${stamm(d.name)}.${wahl}`);
        }
      } else if (wahl === 'pdf') {
        const bilder = [];
        for (const d of dateien) {
          const r = await bildUmwandeln(d, 'image/jpeg');
          bilder.push({ jpeg: new Uint8Array(await r.blob.arrayBuffer()), b: r.b, h: r.h });
        }
        laden(new Blob([bilderZuPdf(bilder)], { type: 'application/pdf' }), `${stamm(dateien[0].name)}.pdf`);
      } else {
        for (const d of dateien) laden((await bildUmwandeln(d, BILD[wahl])).blob, `${stamm(d.name)}.${wahl}`);
      }
      toast('Fertig, liegt in den Downloads');
    } catch (e) { toast(e.message, { fehler: true }); }
    setLaeuft(false);
  }

  return html`<section class="karte" onDragOver=${(e) => e.preventDefault()} onDrop=${(e) => { e.preventDefault(); nimm(e.dataTransfer.files); }}>
    <div class="karte-kopf"><h2>Umwandeln</h2></div>
    <p class="muted">Dateien hierher ziehen oder auswählen. Bilder bleiben auf diesem Gerät. Alles andere geht zum Umwandeln an deinen Server und wird dort nicht gespeichert.</p>
    <div class="zeile"><input type="file" multiple onChange=${(e) => nimm(e.target.files)} /></div>
    ${dateien.length > 0 && html`<table class="tabelle"><tbody>${dateien.map((d) => html`<tr><td data-roh>${d.name}</td><td class="num">${(d.size / 1024).toFixed(0)} KB</td></tr>`)}</tbody></table>`}
    ${gemischt ? html`<p class="muted">Bitte nur Dateien einer Sorte auf einmal wählen.</p>`
      : dateien.length > 0 && html`<div class="zeile"><select value=${wahl} onChange=${(e) => setZiel(e.target.value)}>${ziele.map(([w, n]) => html`<option value=${w}>${n}</option>`)}</select>
        <button class="knopf primaer" disabled=${laeuft} onClick=${umwandeln}>${laeuft ? 'Wandelt um …' : 'Umwandeln'}</button></div>`}
  </section>`;
}

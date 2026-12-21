// Seite „Converter“: Bilder umwandeln (bleibt komplett im Browser), PDF → PNG oder Text (über den Server).
import { html, useState } from '/vendor/preact-htm.js';
import { toast } from '../util.js';
import { bilderZuPdf } from '../converter-pdf.js';

const BILD = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
const stamm = (name) => name.replace(/\.[^.]+$/, '') || 'datei';
const istPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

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
  const pdf = dateien.length > 0 && dateien.every(istPdf);
  const gemischt = !pdf && dateien.some(istPdf);
  const ziele = pdf ? [['png', 'PNG (jede Seite ein Bild)'], ['txt', 'Text']] : [['pdf', 'PDF (alle Bilder in einer Datei)'], ['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WebP']];
  const wahl = ziele.some(([w]) => w === ziel) ? ziel : ziele[0][0];
  const nimm = (liste) => setDateien([...liste]);

  async function umwandeln() {
    setLaeuft(true);
    try {
      if (pdf) {
        for (const d of dateien) {
          const antwort = await fetch(`/api/converter/pdf?als=${wahl}`, { method: 'POST', body: d });
          const r = await antwort.json().catch(() => ({ fehler: `HTTP ${antwort.status}` }));
          if (!antwort.ok || r.fehler) throw new Error(r.fehler || `HTTP ${antwort.status}`);
          if (wahl === 'txt') laden(new Blob([r.text], { type: 'text/plain;charset=utf-8' }), `${stamm(d.name)}.txt`);
          else r.seiten.forEach((s, i) => laden(new Blob([Uint8Array.from(atob(s), (z) => z.charCodeAt(0))], { type: 'image/png' }), `${stamm(d.name)}-${i + 1}.png`));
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
    <p class="muted">Dateien hierher ziehen oder auswählen. Bilder bleiben auf diesem Gerät. PDFs gehen zum Umwandeln an deinen Server und werden dort nicht gespeichert.</p>
    <div class="zeile"><input type="file" multiple accept="image/*,application/pdf" onChange=${(e) => nimm(e.target.files)} /></div>
    ${dateien.length > 0 && html`<table class="tabelle"><tbody>${dateien.map((d) => html`<tr><td data-roh>${d.name}</td><td class="num">${(d.size / 1024).toFixed(0)} KB</td></tr>`)}</tbody></table>`}
    ${gemischt ? html`<p class="muted">Bitte entweder nur Bilder oder nur PDFs wählen.</p>`
      : dateien.length > 0 && html`<div class="zeile"><select value=${wahl} onChange=${(e) => setZiel(e.target.value)}>${ziele.map(([w, n]) => html`<option value=${w}>${n}</option>`)}</select>
        <button class="knopf primaer" disabled=${laeuft} onClick=${umwandeln}>${laeuft ? 'Wandelt um …' : 'Umwandeln'}</button></div>`}
  </section>`;
}

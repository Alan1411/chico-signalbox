// Aus JPEG-Bildern eine PDF bauen (je Bild eine A4-Seite, hoch oder quer passend). Ohne Bibliothek: JPEG kommt unverändert hinein.
export function bilderZuPdf(bilder) {
  const enc = new TextEncoder();
  const teile = [], stellen = [];
  let laenge = 0;
  const dazu = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; teile.push(b); laenge += b.length; };
  const objekt = (nr, kopf, strom) => {
    stellen[nr] = laenge;
    dazu(`${nr} 0 obj\n${kopf}`);
    if (strom) { dazu('\nstream\n'); dazu(strom); dazu('\nendstream'); }
    dazu('\nendobj\n');
  };
  dazu('%PDF-1.4\n');
  objekt(1, '<< /Type /Catalog /Pages 2 0 R >>');
  objekt(2, `<< /Type /Pages /Count ${bilder.length} /Kids [${bilder.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
  bilder.forEach(({ jpeg, b, h }, i) => {
    const seite = 3 + i * 3;
    const [sb, sh] = b > h ? [842, 595] : [595, 842];
    const f = Math.min(sb / b, sh / h), bb = (b * f).toFixed(2), bh = (h * f).toFixed(2);
    const inhalt = enc.encode(`q ${bb} 0 0 ${bh} ${((sb - b * f) / 2).toFixed(2)} ${((sh - h * f) / 2).toFixed(2)} cm /B Do Q`);
    objekt(seite, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${sb} ${sh}] /Resources << /XObject << /B ${seite + 2} 0 R >> >> /Contents ${seite + 1} 0 R >>`);
    objekt(seite + 1, `<< /Length ${inhalt.length} >>`, inhalt);
    objekt(seite + 2, `<< /Type /XObject /Subtype /Image /Width ${b} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`, jpeg);
  });
  const xref = laenge, n = stellen.length;
  dazu(`xref\n0 ${n}\n0000000000 65535 f \n${stellen.slice(1).map((s) => `${String(s).padStart(10, '0')} 00000 n \n`).join('')}`);
  dazu(`trailer\n<< /Size ${n} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const aus = new Uint8Array(laenge);
  let p = 0;
  for (const t of teile) { aus.set(t, p); p += t.length; }
  return aus;
}

// Attrappe von guacd für Tests der Windows-App (nur Entwicklung): spricht gerade genug Guacamole, um die Kette
// App → Server (/api/rdp/tunnel) → guacd zu prüfen: Handshake, Anmeldung (required/argv), Zeichnen (rect/cfill/img/copy), Cursor, sync.
// Dazu lauscht sie auf 13389, damit der Server „PC“ als erreichbar meldet (3389 gehört dem echten RDP-Dienst des PCs).
//   node windows-app/dev/guacd-attrappe.mjs        (Server mit KZ_GUACD=127.0.0.1:4822 starten)
import net from 'node:net';
import zlib from 'node:zlib';

const anw = (...t) => t.map((x) => `${[...String(x)].length}.${x}`).join(',') + ';';
function lesen(puffer) {
  const aus = []; let i = 0;
  while (i < puffer.length) {
    const teile = []; let k = i;
    for (;;) {
      const punkt = puffer.indexOf('.', k); if (punkt < 0) return [aus, puffer.slice(i)];
      const n = Number(puffer.slice(k, punkt)); const zeichen = [...puffer.slice(punkt + 1)];
      if (zeichen.length < n + 1) return [aus, puffer.slice(i)];
      const wert = zeichen.slice(0, n).join(''); teile.push(wert);
      k = punkt + 1 + wert.length; const trenner = puffer[k]; k++;
      if (trenner === ';') break;
    }
    aus.push(teile); i = k;
  }
  return [aus, ''];
}
function png(b, h, pixel) {
  const roh = Buffer.alloc((b * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < b; x++) { const o = y * (b * 4 + 1) + 1 + x * 4; const [r, g, bl] = pixel(x, y); roh[o] = r; roh[o + 1] = g; roh[o + 2] = bl; roh[o + 3] = 255; }
  const chunk = (typ, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const c = Buffer.alloc(4); c.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(typ), d])) >>> 0); return Buffer.concat([l, Buffer.from(typ), d, c]); };
  const kopf = Buffer.alloc(13); kopf.writeUInt32BE(b, 0); kopf.writeUInt32BE(h, 4); kopf[8] = 8; kopf[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', kopf), chunk('IDAT', zlib.deflateSync(roh)), chunk('IEND', Buffer.alloc(0))]);
}

net.createServer((s) => {
  let puffer = '', breite = 1280, hoehe = 720, argv = {}, strom = 100, gezeichnet = false;
  const senden = (...t) => s.write(anw(...t));
  const fl = (l, x, y, b, h, r, g, bl, a = 255, m = 12) => { senden('rect', l, x, y, b, h); senden('cfill', m, l, r, g, bl, a); };
  const zeichnen = () => {
    if (gezeichnet) return; gezeichnet = true;
    senden('size', 0, breite, hoehe);
    fl(0, 0, 0, breite, hoehe, 18, 90, 160);                  // Hintergrund
    fl(0, 0, hoehe - 40, breite, 40, 32, 32, 36);             // Taskleiste
    fl(0, 60, 60, 520, 320, 245, 245, 245); fl(0, 60, 60, 520, 28, 60, 90, 200); // Fenster mit Titel
    senden('img', ++strom, 12, 0, 'image/png', 80, 110);      // Farbverlauf als PNG-Bild
    senden('blob', strom, png(240, 120, (x, y) => [x, y * 2, 200 - x]).toString('base64')); senden('end', strom);
    senden('size', -1, 100, 40); fl(-1, 0, 0, 100, 40, 220, 60, 60); // Zwischenspeicher
    senden('copy', -1, 0, 0, 100, 40, 12, 0, 340, 110);         // von dort auf den Desktop kopieren
    senden('size', 1, 12, 19); for (let i = 0; i < 12; i++) fl(1, 0, i, 12 - i, 1, 255, 255, 255); senden('cursor', 0, 0, 1, 0, 0, 12, 19);
    senden('sync', Date.now());
    console.log(`gezeichnet: ${breite}x${hoehe}`);
  };
  s.on('data', (d) => {
    puffer += d.toString('utf8'); const [anweisungen, rest] = lesen(puffer); puffer = rest;
    for (const [op, ...a] of anweisungen) {
      if (op === 'select') senden('args', 'VERSION_1_5_0', 'hostname', 'port', 'username', 'password');
      else if (op === 'size') { breite = Number(a[0]); hoehe = Number(a[1]); }
      else if (op === 'connect') { senden('ready', 'attrappe'); setTimeout(() => senden('required', 'username', 'password'), 200); }
      else if (op === 'argv') { argv[a[0]] = { name: a[2], daten: '' }; }
      else if (op === 'blob' && argv[a[0]]) { argv[a[0]].daten += Buffer.from(a[1], 'base64').toString('utf8'); }
      else if (op === 'end' && argv[a[0]]) {
        console.log(`Anmeldung: ${argv[a[0]].name} = ${argv[a[0]].name === 'password' ? '*'.repeat(argv[a[0]].daten.length) : argv[a[0]].daten}`);
        if (Object.values(argv).length >= 2 && Object.values(argv).every((x) => x.daten !== '' || x.name === 'domain')) zeichnen();
      }
      else if (['mouse', 'key', 'clipboard'].includes(op)) console.log(`von der App: ${op} ${a.join(' ')}`);
      else if (op === 'size') console.log(`Größe geändert: ${a.join('x')}`);
    }
  });
  // Neue Größe aus der App ernst nehmen
  s.on('data', () => {});
  s.on('error', () => {});
}).listen(4822, '127.0.0.1', () => console.log('guacd-Attrappe auf 4822'));
for (const p of [13389]) net.createServer((s) => s.destroy()).listen(p, '127.0.0.1');

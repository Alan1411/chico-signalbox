import test from 'node:test';
import assert from 'node:assert/strict';
import { bilderZuPdf } from '../web/converter-pdf.js';

test('Bilder werden zu einer gültigen PDF: eine Seite je Bild, die Sprungtabelle zeigt auf die Objekte', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const pdf = Buffer.from(bilderZuPdf([{ jpeg, b: 100, h: 200 }, { jpeg, b: 300, h: 100 }])).toString('latin1');
  assert.match(pdf, /^%PDF-1\.4/);
  assert.match(pdf, /\/Count 2 /);
  assert.match(pdf, /MediaBox \[0 0 595 842\][\s\S]*MediaBox \[0 0 842 595\]/);
  const start = Number(pdf.match(/startxref\n(\d+)/)[1]);
  assert.ok(pdf.slice(start).startsWith('xref\n'));
  const stellen = [...pdf.slice(start).matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]));
  stellen.forEach((s, i) => assert.ok(pdf.slice(s).startsWith(`${i + 1} 0 obj`), `Objekt ${i + 1}`));
});

test('Datei-Umwandlung: Ergebnis kommt zurück, falsche Ziele werden abgelehnt', async () => {
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path'), http = await import('node:http');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-convtest-'));
  const attrappe = path.join(tmp, 'ffmpeg.cjs');
  fs.writeFileSync(attrappe, "require('fs').writeFileSync(process.argv.at(-1), 'fertig')");
  process.env.KZ_CONVERT = JSON.stringify([process.execPath, attrappe]);
  await import('../server/converter.js');
  const { routen } = await import('../server/router.js');
  const fn = routen.find((r) => r.pfad === '/api/converter/datei').fn;
  const server = http.createServer((req, res) => fn({ req, res, url: new URL(req.url, 'http://x'), json: (s, d) => { res.writeHead(s); res.end(JSON.stringify(d)); } }));
  await new Promise((ok) => server.listen(0, ok));
  const post = (q) => fetch(`http://127.0.0.1:${server.address().port}/?${q}`, { method: 'POST', body: 'ton' });
  try {
    assert.equal(await (await post('als=mp3&name=a.wav')).text(), 'fertig');
    assert.equal((await post('als=exe&name=a.wav')).status, 400);
    assert.equal((await post('als=pdf&name=a.sh')).status, 400);
  } finally {
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

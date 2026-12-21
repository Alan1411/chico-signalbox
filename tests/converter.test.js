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

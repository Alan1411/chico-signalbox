// Antigravity CLI (agy): ~/.gemini/antigravity-cli/conversations/<id>.db (SQLite, Protobuf-Blobs).
// INOFFIZIELL ausgelesen (Stand agy 1.4.2, 19.10.2026): steps.metadata Feld 1.1 = Zeit (Unix-s),
// Feld 9.2 = Input-Tokens, 9.3 = Output-Tokens; Modellname in gen_metadata Feld 3.28.
import fs from 'node:fs';
import path from 'node:path';

// Minimaler Protobuf-Leser: Feldnummer → Liste von Werten (Zahl oder Buffer)
export function pb(buf) {
  const felder = {};
  let i = 0;
  const varint = () => {
    let r = 0, f = 1, b;
    do { if (i >= buf.length) throw new Error('Ende'); b = buf[i++]; r += (b & 127) * f; f *= 128; } while (b & 128);
    return r;
  };
  while (i < buf.length) {
    const k = varint();
    const feld = Math.floor(k / 8), typ = k % 8;
    let w;
    if (typ === 0) w = varint();
    else if (typ === 1) { w = buf.subarray(i, i + 8); i += 8; }
    else if (typ === 5) { w = buf.subarray(i, i + 4); i += 4; }
    else if (typ === 2) { const n = varint(); w = buf.subarray(i, i + n); i += n; }
    else throw new Error(`Protobuf-Typ ${typ}`);
    (felder[feld] ||= []).push(w);
  }
  return felder;
}
const unter = (f, n) => { try { return f?.[n]?.[0] instanceof Uint8Array ? pb(f[n][0]) : null; } catch { return null; } };
const zahl = (f, n) => (typeof f?.[n]?.[0] === 'number' ? f[n][0] : 0);

// Ordner pro Unterhaltung aus history.jsonl
export function ordnerKarte(wurzel) {
  const m = {};
  try {
    for (const z of fs.readFileSync(path.join(wurzel, 'history.jsonl'), 'utf8').split('\n')) {
      try { const o = JSON.parse(z); if (o.conversationId && o.workspace) m[o.conversationId] = o.workspace; } catch {}
    }
  } catch {}
  return m;
}

export function dateienFinden(wurzel) {
  const d = path.join(wurzel, 'conversations');
  try { return fs.readdirSync(d).filter((f) => f.endsWith('.db')).map((f) => path.join(d, f)); } catch { return []; }
}

export async function dateiLesen(datei, cache, ordner) {
  // WAL-Datei mit beachten, sonst fehlen frische Schritte
  const mtime = Math.max(...[datei, `${datei}-wal`].map((p) => { try { return fs.statSync(p).mtimeMs; } catch { return 0; } }));
  const size = fs.statSync(datei).size;
  if (cache && cache.mtime === mtime && cache.size === size) return cache;
  const { DatabaseSync } = await import('node:sqlite');
  const id = path.basename(datei, '.db');
  const saetze = {};
  const db = new DatabaseSync(datei, { readOnly: true });
  try {
    let modell = 'antigravity';
    for (const r of db.prepare('select data from gen_metadata order by idx limit 1').all()) {
      const m = unter(pb(Buffer.from(r.data)), 3)?.[28]?.[0];
      if (m instanceof Uint8Array) modell = Buffer.from(m).toString('utf8');
    }
    for (const r of db.prepare('select idx, metadata from steps where metadata is not null').all()) {
      let f;
      try { f = pb(Buffer.from(r.metadata)); } catch { continue; }
      const u = unter(f, 9);
      const t = zahl(unter(f, 1), 1);
      const ein = zahl(u, 2), aus = zahl(u, 3);
      if (!u || !t || (!ein && !aus)) continue;
      saetze[`${id}:${r.idx}`] = [`${id}:${r.idx}`, t * 1000, modell, ordner[id] || '', ein, aus, 0, 0];
    }
  } finally { db.close(); }
  return { size, mtime, saetze };
}

// Claude Code: ~/.claude/projects/**/*.jsonl (inkl. subagents/). Inkrementell ab der letzten Leseposition.
import fs from 'node:fs';
import path from 'node:path';

export function dateienFinden(wurzel) {
  const r = [];
  const lauf = (d, tiefe) => {
    let eintraege;
    try { eintraege = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of eintraege) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && tiefe < 4) lauf(p, tiefe + 1);
      else if (e.isFile() && e.name.endsWith('.jsonl')) r.push(p);
    }
  };
  lauf(wurzel, 0);
  return r;
}

// Eine Zeile → Datensatz [id, zeitMs, modell, cwd, input, output, cacheWrite, cacheRead] oder null
export function zeileLesen(zeile) {
  if (!zeile.includes('"usage"') || !zeile.includes('"assistant"')) return null;
  let o;
  try { o = JSON.parse(zeile); } catch { return null; }
  if (o?.type !== 'assistant') return null;
  const m = o.message;
  const u = m?.usage;
  if (!u || !m.id || !m.model || m.model === '<synthetic>') return null;
  const t = Date.parse(o.timestamp);
  if (!Number.isFinite(t)) return null;
  const n = (x) => (Number.isFinite(x) ? x : 0);
  return [m.id, t, m.model, o.cwd || '', n(u.input_tokens), n(u.output_tokens), n(u.cache_creation_input_tokens), n(u.cache_read_input_tokens)];
}

// Liest eine Datei ab cache.offset weiter. cache = { size, mtime, offset, saetze: {id: satz} }
export async function dateiLesen(datei, cache) {
  const st = await fs.promises.stat(datei);
  if (cache && cache.size === st.size && cache.mtime === st.mtimeMs) return cache;
  const fh = await fs.promises.open(datei, 'r');
  try {
    // Dateianfang merken: andere Datei (ersetzt) oder kleiner geworden → von vorn lesen
    const kopfBuf = Buffer.alloc(Math.min(256, st.size));
    await fh.read(kopfBuf, 0, kopfBuf.length, 0);
    const kopf = kopfBuf.toString('base64');
    const weiter = cache && st.size >= cache.offset && (cache.kopf === undefined || cache.kopf === kopf || cache.offset < 256);
    var c = weiter ? { ...cache, saetze: { ...cache.saetze } } : { offset: 0, saetze: {} };
    c.kopf = kopf;
    const BLOCK = 4 * 1024 * 1024;
    let pos = c.offset;
    let rest = Buffer.alloc(0);
    while (pos < st.size) {
      const buf = Buffer.alloc(Math.min(BLOCK, st.size - pos));
      const { bytesRead } = await fh.read(buf, 0, buf.length, pos);
      if (!bytesRead) break;
      pos += bytesRead;
      // nur bis zum letzten Zeilenumbruch dekodieren (UTF-8 nie mitten im Zeichen trennen)
      const daten = rest.length ? Buffer.concat([rest, buf.subarray(0, bytesRead)]) : buf.subarray(0, bytesRead);
      const ende = daten.lastIndexOf(10);
      if (ende < 0) { rest = daten; continue; }
      rest = Buffer.from(daten.subarray(ende + 1));
      for (const z of daten.toString('utf8', 0, ende).split('\n')) { const s = zeileLesen(z); if (s) c.saetze[s[0]] = s; }
    }
    // unvollständige letzte Zeile beim nächsten Mal nochmal lesen
    c.offset = pos - rest.length;
  } finally { await fh.close(); }
  c.size = st.size;
  c.mtime = st.mtimeMs;
  return c;
}

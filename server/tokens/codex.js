// Codex CLI: ~/.codex/sessions/JJJJ/MM/TT/rollout-*.jsonl. Dateien sind klein → bei Änderung ganz neu lesen.
import fs from 'node:fs';
import { dateienFinden } from './claude.js';
export { dateienFinden };

// Ganze Datei → { saetze: {id: [id, zeitMs, modell, cwd, input, output, cacheWrite, cacheRead]}, limit }
export function textLesen(text, dateiName = '') {
  const saetze = {};
  const fallback = {};
  let modell = 'unbekannt';
  let cwd = '';
  let limit = null;
  let nr = 0;
  let letzterStand = -1;
  for (const zeile of text.split('\n')) {
    nr++;
    if (!zeile.trim()) continue;
    let o;
    try { o = JSON.parse(zeile); } catch { continue; }
    const p = o?.payload;
    if (!p) continue;
    if (o.type === 'session_meta' && p.cwd && !cwd) cwd = p.cwd;
    else if (o.type === 'turn_context') { if (p.model) modell = p.model; if (p.cwd) cwd = p.cwd; }
    else if (o.type === 'token_usage_record' && p.usage) {
      const t = Date.parse(o.timestamp);
      const id = p.response_id || `${dateiName}:${nr}`;
      if (Number.isFinite(t) && p.usage.total_tokens !== 0) saetze[id] = satz(id, t, modell, cwd, p.usage);
    } else if (o.type === 'event_msg' && p.type === 'token_count') {
      if (p.rate_limits?.primary) limit = { prozent: p.rate_limits.primary.used_percent, fensterMin: p.rate_limits.primary.window_minutes, reset: p.rate_limits.primary.resets_at, plan: p.rate_limits.plan_type, zeit: o.timestamp };
      const u = p.info?.last_token_usage;
      const t = Date.parse(o.timestamp);
      // dieselbe Meldung kommt bei Limit-Updates erneut → nur zählen, wenn der Gesamtzähler gewachsen ist
      const stand = p.info?.total_token_usage?.total_tokens ?? -1;
      if (stand >= 0 && stand === letzterStand) continue;
      letzterStand = stand;
      if (u && u.total_tokens > 0 && Number.isFinite(t)) fallback[`${dateiName}:${nr}`] = satz(`${dateiName}:${nr}`, t, modell, cwd, u);
    }
  }
  // ältere Codex-Versionen schreiben nur token_count
  return { saetze: Object.keys(saetze).length ? saetze : fallback, limit };
}

function satz(id, t, modell, cwd, u) {
  const n = (x) => (Number.isFinite(x) ? x : 0);
  const cached = n(u.cached_input_tokens);
  // input_tokens enthält bei OpenAI die gecachten Tokens → herausrechnen
  return [id, t, modell, cwd, Math.max(0, n(u.input_tokens) - cached), n(u.output_tokens), n(u.cache_write_input_tokens), cached];
}

export async function dateiLesen(datei, cache) {
  const st = await fs.promises.stat(datei);
  if (cache && cache.size === st.size && cache.mtime === st.mtimeMs) return cache;
  const r = textLesen(await fs.promises.readFile(datei, 'utf8'), datei);
  return { size: st.size, mtime: st.mtimeMs, saetze: r.saetze, limit: r.limit };
}

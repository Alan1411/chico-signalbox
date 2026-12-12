// rtk: gesparte Tokens pro Tag über `rtk gain -a -f json`
import { execFile } from 'node:child_process';

export function rtkLesen(starte = execFile) {
  return new Promise((ok) => {
    const fehlt = (e) => ok({ ok: false, fehler: e.code === 'ENOENT' ? 'rtk ist nicht installiert' : `rtk-Fehler: ${e.message.split('\n')[0]}`, tage: [] });
    // Windows wirft manche Startfehler („spawn UNKNOWN“) sofort: ohne try ginge das ganze Token-Paket verloren
    try { starte('rtk', ['gain', '-a', '-f', 'json'], { timeout: 15000, windowsHide: true, maxBuffer: 10 * 1024 * 1024 }, (e, out) => {
      if (e) return fehlt(e);
      try {
        const j = JSON.parse(out);
        const tage = (j.daily || []).map((d) => ({ tag: d.date, gespart: d.saved_tokens || 0, befehle: d.commands || 0 }));
        ok({ ok: true, fehler: null, tage, gesamt: j.summary?.total_saved ?? tage.reduce((n, d) => n + d.gespart, 0) });
      } catch (err) { ok({ ok: false, fehler: `rtk-Ausgabe nicht lesbar: ${err.message}`, tage: [] }); }
    }); } catch (e) { fehlt(e); }
  });
}

// Wann ist das Claude-Limit voll? Aus den Token-Checks (kz tokencheck), Tempo = Durchschnitt seit Fensterbeginn.
const FENSTER = { limit5h: ['reset5h', 5 * 3600e3], limitWoche: ['resetWoche', 7 * 864e5] };

export function prognose(projekte, feld, jetzt = Date.now()) {
  const [resetFeld, dauer] = FENSTER[feld];
  const c = (projekte || []).flatMap((p) => p.tokenchecks || [])
    .filter((x) => x[feld] != null && Date.parse(x[resetFeld]) > jetzt)
    .sort((a, b) => a.zeit.localeCompare(b.zeit)).at(-1);
  if (!c) return null;
  const reset = Date.parse(c[resetFeld]), stand = Date.parse(c.zeit), seit = stand - (reset - dauer);
  const prozent = c[feld];
  // In den ersten 2 % des Fensters ist das Tempo noch nicht aussagekräftig
  const voll = prozent >= 100 ? stand : prozent > 0 && seit > dauer / 50 ? stand + (100 - prozent) * (seit / prozent) : null;
  return { prozent, reset, voll: voll != null && voll < reset ? voll : null };
}

// Erfundene Beispieldaten für die Vorschau (index.html?vorschau=1, z. B. im Designer). web/ ist ohne Login abrufbar:
// hier steht nichts Echtes. Termine und Token-Zahlen hängen am heutigen Tag, damit „heute“ und „diese Woche“ immer etwas zeigen.
const vor = (min) => new Date(Date.now() - min * 60000).toISOString();
const tag = (t) => { const d = new Date(Date.now() + t * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const v1 = (o) => ({ daten: { version: 1, ...o }, fehler: null });

const aufgabe = (i, text, fertig, wer, faellig) => ({ id: `a-${i}`, text, fertig, erledigt: fertig ? vor(100 + i * 1500) : null, faellig: faellig || null, wer: wer || null, erstellt: vor(900), aktualisiert: vor(60) });
const projekt = (id, name, status, prioritaet, fortschritt, naechster, aufgaben = [], extra = {}) => ({ id, name, beschreibung: '', status, prioritaet, fortschritt, naechster, tags: [], ordner: null, obsidian: null, archiviert: false, erstellt: vor(60 * 24 * 40), aktualisiert: vor(60), notizen: '', aufgaben, ...extra });

const PROJEKTE = [
  projekt('signalbox', 'Signalbox', 'läuft', 'hoch', 72, 'Startseite anpassbar machen', [aufgabe(1, 'Designer bauen', true, 'claude'), aufgabe(2, 'Schriften einbauen', false, 'claude', tag(2)), aufgabe(3, 'Tests schreiben', false, 'codex', tag(-1))], { tags: ['tool', 'web'], notizen: '# Stand\nAlles erfunden, nur zur Vorschau.' }),
  projekt('portfolio', 'Portfolio-Webseite', 'läuft', 'mittel', 45, 'Startseite fertigstellen', [aufgabe(5, 'Hero-Szene', true, 'codex'), aufgabe(6, 'Kontaktformular', false)], { tags: ['web'] }),
  projekt('wetterstation', 'Wetterstation', 'pausiert', 'mittel', 30, 'Sensor löten', [aufgabe(7, 'Gehäuse drucken', false, 'ich')]),
  projekt('halterung', '3D-Druck-Halterung', 'fertig', 'niedrig', 100, '', [aufgabe(8, 'Druck', true, 'ich')]),
  projekt('spieleserver', 'Spieleserver', 'wartet', 'mittel', 20, 'Auf Antwort vom Anbieter warten'),
  projekt('bot', 'Discord-Bot', 'idee', 'niedrig', 0, ''),
];
const KI = ['claude', 'codex', 'antigravity'];
const MODELLE = { claude: ['claude-opus-5-5', 'claude-sonnet-5-5'], codex: ['gpt-6.1-sol'], antigravity: ['gemini-3.8-flash-medium'] };

// Zufallsmuster mit festem Startwert: jede Vorschau zeigt dieselben Zahlen
function zufall(start) { let s = start; return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648); }
function tokenZeilen() {
  const z = [], r = zufall(7);
  for (let t = -27; t <= 0; t++) {
    const wochenende = [0, 6].includes(new Date(Date.now() + t * 86400000).getDay());
    for (const k of KI) {
      const anfragen = Math.round((k === 'claude' ? 40 : k === 'codex' ? 18 : 8) * (wochenende ? 0.4 : 1) * (0.5 + r()));
      for (let i = 0; i < 3; i++) {
        const stunde = 9 + Math.floor(r() * 12);
        const p = PROJEKTE[Math.floor(r() * 3)].id;
        const n = Math.max(1, Math.round(anfragen / 3));
        const ein = Math.round(n * (3000 + r() * 9000)), aus = Math.round(n * (500 + r() * 2500));
        z.push([tag(t), stunde, k, MODELLE[k][Math.floor(r() * MODELLE[k].length)], p, ein, aus, k === 'claude' ? Math.round(ein * 0.6) : 0, Math.round(ein * (k === 'antigravity' ? 0 : 6)), n]);
      }
    }
  }
  return z;
}

export function vorschauTokens() {
  const zeilen = tokenZeilen();
  const anfragen = (k) => zeilen.filter((x) => x[2] === k).reduce((n, x) => n + x[9], 0);
  const rtk = Array.from({ length: 28 }, (_, i) => ({ tag: tag(i - 27), gespart: 20000 + ((i * 7919) % 60000), befehle: 40 + (i % 9) * 5 }));
  return {
    stand: vor(2), zeilen, sitzungen: {}, rtk,
    quellen: {
      claude: { ok: true, dateien: 214, datensaetze: anfragen('claude') },
      codex: { ok: true, dateien: 63, datensaetze: anfragen('codex'), limit: { prozent: 41, fensterMin: 10080, zeit: vor(30) } },
      antigravity: { ok: true, experimentell: true, dateien: 12, datensaetze: anfragen('antigravity') },
      rtk: { ok: true, gesamt: rtk.reduce((n, x) => n + x.gespart, 0) },
      dauerMs: 120,
    },
  };
}

export function vorschauDaten() {
  const verlauf = [['claude', 'Status → läuft', 'signalbox', 'projekt', 2], ['ich', 'Neu im Eingang: Startseite anpassen', 'signalbox', 'eingang', 40], ['codex', 'Erledigt: Hero-Szene', 'portfolio', 'aufgabe', 120],
    ['claude', 'Fortschritt → 55 %', 'signalbox', 'projekt', 60 * 24 * 6, { fortschritt: 55 }], ['claude', 'Fortschritt → 72 %', 'signalbox', 'projekt', 150, { fortschritt: 72 }],
    ['antigravity', 'Screenshots geprüft', 'portfolio', 'notiz', 300], ['codex', 'Fortschritt → 20 %', 'spieleserver', 'projekt', 60 * 24 * 9, { fortschritt: 20 }],
    ['ich', 'Gehäuse-Entwurf hochgeladen', 'wetterstation', 'notiz', 60 * 26], ['claude', 'Tests grün', 'signalbox', 'notiz', 60 * 5]]
    .map(([wer, text, p, art, min, daten], i) => ({ id: `v-${i}`, zeit: vor(min), wer, text, projekt: p, art, daten })).sort((a, b) => a.zeit.localeCompare(b.zeit));
  const bew = (nr, firma, status, extra = {}) => ({ id: `b-${nr}`, nr, firma, bereich: 'IT', ansprechpartner: '', strasse: '', ort: '12345 Beispielstadt', email: '', gesendet: tag(-20), status, notiz: '', art: 'Praktikum', zeitraum: '', telefon: '', webseite: '', antwort: '', termin: '', nachfassen: '', favorit: false, reiter: 'r-praktikum', ereignisse: [], erstellt: vor(60 * 24 * 20), aktualisiert: vor(60), ...extra });
  const frist = (nr, name, tage, extra = {}) => ({ id: `f-${nr}`, name, art: '', datum: tag(tage), betrag: null, monate: 0, erinnerung: null, notiz: '', fertig: false, erledigt: null, erstellt: vor(60 * 24 * 10), aktualisiert: vor(60), ...extra });
  return {
    konfig: { name: 'Alex', module: {} },
    projekte: v1({ projekte: PROJEKTE }),
    eingang: v1({ eintraege: [
      { id: 'e-1', text: 'Startseite: nur Projekte zeigen, Tokens ausblenden', erstellt: vor(40), wer: 'ich', art: 'aufgabe', wichtigkeit: 'hoch', projekt: 'signalbox', status: 'neu', anhaenge: [], ergebnis: null, ergebnisProjekt: null, bearbeitet: null },
      { id: 'e-2', text: 'Idee: Zwischenablage durchsuchbar', erstellt: vor(300), wer: 'ich', art: 'idee', wichtigkeit: 'mittel', projekt: null, status: 'gelesen', anhaenge: [], ergebnis: null, ergebnisProjekt: null, bearbeitet: vor(290) },
      { id: 'e-3', text: 'Dunkles Design für abends', erstellt: vor(60 * 30), wer: 'ich', art: 'aufgabe', wichtigkeit: 'mittel', projekt: 'signalbox', status: 'erledigt', anhaenge: [], ergebnis: 'Design „Nachtzug“ gebaut', ergebnisProjekt: 'signalbox', bearbeitet: vor(60 * 29) },
    ] }),
    ablage: v1({ ordner: ['Befehle'], eintraege: [{ id: 's-1', titel: 'Git-Log hübsch', art: 'befehl', inhalt: 'git log --oneline --graph --decorate', sprache: 'bash', ordner: 'Befehle', tags: ['git'], erstellt: vor(500), aktualisiert: vor(500) }] }),
    zwischenablage: v1({ eintraege: ['git status --short', 'https://example.com', 'Ein kopierter Text.'].map((t, i) => ({ id: `z-${i}`, art: t.startsWith('http') ? 'link' : 'text', inhalt: t, bild: null, app: 'Code.exe', erstellt: vor(10 + i), zuletzt: vor(10 + i), anzahl: 1 + i, gepinnt: i === 0 })) }),
    verlauf: v1({ eintraege: verlauf }),
    einstellungen: v1({ pfade: { projektordner: [] }, zwischenablage: { aktiv: true, max: 1000, ausgeschlosseneApps: [] }, briefing: { aktiv: true, uhrzeit: '07:30' }, limits: { codex: { tag: null, woche: 12000000 } } }),
    meldungen: v1({ eintraege: [] }),
    bewerbungen: v1({ reiter: [{ id: 'r-praktikum', name: 'Praktikum' }], eintraege: [
      bew(1, 'Beispiel GmbH', 'Offen', { gesendet: tag(-30), ereignisse: [{ id: 'x-1', datum: tag(-29), art: 'Bestätigung', text: 'Eingangsbestätigung per Mail' }] }),
      bew(2, 'Muster Werkstatt', 'Gespräch', { antwort: tag(-8), termin: `${tag(3)}T10:00`, favorit: true }),
      bew(3, 'Probe AG', 'Absage', { antwort: tag(-20) }),
      bew(4, 'Plan Bank', 'Geplant', { gesendet: '' }),
    ] }),
    fristen: v1({ eintraege: [
      frist(1, 'TÜV Roller', -3, { art: 'Fahrzeug' }), frist(2, 'Bericht abgeben', 2, { art: 'Termin' }),
      frist(3, 'Musik-Abo', 12, { art: 'Abo', betrag: 9.99, monate: 1 }), frist(4, 'Domain', 80, { art: 'Server & Domain', betrag: 12, monate: 12 }),
    ] }),
    chats: v1({ eintraege: [] }),
    bruecke: { verbunden: true },
  };
}

// Registry für zusätzliche API-Routen (von system.js, tokens/, statistik.js, sicherung.js befüllt)
export const routen = [];
export const route = (methode, pfad, fn) => routen.push({ methode, pfad, fn });
// Ereignisse an die Oberfläche (z. B. neue Token-Daten) → index.js schickt sie per SSE
export const bus = new EventTarget();

// Kennung eines Rechners mit PC-Brücke (Rechnername; ältere Brücken: ihr API-Schlüssel)
export const rechnerId = (req, geraet) => String(geraet || '').slice(0, 80) || req.sitzung?.id || 'pc';

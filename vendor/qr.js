/* QR-Code-Erzeuger für die Kommandozentrale: Byte-Modus (UTF-8), Versionen 1 bis 15, Fehlerkorrektur L/M/Q/H.
   Rechnet komplett im Browser, ohne fremde Bibliothek. Nach ISO/IEC 18004. */
(function (global) {
  'use strict';

  /* Fehlerkorrektur-Blöcke je Version, Reihenfolge L, M, Q, H:
     [EC-Codewörter pro Block, Blöcke Gruppe 1, Datenwörter Gruppe 1, Blöcke Gruppe 2, Datenwörter Gruppe 2] */
  const BLOCKS = [
    null,
    [[7, 1, 19, 0, 0], [10, 1, 16, 0, 0], [13, 1, 13, 0, 0], [17, 1, 9, 0, 0]],
    [[10, 1, 34, 0, 0], [16, 1, 28, 0, 0], [22, 1, 22, 0, 0], [28, 1, 16, 0, 0]],
    [[15, 1, 55, 0, 0], [26, 1, 44, 0, 0], [18, 2, 17, 0, 0], [22, 2, 13, 0, 0]],
    [[20, 1, 80, 0, 0], [18, 2, 32, 0, 0], [26, 2, 24, 0, 0], [16, 4, 9, 0, 0]],
    [[26, 1, 108, 0, 0], [24, 2, 43, 0, 0], [18, 2, 15, 2, 16], [22, 2, 11, 2, 12]],
    [[18, 2, 68, 0, 0], [16, 4, 27, 0, 0], [24, 4, 19, 0, 0], [28, 4, 15, 0, 0]],
    [[20, 2, 78, 0, 0], [18, 4, 31, 0, 0], [18, 2, 14, 4, 15], [26, 4, 13, 1, 14]],
    [[24, 2, 97, 0, 0], [22, 2, 38, 2, 39], [22, 4, 18, 2, 19], [26, 4, 14, 2, 15]],
    [[30, 2, 116, 0, 0], [22, 3, 36, 2, 37], [20, 4, 16, 4, 17], [24, 4, 12, 4, 13]],
    [[18, 2, 68, 2, 69], [26, 4, 43, 1, 44], [24, 6, 19, 2, 20], [28, 6, 15, 2, 16]],
    [[20, 4, 81, 0, 0], [30, 1, 50, 4, 51], [28, 4, 22, 4, 23], [24, 3, 12, 8, 13]],
    [[24, 2, 92, 2, 93], [22, 6, 36, 2, 37], [26, 4, 20, 6, 21], [28, 7, 14, 4, 15]],
    [[26, 4, 107, 0, 0], [22, 8, 37, 1, 38], [24, 8, 20, 4, 21], [22, 12, 11, 4, 12]],
    [[30, 3, 115, 1, 116], [24, 4, 40, 5, 41], [20, 11, 16, 5, 17], [24, 11, 12, 5, 13]],
    [[22, 5, 87, 1, 88], [24, 5, 41, 5, 42], [30, 5, 24, 7, 25], [24, 11, 12, 7, 13]]
  ];
  /* Mittelpunkte der Ausrichtungsmuster je Version */
  const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46],
    [6, 28, 50], [6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70]];
  const LEVEL_INDEX = { L: 0, M: 1, Q: 2, H: 3 };
  const LEVEL_BITS = { L: 1, M: 0, Q: 3, H: 2 };
  const MAX_VERSION = 15;

  /* Rechnen im Galois-Feld GF(256), Polynom 0x11D */
  const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  const gmul = (a, b) => (a && b) ? EXP[LOG[a] + LOG[b]] : 0;

  const genCache = {};
  function rsGenerator(n) {
    if (genCache[n]) return genCache[n];
    let g = [1];
    for (let i = 0; i < n; i++) {
      const next = new Array(g.length + 1).fill(0);
      for (let j = 0; j < g.length; j++) { next[j] ^= g[j]; next[j + 1] ^= gmul(g[j], EXP[i]); }
      g = next;
    }
    return (genCache[n] = g);
  }
  function rsRemainder(data, n) {
    const gen = rsGenerator(n), res = new Array(n).fill(0);
    for (const b of data) {
      const f = b ^ res.shift(); res.push(0);
      if (f) for (let i = 0; i < n; i++) res[i] ^= gmul(gen[i + 1], f);
    }
    return res;
  }

  function dataCapacity(version, level) {
    const [, b1, d1, b2, d2] = BLOCKS[version][LEVEL_INDEX[level]];
    return b1 * d1 + b2 * d2;
  }

  /* Bits zusammenbauen: Modus 0100 (Byte), Längenfeld, Daten, Abschluss, Füllbytes */
  function buildCodewords(bytes, version, level) {
    const cap = dataCapacity(version, level), countBits = version < 10 ? 8 : 16;
    const bits = [];
    const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    put(4, 4); put(bytes.length, countBits);
    bytes.forEach(b => put(b, 8));
    put(0, Math.min(4, cap * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    const words = [];
    for (let i = 0; i < bits.length; i += 8) { let v = 0; for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j]; words.push(v); }
    for (let pad = 0xec; words.length < cap; pad ^= 0xec ^ 0x11) words.push(pad);
    return words;
  }

  /* In Blöcke teilen, Fehlerkorrektur anhängen und verschränken */
  function interleave(words, version, level) {
    const [ec, b1, d1, b2, d2] = BLOCKS[version][LEVEL_INDEX[level]];
    const blocks = [];
    let k = 0;
    for (let i = 0; i < b1 + b2; i++) {
      const len = i < b1 ? d1 : d2, data = words.slice(k, k + len); k += len;
      blocks.push({ data, ec: rsRemainder(data, ec) });
    }
    const out = [], maxData = Math.max(d1, d2);
    for (let i = 0; i < maxData; i++) blocks.forEach(b => { if (i < b.data.length) out.push(b.data[i]); });
    for (let i = 0; i < ec; i++) blocks.forEach(b => out.push(b.ec[i]));
    return out;
  }

  const MASKS = [
    (x, y) => (x + y) % 2 === 0,
    (x, y) => y % 2 === 0,
    (x, y) => x % 3 === 0,
    (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
    (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
    (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0,
    (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0
  ];

  function Matrix(version) {
    const size = version * 4 + 17;
    const mod = new Uint8Array(size * size), fn = new Uint8Array(size * size);
    const set = (x, y, dark, isFn = true) => { mod[y * size + x] = dark ? 1 : 0; if (isFn) fn[y * size + x] = 1; };
    return { size, mod, fn, set, get: (x, y) => mod[y * size + x] === 1, isFn: (x, y) => fn[y * size + x] === 1 };
  }

  function drawFunctionPatterns(m, version) {
    const { size, set } = m;
    for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    const finder = (cx, cy) => {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx, y = cy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        set(x, y, d !== 2 && d !== 4);
      }
    };
    finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
    const pos = ALIGN[version], last = pos.length - 1;
    pos.forEach((cy, i) => pos.forEach((cx, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }));
    drawFormat(m, 'M', 0);
    if (version >= 7) {
      let rem = version;
      for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
      const bits = (version << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const dark = ((bits >>> i) & 1) === 1, a = size - 11 + (i % 3), b = Math.floor(i / 3);
        set(a, b, dark); set(b, a, dark);
      }
    }
  }

  function drawFormat(m, level, mask) {
    const { size, set } = m;
    const data = (LEVEL_BITS[level] << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    const bit = i => ((bits >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  }

  function drawData(m, words) {
    const { size } = m;
    let i = 0;
    const total = words.length * 8;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        for (let j = 0; j < 2; j++) {
          const x = right - j, upward = ((right + 1) & 2) === 0, y = upward ? size - 1 - vert : vert;
          if (m.isFn(x, y)) continue;
          const dark = i < total ? ((words[i >>> 3] >>> (7 - (i & 7))) & 1) === 1 : false;
          m.set(x, y, dark, false); i++;
        }
      }
    }
  }

  function applyMask(m, mask) {
    const f = MASKS[mask];
    for (let y = 0; y < m.size; y++) for (let x = 0; x < m.size; x++) {
      if (!m.isFn(x, y) && f(x, y)) m.mod[y * m.size + x] ^= 1;
    }
  }

  /* Strafpunkte nach Norm, um die beste Maske zu wählen */
  function penalty(m) {
    const { size } = m;
    let p = 0, dark = 0;
    const line = (get) => {
      let run = 1, s = 0;
      for (let i = 1; i < size; i++) {
        if (get(i) === get(i - 1)) { run++; if (run === 5) s += 3; else if (run > 5) s++; }
        else run = 1;
      }
      for (let i = 0; i + 10 < size; i++) {
        let a = true, b = true;
        for (let k = 0; k < 11; k++) {
          const v = get(i + k);
          if (v !== [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0][k]) a = false;
          if (v !== [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1][k]) b = false;
        }
        if (a) s += 40; if (b) s += 40;
      }
      return s;
    };
    for (let y = 0; y < size; y++) p += line(x => m.mod[y * size + x]);
    for (let x = 0; x < size; x++) p += line(y => m.mod[y * size + x]);
    for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) {
      const c = m.mod[y * size + x];
      if (c === m.mod[y * size + x + 1] && c === m.mod[(y + 1) * size + x] && c === m.mod[(y + 1) * size + x + 1]) p += 3;
    }
    for (let i = 0; i < m.mod.length; i++) dark += m.mod[i];
    const total = size * size;
    p += Math.max(0, Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
    return p;
  }

  function toBytes(input) {
    if (input instanceof Uint8Array) return Array.from(input);
    return Array.from(new TextEncoder().encode(String(input)));
  }

  /* encode('Text', { ecl: 'M' }) → { version, size, ecl, mask, get(x, y) } */
  function encode(input, opts = {}) {
    const level = LEVEL_INDEX[opts.ecl] !== undefined ? opts.ecl : 'M';
    const bytes = toBytes(input);
    let version = 0;
    for (let v = opts.minVersion || 1; v <= MAX_VERSION; v++) {
      const need = 4 + (v < 10 ? 8 : 16) + bytes.length * 8;
      if (need <= dataCapacity(v, level) * 8) { version = v; break; }
    }
    if (!version) {
      const err = new Error('Zu viel Text für einen QR-Code');
      err.code = 'TOO_LONG'; err.max = maxBytes(level);
      throw err;
    }
    const words = interleave(buildCodewords(bytes, version, level), version, level);
    let best = null, bestScore = Infinity;
    const masks = opts.mask !== undefined ? [opts.mask] : [0, 1, 2, 3, 4, 5, 6, 7];
    for (const mask of masks) {
      const m = Matrix(version);
      drawFunctionPatterns(m, version);
      drawData(m, words);
      applyMask(m, mask);
      drawFormat(m, level, mask);
      const score = masks.length > 1 ? penalty(m) : 0;
      if (score < bestScore) { bestScore = score; best = { m, mask }; }
    }
    const { m, mask } = best;
    return { version, size: m.size, ecl: level, mask, bytes: bytes.length, get: (x, y) => x >= 0 && y >= 0 && x < m.size && y < m.size && m.get(x, y) };
  }

  function maxBytes(level = 'M') {
    return dataCapacity(MAX_VERSION, level) - 3;
  }

  /* Auf ein Canvas zeichnen, mit Ruhezone (4 Module) */
  function draw(canvas, qr, opts = {}) {
    const quiet = opts.quiet ?? 4, px = opts.scale || 8;
    const n = qr.size + quiet * 2;
    canvas.width = canvas.height = n * px;
    const c = canvas.getContext('2d');
    c.fillStyle = opts.light || '#ffffff'; c.fillRect(0, 0, n * px, n * px);
    c.fillStyle = opts.dark || '#000000';
    for (let y = 0; y < qr.size; y++) for (let x = 0; x < qr.size; x++) {
      if (qr.get(x, y)) c.fillRect((x + quiet) * px, (y + quiet) * px, px, px);
    }
    return canvas;
  }

  global.KzQR = { encode, draw, maxBytes };
})(typeof window !== 'undefined' ? window : globalThis);

// Ersatz für scripts/terminal-pty.py in Tests (KZ_TERMINAL_BEFEHL): gleiches Frame-Protokoll, aber ohne echte Shell.
// Eingabe → „ECHO:<text>“, Größe → „SIZE:<spalten>x<zeilen>“, Eingabe „exit“ beendet den Prozess.
let puffer = Buffer.alloc(0);
process.stdout.write(`BEREIT:${process.env.TEST_GEHEIMNIS === undefined ? 'ohne' : 'MIT'} ${Object.keys(process.env).includes('KZ_SCHLUESSEL') ? 'SCHLUESSEL' : 'sauber'}`);
process.stdin.on('data', (d) => {
  puffer = Buffer.concat([puffer, d]);
  while (puffer.length >= 3) {
    const typ = puffer[0], n = puffer.readUInt16BE(1);
    if (puffer.length < 3 + n) break;
    const inhalt = puffer.subarray(3, 3 + n);
    puffer = puffer.subarray(3 + n);
    if (typ === 0) {
      const t = inhalt.toString();
      if (t === 'exit') process.exit(0);
      process.stdout.write(`ECHO:${t}`);
    } else if (typ === 1) process.stdout.write(`SIZE:${inhalt.readUInt16BE(0)}x${inhalt.readUInt16BE(2)}`);
  }
});
process.stdin.on('end', () => process.exit(0));

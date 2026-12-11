#!/bin/sh
# Einmal mit sudo auf dem Server: sudo sh scripts/vps-besucher-einrichten.sh <domain|snippet> …
# Caddy schickt die Zugriffe dieser Blöcke an die Kommandozentrale
# (UDP nur auf 127.0.0.1, keine Protokolldatei, Cookies entfernt Caddy selbst). Vorher wird die Caddyfile gesichert.
set -eu
[ "$(id -u)" = 0 ] || { echo "Bitte mit sudo starten."; exit 1; }
[ $# -gt 0 ] || { echo "Bitte die Caddy-Blöcke angeben, z. B.: example.com kz.example.com"; exit 1; }
F=/etc/caddy/Caddyfile
NEU=$(mktemp)
awk -v bloecke=" $* " '
  { print }
  $2 == "{" && NF == 2 && index(bloecke, " " $1 " ") { getline naechste
    if (naechste !~ /# besucher/) print "\tlog { # besucher\n\t\toutput net udp/127.0.0.1:4323\n\t\tformat json\n\t}"
    print naechste }
' "$F" > "$NEU"
if cmp -s "$F" "$NEU"; then echo "Schon eingerichtet."; rm "$NEU"; exit 0; fi
caddy validate --config "$NEU" --adapter caddyfile >/dev/null
cp -a "$F" "$F.bak-$(date +%Y%m%d-%H%M%S)"
cat "$NEU" > "$F"
rm "$NEU"
systemctl reload caddy
echo "Fertig. Eingetragen in $(grep -c '# besucher' "$F") Blöcken."

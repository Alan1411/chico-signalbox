#!/bin/sh
# Auf dem VPS: Länder- und Anbieterlisten für den Tab „Besucher“ laden (DB-IP Lite, CC BY 4.0, ohne Konto).
# Ab und zu neu ausführen, danach: systemctl --user restart kommandozentrale
set -eu
ZIEL="${KZ_DATA:-$HOME/kommandozentrale/data}/geoip"
MONAT=$(date +%Y-%m)
mkdir -p "$ZIEL"
for art in country asn city; do
  curl -fSL "https://download.db-ip.com/free/dbip-$art-lite-$MONAT.csv.gz" -o "$ZIEL/$art.neu"
  gzip -t "$ZIEL/$art.neu"
  mv "$ZIEL/$art.neu" "$ZIEL/$art.csv.gz"
done
# Städte (83 MB) in Suchdateien umwandeln
NODE=$(command -v node || echo "$HOME/.local/opt/node22/bin/node")
KZ_DATA="$(dirname "$ZIEL")" "$NODE" "$(dirname "$0")/../server/besucher.js" ort-bauen
ls -l "$ZIEL"

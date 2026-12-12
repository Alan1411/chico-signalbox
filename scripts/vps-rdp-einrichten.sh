#!/bin/bash
# Remote-Desktop auf dem VPS einrichten (startet über scripts/rdp-einrichten.ps1, mit sudo):
# 1. guacd 1.5.5 als Docker-Container, nur auf 127.0.0.1:4822 (Ubuntu hat nur 1.3, zu alt für die Anmelde-Abfrage)
# 2. den Tunnel-Schlüssel der PC-Brücke stark eingeschränkt in ~<benutzer>/.ssh/authorized_keys eintragen:
#    keine Shell, keine Befehle, nur Weiterleitung von 127.0.0.1:13389 (RDP des PCs) auf den VPS
set -euo pipefail
SCHLUESSEL="${1:-}"
BENUTZER="${SUDO_USER:?Bitte mit sudo als normaler Benutzer starten}"

docker pull -q guacamole/guacd:1.5.5
docker rm -f guacd >/dev/null 2>&1 || true
docker run -d --name guacd --restart unless-stopped --network host guacamole/guacd:1.5.5 \
  /opt/guacamole/sbin/guacd -b 127.0.0.1 -l 4822 -f >/dev/null
sleep 2
ss -ltn | grep -q '127.0.0.1:4822' && echo "guacd läuft auf 127.0.0.1:4822" || { echo "guacd startet nicht"; docker logs guacd | tail -5; exit 1; }

if [[ "$SCHLUESSEL" =~ ^ssh-ed25519\ [A-Za-z0-9+/=]+\ kz-rdp-tunnel ]]; then
  AK="$(getent passwd "$BENUTZER" | cut -d: -f6)/.ssh/authorized_keys"
  if grep -q 'kz-rdp-tunnel' "$AK"; then sed -i '/kz-rdp-tunnel/d' "$AK"; fi
  echo "restrict,port-forwarding,permitlisten=\"127.0.0.1:13389\",permitopen=\"127.0.0.1:9\",command=\"/bin/false\" $SCHLUESSEL" >> "$AK"
  chown "$BENUTZER": "$AK"; chmod 600 "$AK"
  echo "Tunnel-Schlüssel eingetragen (nur Port 13389, keine Shell)."
else
  echo "Kein gültiger Tunnel-Schlüssel übergeben, nur guacd eingerichtet."
fi

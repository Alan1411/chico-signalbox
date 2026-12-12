#!/bin/bash
# Remote-Desktop auf dem Server einrichten (mit sudo, als normaler Benutzer):
#   sudo bash scripts/vps-rdp-einrichten.sh [--desktop] ['ssh-ed25519 … kz-rdp-tunnel …']
# Immer: guacd 1.5.5 als Docker-Container, nur auf 127.0.0.1:4822 (Ubuntu hat nur 1.3, zu alt für die Anmelde-Abfrage).
# --desktop: Server-Desktop (XFCE + xrdp, nur auf 127.0.0.1:3389).
# Schlüssel (kommt aus der Windows-App, „Mein PC einrichten“): stark eingeschränkt in authorized_keys eintragen,
#   keine Shell, keine Befehle, nur Weiterleitung von 127.0.0.1:13389 (RDP des PCs) auf den Server.
set -euo pipefail
BENUTZER="${SUDO_USER:?Bitte mit sudo als normaler Benutzer starten}"
DESKTOP=0; SCHLUESSEL=""
for a in "$@"; do case "$a" in --desktop) DESKTOP=1 ;; *) SCHLUESSEL="$a" ;; esac; done

# Läuft guacd schon (z. B. für eine zweite Installation auf diesem Server), bleibt er, wie er ist
if ss -ltn | grep -q '127.0.0.1:4822'; then
  echo "guacd läuft schon auf 127.0.0.1:4822"
else
  command -v docker >/dev/null || { apt-get update -q; apt-get install -y -q docker.io; }
  docker pull -q guacamole/guacd:1.5.5
  docker rm -f guacd >/dev/null 2>&1 || true
  docker run -d --name guacd --restart unless-stopped --network host guacamole/guacd:1.5.5 \
    /opt/guacamole/sbin/guacd -b 127.0.0.1 -l 4822 -f >/dev/null
  sleep 2
  ss -ltn | grep -q '127.0.0.1:4822' && echo "guacd läuft auf 127.0.0.1:4822" || { echo "guacd startet nicht"; docker logs guacd | tail -5; exit 1; }
fi

HEIM="$(getent passwd "$BENUTZER" | cut -d: -f6)"
if [ "$DESKTOP" = 1 ]; then
  apt-get update -q
  DEBIAN_FRONTEND=noninteractive apt-get install -y -q xfce4 xrdp xorgxrdp dbus-x11
  sed -i 's|^port=3389$|port=tcp://127.0.0.1:3389|' /etc/xrdp/xrdp.ini   # nie nach außen offen
  adduser xrdp ssl-cert >/dev/null
  [ -f "$HEIM/.xsession" ] || { echo xfce4-session > "$HEIM/.xsession"; chown "$BENUTZER": "$HEIM/.xsession"; }
  systemctl enable xrdp >/dev/null 2>&1; systemctl restart xrdp
  sleep 2
  ss -ltn | grep -q '127.0.0.1:3389' && echo "Server-Desktop läuft. Anmelden mit Benutzer $BENUTZER und dessen Linux-Passwort." \
    || { echo "xrdp lauscht nicht nur auf 127.0.0.1:3389, bitte /etc/xrdp/xrdp.ini prüfen"; exit 1; }
fi

if [[ "$SCHLUESSEL" =~ ^ssh-ed25519\ [A-Za-z0-9+/=]+\ kz-rdp-tunnel ]]; then
  AK="$HEIM/.ssh/authorized_keys"
  install -d -m 700 -o "$BENUTZER" -g "$(id -gn "$BENUTZER")" "$HEIM/.ssh"
  touch "$AK"
  KOERPER="$(echo "$SCHLUESSEL" | cut -d' ' -f2)"
  grep -vF "$KOERPER" "$AK" > "$AK.neu" || true
  mv "$AK.neu" "$AK"
  echo "restrict,port-forwarding,permitlisten=\"127.0.0.1:13389\",permitopen=\"127.0.0.1:9\",command=\"/bin/false\" $SCHLUESSEL" >> "$AK"
  chown "$BENUTZER": "$AK"; chmod 600 "$AK"
  echo "Tunnel-Schlüssel für $BENUTZER eingetragen (nur Port 13389, keine Shell)."
fi

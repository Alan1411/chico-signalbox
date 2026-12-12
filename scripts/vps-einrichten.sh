#!/bin/bash
# Einmal mit sudo auf dem Server (setup.js fragt vorher und startet es):
#   sudo bash scripts/vps-einrichten.sh <domain> [e-mail] [port]
# - installiert bsdtar (für die Sicherungen als zip)
# - hängt den Caddy-Block für die Domain an und lädt Caddy neu (Zertifikat holt Caddy selbst)
set -euo pipefail
DOMAIN="${1:?Aufruf: sudo bash scripts/vps-einrichten.sh <domain> [e-mail] [port]}"
EMAIL="${2:-}"
PORT="${3:-4321}"
CADDY=/etc/caddy/Caddyfile

apt-get install -y libarchive-tools >/dev/null && echo "bsdtar: $(bsdtar --version | head -1)"

if grep -q "^$DOMAIN {" "$CADDY"; then
  echo "Caddy-Block für $DOMAIN gibt es schon."
else
  cp "$CADDY" "$CADDY.bak-$(date +%Y%m%d-%H%M%S)"
  cat >> "$CADDY" <<EOF

# Kommandozentrale (von kommandozentrale/scripts/vps-einrichten.sh)
$DOMAIN {
	${EMAIL:+tls $EMAIL}
	# komprimieren, aber nicht die Live-Updates (text/event-stream)
	encode {
		zstd
		gzip
		match {
			header Content-Type application/json*
			header Content-Type text/html*
			header Content-Type text/javascript*
			header Content-Type text/css*
			header Content-Type image/svg+xml*
		}
	}
	header -Server
	reverse_proxy 127.0.0.1:$PORT
	log { # besucher
		output net udp/127.0.0.1:4323
		format json
	}
}
EOF
  echo "Caddy-Block für $DOMAIN angehängt."
fi

caddy validate --config "$CADDY" --adapter caddyfile
systemctl reload caddy
echo "Fertig. Caddy neu geladen. https://$DOMAIN"

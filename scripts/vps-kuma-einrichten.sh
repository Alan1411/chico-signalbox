#!/bin/sh
# Uptime Kuma hinter Caddy: https://kuma.example.com
# Einmal auf dem VPS mit sudo ausführen: sudo sh ~/kommandozentrale/scripts/vps-kuma-einrichten.sh
# Voraussetzung: DNS-Eintrag kuma.example.com (A) -> <server-ip>, Dienst uptime-kuma läuft (127.0.0.1:3001).
set -e
C=/etc/caddy/Caddyfile
if grep -q '^kuma.example.com' "$C"; then echo "Block kuma.example.com steht schon im Caddyfile."; exit 0; fi
cp "$C" "$C.bak-$(date +%Y%m%d-%H%M%S)"
cat >> "$C" <<'EOF'

# Uptime Kuma (von kommandozentrale/scripts/vps-kuma-einrichten.sh)
kuma.example.com {
	reverse_proxy 127.0.0.1:3001
}
EOF
caddy validate --config "$C" --adapter caddyfile
systemctl reload caddy
echo "Fertig: https://kuma.example.com (beim ersten Öffnen sofort das Admin-Konto anlegen)."

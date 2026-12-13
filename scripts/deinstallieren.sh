#!/usr/bin/env bash
# Removes the Chico Signalbox app and PC bridge from macOS or Linux. Your data stays on the server.
# Entfernt App und PC-Brücke von macOS oder Linux. Deine Daten bleiben auf dem Server.
#   bash deinstallieren.sh
set -u

if [ "${1:-}" != "--ja" ]; then # --ja: called by the app, which asked already
echo "This removes the Chico Signalbox app, its settings, login and PC bridge from this computer."
echo "Entfernt die Chico-Signalbox-App samt Einstellungen, Anmeldung und PC-Brücke von diesem Rechner."
read -r -p "Continue? / Weiter? [y/j/N] " antwort
case "$antwort" in [yYjJ]*) ;; *) echo "Nothing removed. / Nichts entfernt."; exit 0 ;; esac
fi

weg() { for p in "$@"; do if [ -e "$p" ]; then rm -rf -- "$p" && echo "removed: $p"; fi; done; }

case "$(uname -s)" in
  Darwin)
    plist="$HOME/Library/LaunchAgents/cc.chico-signalbox.bruecke.plist"
    pkill -x chico-signalbox 2>/dev/null
    [ -f "$plist" ] && launchctl unload -w "$plist" 2>/dev/null
    weg "$plist" "/Applications/Chico Signalbox.app" "$HOME/Applications/Chico Signalbox.app" \
      "$HOME/Library/Caches/cc.chico-signalbox.app" "$HOME/Library/Preferences/cc.chico-signalbox.app.plist" \
      "$HOME/Library/Saved Application State/cc.chico-signalbox.app.savedState"
    case "${KZ_APP_BUNDLE:-}" in *.app) weg "$KZ_APP_BUNDLE" ;; esac
    ;;
  Linux)
    pkill -x chico-signalbox 2>/dev/null
    systemctl --user disable --now chico-signalbox-bruecke 2>/dev/null
    weg "$HOME/.config/systemd/user/chico-signalbox-bruecke.service"
    systemctl --user daemon-reload 2>/dev/null
    if dpkg -s chico-signalbox >/dev/null 2>&1; then
      if [ -t 0 ]; then sudo apt-get remove -y chico-signalbox; else pkexec apt-get remove -y chico-signalbox; fi
    fi
    ;;
  *) echo "Only macOS and Linux. / Nur macOS und Linux."; exit 1 ;;
esac

weg "$HOME/.config/ChicoSignalbox" "$HOME/.local/share/ChicoSignalbox"

echo
echo "Done. Also remove this computer in Signalbox: Settings, Access."
echo "Fertig. Entferne den Rechner noch in Signalbox: Einstellungen, Zugang."
[ -d "$HOME/chico-signalbox" ] && echo "Kept (may contain data) / Behalten (kann Daten enthalten): $HOME/chico-signalbox"
exit 0

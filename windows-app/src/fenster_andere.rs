// Linux und macOS: das System zeichnet Titelleiste und Rahmen selbst (fenster.rs ist nur für Windows).
pub fn titelleiste_ausblenden(_frame: &eframe::Frame) -> bool {
    false
}

// Das Fenster ist hier von Anfang an durchsichtigkeitsfähig (main.rs), es reicht, den Hintergrund halb durchsichtig zu malen.
// Linux: ohne Weichzeichner
#[cfg(not(target_os = "macos"))]
pub fn durchsicht_setzen(_frame: &eframe::Frame, _durchsicht: u8) -> bool {
    true
}

// macOS: Milchglas hinter dem Fenster wie unter Windows, „Active“ damit es ohne Fokus nicht grau wird
#[cfg(target_os = "macos")]
pub fn durchsicht_setzen(frame: &eframe::Frame, durchsicht: u8) -> bool {
    use window_vibrancy::{apply_vibrancy, clear_vibrancy, NSVisualEffectMaterial, NSVisualEffectState};
    let _ = clear_vibrancy(frame); // sonst liegt nach jeder Änderung eine Schicht mehr darunter
    if durchsicht > 0 {
        if let Err(e) = apply_vibrancy(frame, NSVisualEffectMaterial::HudWindow, Some(NSVisualEffectState::Active), None) {
            eprintln!("Milchglas: {e}");
        }
    }
    true
}

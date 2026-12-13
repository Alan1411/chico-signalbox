// Linux und macOS: das System zeichnet Titelleiste und Rahmen selbst (fenster.rs ist nur für Windows).
pub fn titelleiste_ausblenden(_frame: &eframe::Frame) -> bool {
    false
}

// Das Fenster ist hier von Anfang an durchsichtigkeitsfähig (main.rs), es reicht, den Hintergrund halb durchsichtig zu malen.
// Ohne Weichzeichner, dafür auch ohne Fokus gleich
pub fn durchsicht_setzen(_frame: &eframe::Frame, _durchsicht: u8) -> bool {
    true
}

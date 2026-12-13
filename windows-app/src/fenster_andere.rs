// Linux und macOS: das System zeichnet Titelleiste und Rahmen selbst (fenster.rs ist nur für Windows).
pub fn titelleiste_ausblenden(_frame: &eframe::Frame) -> bool {
    false
}

pub fn durchsicht_setzen(_frame: &eframe::Frame, _durchsicht: u8) -> bool {
    false
}

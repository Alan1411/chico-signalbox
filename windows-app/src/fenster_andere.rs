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

// Der Weichzeichner darf nicht in die Ansicht der App: eine Unteransicht liegt immer über deren Zeichnung und
// verdeckt alles. Er kommt eine Ebene höher, hinter die App.
#[cfg(target_os = "macos")]
struct Unterlage(std::ptr::NonNull<std::ffi::c_void>);

#[cfg(target_os = "macos")]
impl Unterlage {
    fn von(frame: &eframe::Frame) -> Option<Self> {
        use raw_window_handle::{HasWindowHandle, RawWindowHandle};
        let RawWindowHandle::AppKit(h) = frame.window_handle().ok()?.as_raw() else { return None };
        let ansicht: *mut objc2::runtime::AnyObject = h.ns_view.as_ptr().cast();
        // SAFETY: ns_view ist die lebende NSView des Fensters, wir sind im Oberflächen-Thread
        let oben: *mut objc2::runtime::AnyObject = unsafe { objc2::msg_send![ansicht, superview] };
        std::ptr::NonNull::new(oben.cast()).map(Self)
    }
}

#[cfg(target_os = "macos")]
impl raw_window_handle::HasWindowHandle for Unterlage {
    fn window_handle(&self) -> Result<raw_window_handle::WindowHandle<'_>, raw_window_handle::HandleError> {
        let h = raw_window_handle::AppKitWindowHandle::new(self.0);
        // SAFETY: die übergeordnete Ansicht lebt so lange wie das Fenster
        Ok(unsafe { raw_window_handle::WindowHandle::borrow_raw(h.into()) })
    }
}

// macOS: Milchglas hinter dem Fenster wie unter Windows, „Active“ damit es ohne Fokus nicht grau wird
#[cfg(target_os = "macos")]
pub fn durchsicht_setzen(frame: &eframe::Frame, durchsicht: u8) -> bool {
    use window_vibrancy::{apply_vibrancy, clear_vibrancy, NSVisualEffectMaterial, NSVisualEffectState};
    let Some(unterlage) = Unterlage::von(frame) else { return false };
    let _ = clear_vibrancy(&unterlage); // sonst liegt nach jeder Änderung eine Schicht mehr darunter
    if durchsicht > 0 {
        if let Err(e) = apply_vibrancy(&unterlage, NSVisualEffectMaterial::HudWindow, Some(NSVisualEffectState::Active), None) {
            eprintln!("Milchglas: {e}");
        }
    }
    true
}

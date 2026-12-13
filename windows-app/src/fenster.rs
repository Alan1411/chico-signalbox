// Fenster ohne Windows-Titelleiste, aber mit allem anderen, was Windows kann: Rand zum Vergrößern, Einrasten am Bildschirmrand
// (Win+Pfeil, Ziehen an den Rand), Maximieren ohne die Taskleiste zu überdecken, Schatten und runde Ecken unter Windows 11.
// Dazu behält das Fenster seinen normalen Windows-Rahmen (`with_decorations` bleibt an), und diese Datei blendet ihn aus:
//  - WM_NCCALCSIZE: der Bereich der App ist das ganze Fenster, die Titelleiste und der Rahmen von Windows sind „weg“.
//    Maximiert ragt ein Fenster um die Rahmenbreite über den Bildschirm hinaus, dort schneiden wir das wieder ab.
//  - WM_NCHITTEST: weil die App jetzt bis zum Rand reicht, sagen wir Windows, wo die Ränder zum Vergrößern sind.
// Die Titelleiste selbst (Logo, Suche, Fensterknöpfe) zeichnet die App in `App::titelleiste` in main.rs; bewegt wird das Fenster
// über `ViewportCommand::StartDrag`. Schlägt etwas hier fehl, bleibt die normale Windows-Titelleiste einfach stehen.
use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows_sys::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMSBT_AUTO, DWMSBT_TRANSIENTWINDOW, DWMWA_SYSTEMBACKDROP_TYPE};
use windows_sys::Win32::UI::HiDpi::{GetDpiForWindow, GetSystemMetricsForDpi};
use windows_sys::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    GetWindowRect, IsZoomed, SetWindowPos, HTBOTTOM, HTBOTTOMLEFT, HTBOTTOMRIGHT, HTLEFT, HTRIGHT, HTTOP, HTTOPLEFT, HTTOPRIGHT,
    NCCALCSIZE_PARAMS, SM_CXFRAME, SM_CXPADDEDBORDER, SM_CYFRAME, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WM_NCACTIVATE, WM_NCCALCSIZE, WM_NCHITTEST,
};

/// Glas ist an: dann zeichnet Windows das Fenster auch ohne Fokus als aktiv, sonst wird das Acrylic grau
static GLAS: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

const KENNUNG: usize = 0x4B5A; // „KZ“, die Kennung dieser Unterklasse
/// So viele Pixel (bei 100 % Skalierung) am Fensterrand zählen als Rand zum Vergrößern
const RAND: i32 = 6;

/// Blendet die Windows-Titelleiste aus. Gibt false zurück, wenn das Fenster dafür nicht erreichbar war.
pub fn titelleiste_ausblenden(frame: &eframe::Frame) -> bool {
    let Ok(handle) = frame.window_handle() else { return false };
    let RawWindowHandle::Win32(w) = handle.as_raw() else { return false };
    let hwnd = w.hwnd.get() as HWND;
    // SAFETY: hwnd ist das Fenster dieser App (gerade von eframe geliefert), die Prozedur lebt so lange wie das Programm.
    unsafe {
        if SetWindowSubclass(hwnd, Some(fenster_prozedur), KENNUNG, 0) == 0 { return false; }
        // Windows soll den Fensterbereich sofort neu berechnen (sonst erst beim nächsten Ändern der Größe)
        SetWindowPos(hwnd, std::ptr::null_mut(), 0, 0, 0, 0, SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
    }
    true
}

/// Durchsicht als Glas: Windows zeichnet hinter das Fenster den weichgezeichneten Desktop (Acrylic, ab Windows 11 22H2),
/// die App malt ihren Hintergrund halb durchsichtig (theme.rs), die Schrift bleibt deckend. 0 = normales Fenster.
pub fn durchsicht_setzen(frame: &eframe::Frame, durchsicht: u8) -> bool {
    let Ok(handle) = frame.window_handle() else { return false };
    let RawWindowHandle::Win32(w) = handle.as_raw() else { return false };
    let hwnd = w.hwnd.get() as HWND;
    GLAS.store(durchsicht != 0, std::sync::atomic::Ordering::Relaxed);
    let art: i32 = if durchsicht == 0 { DWMSBT_AUTO } else { DWMSBT_TRANSIENTWINDOW };
    // SAFETY: hwnd gehört zu dieser App; der Aufruf liest nur den übergebenen Wert. Ältere Windows lehnen die Art ab (dann ohne Weichzeichner).
    unsafe {
        DwmSetWindowAttribute(hwnd, DWMWA_SYSTEMBACKDROP_TYPE as u32, (&art as *const i32).cast(), size_of::<i32>() as u32);
    }
    true
}

unsafe extern "system" fn fenster_prozedur(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM, _kennung: usize, _daten: usize) -> LRESULT {
    match msg {
        // wParam 1 = „aktiv“; die Titelleiste ist ausgeblendet, sichtbar ändert sich sonst nichts
        WM_NCACTIVATE if GLAS.load(std::sync::atomic::Ordering::Relaxed) => unsafe { DefSubclassProc(hwnd, msg, 1, lparam) },
        WM_NCCALCSIZE if wparam != 0 => {
            // SAFETY: bei wparam != 0 zeigt lparam auf NCCALCSIZE_PARAMS (Vorgabe von Windows)
            if unsafe { IsZoomed(hwnd) } != 0 {
                let p = unsafe { &mut *(lparam as *mut NCCALCSIZE_PARAMS) };
                let dpi = unsafe { GetDpiForWindow(hwnd) };
                let (rand, gepolstert) = unsafe { (GetSystemMetricsForDpi(SM_CXPADDEDBORDER, dpi), GetSystemMetricsForDpi(SM_CXFRAME, dpi)) };
                let hoch = unsafe { GetSystemMetricsForDpi(SM_CYFRAME, dpi) } + rand;
                let breit = gepolstert + rand;
                let r = &mut p.rgrc[0];
                r.left += breit;
                r.right -= breit;
                r.top += hoch;
                r.bottom -= hoch;
            }
            0
        }
        WM_NCHITTEST => {
            if unsafe { IsZoomed(hwnd) } == 0 {
                let (x, y) = ((lparam & 0xFFFF) as i16 as i32, ((lparam >> 16) & 0xFFFF) as i16 as i32);
                let mut rc = RECT { left: 0, top: 0, right: 0, bottom: 0 };
                if unsafe { GetWindowRect(hwnd, &mut rc) } != 0 {
                    let b = RAND * (unsafe { GetDpiForWindow(hwnd) } as i32).max(96) / 96;
                    let (links, rechts, oben, unten) = (x < rc.left + b, x >= rc.right - b, y < rc.top + b, y >= rc.bottom - b);
                    let treffer = match (links, rechts, oben, unten) {
                        (true, _, true, _) => HTTOPLEFT,
                        (_, true, true, _) => HTTOPRIGHT,
                        (true, _, _, true) => HTBOTTOMLEFT,
                        (_, true, _, true) => HTBOTTOMRIGHT,
                        (true, ..) => HTLEFT,
                        (_, true, ..) => HTRIGHT,
                        (_, _, true, _) => HTTOP,
                        (_, _, _, true) => HTBOTTOM,
                        _ => 0,
                    };
                    if treffer != 0 { return treffer as LRESULT; }
                }
            }
            unsafe { DefSubclassProc(hwnd, msg, wparam, lparam) }
        }
        _ => unsafe { DefSubclassProc(hwnd, msg, wparam, lparam) },
    }
}

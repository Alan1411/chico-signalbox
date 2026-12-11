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
use windows_sys::Win32::UI::HiDpi::{GetDpiForWindow, GetSystemMetricsForDpi};
use windows_sys::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    GetWindowLongW, GetWindowRect, IsZoomed, SetLayeredWindowAttributes, SetWindowLongW, SetWindowPos, GWL_EXSTYLE, HTBOTTOM, HTBOTTOMLEFT, HTBOTTOMRIGHT, HTLEFT, HTRIGHT, HTTOP, HTTOPLEFT, HTTOPRIGHT,
    LWA_ALPHA, NCCALCSIZE_PARAMS, SM_CXFRAME, SM_CXPADDEDBORDER, SM_CYFRAME, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WM_NCCALCSIZE, WM_NCHITTEST, WS_EX_LAYERED,
};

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

/// Setzt die Fenster-Durchsicht (0..=70 %) über WS_EX_LAYERED + LWA_ALPHA. 0 stellt ein normales Fenster wieder her.
pub fn durchsicht_setzen(frame: &eframe::Frame, durchsicht: u8) -> bool {
    let Ok(handle) = frame.window_handle() else { return false };
    let RawWindowHandle::Win32(w) = handle.as_raw() else { return false };
    let hwnd = w.hwnd.get() as HWND;
    let d = durchsicht.min(70);
    // SAFETY: hwnd gehört zu dieser App; GWL_EXSTYLE / SetLayeredWindowAttributes gelten fensterweit.
    unsafe {
        let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        if d == 0 {
            if (ex & WS_EX_LAYERED) != 0 {
                SetLayeredWindowAttributes(hwnd, 0, 255, LWA_ALPHA);
                SetWindowLongW(hwnd, GWL_EXSTYLE, (ex & !WS_EX_LAYERED) as i32);
                SetWindowPos(hwnd, std::ptr::null_mut(), 0, 0, 0, 0, SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
            }
            return true;
        }
        if (ex & WS_EX_LAYERED) == 0 {
            SetWindowLongW(hwnd, GWL_EXSTYLE, (ex | WS_EX_LAYERED) as i32);
        }
        let alpha = ((100 - d) as f32 * 255.0 / 100.0).round() as u8;
        SetLayeredWindowAttributes(hwnd, 0, alpha, LWA_ALPHA) != 0
    }
}

unsafe extern "system" fn fenster_prozedur(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM, _kennung: usize, _daten: usize) -> LRESULT {
    match msg {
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

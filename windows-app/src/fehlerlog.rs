// Log der App: <basisordner>/logs/app.log (höchstens 2 × 5 MB). Der ganze Ablauf: Start mit Systeminfos, geöffnete Seiten, Anfragen
// mit Dauer, Verbindung, Updates, Fehler, Abstürze, Ende. Nie Anfrage-Parameter, Inhalte oder Tokens. Die ausgelieferte App hat keine Konsole: ohne dieses Log ist ein Absturz spurlos.
use crate::app::sperre;
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const MAX: u64 = 5 * 1024 * 1024;
static LETZTE: Mutex<Option<(String, Instant)>> = Mutex::new(None);
static NUMMER: AtomicU32 = AtomicU32::new(0);
thread_local! {
    /// Nummer und Statuscode der laufenden Anfrage dieses Threads (Anfragen blockieren, es gibt je Thread immer nur eine)
    static ANFRAGE: std::cell::Cell<(u32, u16)> = const { std::cell::Cell::new((0, 0)) };
}

fn ordner() -> PathBuf { crate::bruecke::basisordner().join("logs") }

/// Benutzerordner → ~, lange Zufallszeichenfolgen (Tokens, Schlüssel) → […], Mailadressen → [Mail]
fn saeubern(text: &str) -> String {
    let heim = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).unwrap_or_default();
    let text = if heim.len() > 3 { text.replace(&heim, "~").replace(&heim.replace('\\', "\\\\"), "~").replace(&heim.replace('\\', "/"), "~") } else { text.to_string() };
    let mut aus = String::with_capacity(text.len());
    let wort = |c: char| c.is_ascii_alphanumeric() || "_-.@+".contains(c);
    let mut rest = text.as_str();
    while let Some(c) = rest.chars().next() {
        let n = rest.find(|z: char| wort(z) != wort(c)).unwrap_or(rest.len());
        let (stueck, danach) = rest.split_at(n);
        if !wort(c) { aus.push_str(stueck); }
        else if stueck.find('@').is_some_and(|i| i > 0 && stueck[i..].contains('.')) { aus.push_str("[Mail]"); }
        else {
            for (i, teil) in stueck.split('.').enumerate() {
                if i > 0 { aus.push('.'); }
                aus.push_str(if teil.len() >= 32 && teil.bytes().any(|b| b.is_ascii_digit()) { "[…]" } else { teil });
            }
        }
        rest = danach;
    }
    aus
}

/// Eine Zeile mit der Stelle im Programm, von der sie kommt (Datei:Zeile)
#[track_caller]
pub fn notieren(stufe: &str, text: &str) {
    let ort = std::panic::Location::caller();
    let datei = ort.file().rsplit(['/', '\\']).next().unwrap_or("?").trim_end_matches(".rs");
    zeile(stufe, &format!("{datei}:{}", ort.line()), text);
}

/// Zeit, Stufe, Programm[Prozess], Teil, Text – wie server/fehlerlog.js
pub fn zeile(stufe: &str, teil: &str, text: &str) {
    if cfg!(test) { return; } // Tests schreiben nicht in das echte Log
    let sauber: String = saeubern(text).chars().take(8000).collect::<String>().replace('\n', "\n    ");
    let sauber: String = sauber.chars().filter(|c| *c == '\n' || !c.is_control()).collect();
    let stufe = match stufe { "debug" => "DEBUG", "info" => "INFO", "warn" => "WARN", "FEHLER" => "ERROR", "ABSTURZ" => "FATAL", s => s };
    {
        // dieselbe Meldung (z. B. „Server nicht erreichbar“) höchstens einmal pro Minute
        let mut l = sperre(&LETZTE);
        if l.as_ref().is_some_and(|(t, z)| *t == sauber && z.elapsed() < Duration::from_secs(60)) { return; }
        *l = Some((sauber.clone(), Instant::now()));
    }
    let datei = ordner().join("app.log");
    let _ = std::fs::create_dir_all(ordner());
    if std::fs::metadata(&datei).is_ok_and(|m| m.len() > MAX) { let _ = std::fs::rename(&datei, ordner().join("app.alt.log")); }
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(datei) {
        let _ = writeln!(f, "{} {stufe:<5} app[{}] {teil:<15} {sauber}", chrono::Local::now().format("%Y-%m-%d %H:%M:%S%.3f %:z"), std::process::id());
    }
}

/// Der Weg einer Anfrage ohne Parameter und ohne Dateinamen (Anhänge tragen ihn im Weg)
fn weg(pfad: &str) -> &str {
    let w = pfad.split('?').next().unwrap_or(pfad);
    if w.starts_with("/anhaenge/") { "/anhaenge/…" } else { w }
}

/// Neue Nummer für eine Anfrage. Sie geht als x-request-id mit, im Log des Servers steht dieselbe.
pub fn neue_nummer() -> String {
    let n = NUMMER.fetch_add(1, Ordering::Relaxed) + 1;
    ANFRAGE.set((n, 0));
    nummer(n)
}
fn nummer(n: u32) -> String { format!("a{:x}-{n}", std::process::id()) }
pub fn status(code: u16) { ANFRAGE.set((ANFRAGE.get().0, code)); }

/// Eine Anfrage an den Server: Nummer, Methode, Weg, Status, Dauer.
pub fn anfrage(methode: &str, pfad: &str, seit: Instant, fehler: Option<String>) {
    let (n, code) = ANFRAGE.get();
    let kopf = format!("#{} {methode} {}", nummer(n), weg(pfad));
    let ms = seit.elapsed().as_millis();
    match fehler {
        Some(e) => zeile("warn", "http", &format!("{kopf} {} {ms}ms | {}", if code > 0 { code.to_string() } else { "keine Antwort".into() }, e.replace(pfad, "…"))),
        None => zeile("info", "http", &format!("{kopf} 200 {ms}ms")),
    }
}

pub fn seite(name: &str) { zeile("info", "ui", &format!("Seite: {name}")); }

/// Womit die App läuft. Fehler hängen oft an Windows-Version, Grafikkarte oder Skalierung.
pub fn system(cc: &eframe::CreationContext<'_>, design: &str, sprache: &str, angemeldet: bool) {
    if let Some(g) = &cc.wgpu_render_state {
        let i = g.adapter.get_info();
        zeile("info", "grafik", &format!(" {} ({:?}, {:?}, Treiber {} {})", i.name, i.backend, i.device_type, i.driver, i.driver_info));
    }
    let bridge = crate::bruecke::installiert();
    zeile("info", "system", &format!("Design {design}, Sprache {sprache}, angemeldet: {}, PC-Brücke installiert: {}", ja(angemeldet), ja(bridge)));
    std::thread::spawn(|| {
        let (programm, argumente): (&str, &[&str]) = if cfg!(windows) { ("cmd.exe", &["/c", "ver"]) } else if cfg!(target_os = "macos") { ("sw_vers", &["-productVersion"]) } else { ("uname", &["-sr"]) };
        if let Ok(a) = crate::bruecke::befehl(std::path::Path::new(programm), argumente).output() { zeile("info", "system", &format!("{}", String::from_utf8_lossy(&a.stdout).trim())); }
    });
}
pub fn ja(b: bool) -> &'static str { if b { "ja" } else { "nein" } }

/// Warnungen und Fehler der Bibliotheken (Fenster, Grafikkarte). Höchstens 200 je Lauf, damit sie nichts verdrängen.
struct Bibliotheken;
impl log::Log for Bibliotheken {
    fn enabled(&self, m: &log::Metadata) -> bool { m.level() <= log::Level::Warn }
    fn log(&self, r: &log::Record) {
        static ANZAHL: AtomicU32 = AtomicU32::new(0);
        if self.enabled(r.metadata()) && ANZAHL.fetch_add(1, Ordering::Relaxed) < 200 {
            zeile(if r.level() == log::Level::Error { "FEHLER" } else { "warn" }, r.target(), &r.args().to_string());
        }
    }
    fn flush(&self) {}
}

/// Gleich am Anfang von main: Startzeile und Abstürze (auch in Hintergrund-Threads) mitschreiben.
pub fn starten() {
    notieren("info", &format!("Start: App {}, {} {}", crate::update::VERSION, std::env::consts::OS, std::env::consts::ARCH));
    if let Ok(exe) = std::env::current_exe() { zeile("info", "system", &format!("Programm {}, {} Kerne", exe.display(), std::thread::available_parallelism().map_or(0, |n| n.get()))); }
    if log::set_logger(&Bibliotheken).is_ok() { log::set_max_level(log::LevelFilter::Warn); }
    let vorher = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        notieren("ABSTURZ", &format!("{info}\n{}", std::backtrace::Backtrace::force_capture()));
        vorher(info);
    }));
}

/// Alles in eine Datei: App, PC-Brücke und lokaler Server auf diesem Rechner, dazu der verbundene Server (wenn er antwortet).
pub fn sammeln(api: &crate::api::Api, ziel: &std::path::Path) -> Result<(), String> {
    let basis = crate::bruecke::basisordner();
    let mut text = format!("Chico Signalbox App {}, {} {}\n", crate::update::VERSION, std::env::consts::OS, std::env::consts::ARCH);
    for (name, o) in [("App", ordner()), ("PC-Brücke", basis.join("bruecke/cache/logs")), ("Server auf diesem PC", basis.join("server/cache/logs"))] {
        let mut dateien: Vec<PathBuf> = std::fs::read_dir(o).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|e| e == "log")).collect();
        dateien.sort();
        for d in dateien {
            let inhalt = std::fs::read(&d).unwrap_or_default();
            text += &format!("\n===== {name}: {} =====\n{}", d.file_name().unwrap_or_default().to_string_lossy(), String::from_utf8_lossy(&inhalt));
        }
    }
    let fremd = std::env::temp_dir().join(format!("signalbox-serverlog-{}.txt", std::process::id()));
    text += "\n===== Verbundener Server =====\n";
    match api.herunterladen("/api/fehlerlog", &fremd) {
        Ok(_) => text += &String::from_utf8_lossy(&std::fs::read(&fremd).unwrap_or_default()),
        Err(e) => text += &format!("nicht abrufbar: {e}\n"),
    }
    let _ = std::fs::remove_file(&fremd);
    std::fs::write(ziel, text).map_err(|e| e.to_string())
}

/// `signalbox logs` im Terminal (bzw. `chico-signalbox logs`): Logs sammeln, als Textdatei öffnen, fertig. Kein Fenster der App.
pub fn befehl_logs() {
    let (server, token) = (crate::speicher::server_lesen(), crate::speicher::token_lesen());
    crate::sprache::setzen(&crate::speicher::design_lesen().sprache);
    let ziel = crate::seiten::logs_ziel();
    match sammeln(&crate::api::Api::neu(&server, token), &ziel) {
        Ok(()) => crate::seiten::datei_zeigen(&ziel),
        Err(e) => notieren("FEHLER", &format!("signalbox logs: {e}")),
    }
}

/// Befehl `signalbox` für jedes Windows-Terminal: eine kleine .cmd in WindowsApps (steht bei jedem Konto im Suchpfad).
/// Eine fremde signalbox.cmd bleibt, wie sie ist.
#[cfg(windows)]
pub fn befehl_anlegen() {
    let (Some(lokal), Ok(exe)) = (std::env::var_os("LOCALAPPDATA"), std::env::current_exe()) else { return };
    let datei = PathBuf::from(lokal).join("Microsoft/WindowsApps/signalbox.cmd");
    let inhalt = befehl_inhalt(&exe.display().to_string(), &std::env::var("USERPROFILE").unwrap_or_default());
    match std::fs::read_to_string(&datei) {
        Ok(alt) if alt == inhalt || !alt.contains("chico-signalbox") => {}
        _ => if let Err(e) = std::fs::write(&datei, inhalt) { notieren("warn", &format!("Befehl signalbox nicht angelegt: {e}")); }
    }
}
/// Der Benutzerordner als %USERPROFILE%: cmd liest Umlaute in einer .cmd sonst falsch
#[cfg(windows)]
fn befehl_inhalt(exe: &str, heim: &str) -> String {
    let exe = match exe.strip_prefix(heim) { Some(rest) if !heim.is_empty() => format!("%USERPROFILE%{rest}"), _ => exe.to_string() };
    format!("@echo off\r\nrem chico-signalbox\r\nif /i \"%~1\"==\"logs\" (start \"\" \"{exe}\" logs) else if \"%~1\"==\"\" (start \"\" \"{exe}\") else (echo signalbox        & echo signalbox logs)\r\n")
}

/// Die gespeicherte Datei im Explorer markieren (nie selbst öffnen: sie kann von irgendwem stammen)
pub fn zeigen(datei: &std::path::Path) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("explorer").raw_arg(format!("/select,\"{}\"", datei.display())).spawn();
    }
    #[cfg(not(windows))]
    let _ = datei;
}

#[cfg(test)]
mod tests {
    use super::{saeubern, weg};

    #[test]
    fn anfragen_ohne_parameter_und_dateinamen() {
        assert_eq!(weg("/api/dateien?pfad=Privat/Brief.pdf"), "/api/dateien");
        assert_eq!(weg("/anhaenge/datei-1-Zeugnis.pdf"), "/anhaenge/…");
    }

    #[test]
    fn datei_entsteht_auch_ohne_server() {
        let ziel = std::env::temp_dir().join(format!("kz-logtest-{}.txt", std::process::id()));
        super::sammeln(&crate::api::Api::neu("http://127.0.0.1:1", None), &ziel).unwrap();
        let text = std::fs::read_to_string(&ziel).unwrap();
        let _ = std::fs::remove_file(&ziel);
        assert!(text.starts_with("Chico Signalbox App") && text.contains("nicht abrufbar"));
    }

    #[cfg(windows)]
    #[test]
    fn terminalbefehl_ruft_diese_app() {
        let s = super::befehl_inhalt(r"C:\Users\Jörg\AppData\Local\ChicoSignalbox\chico-signalbox.exe", r"C:\Users\Jörg");
        assert!(s.is_ascii() && s.contains(r#""%USERPROFILE%\AppData\Local\ChicoSignalbox\chico-signalbox.exe" logs"#));
    }

    #[test]
    fn geheimes_kommt_nicht_ins_log() {
        let token = "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7";
        assert_eq!(saeubern(&format!("GET /t/{token} von max@beispiel.de")), "GET /t/[…] von [Mail]");
        assert_eq!(saeubern(&format!("x.{token}.y")), "x.[…].y");
        assert_eq!(saeubern("panicked at src/main.rs:10:5: Größe ≥ 3"), "panicked at src/main.rs:10:5: Größe ≥ 3");
        let heim = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).unwrap();
        assert!(!saeubern(&format!("{heim}/plan.txt")).contains(&heim));
    }
}

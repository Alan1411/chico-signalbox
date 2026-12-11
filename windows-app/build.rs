// Icon und Programminfo in die exe einbetten (Explorer, Taskleiste). Fehlt das Windows SDK (rc.exe), gibt es nur eine Warnung.
fn main() {
    #[cfg(windows)]
    {
        let mut r = winresource::WindowsResource::new();
        r.set_icon("assets/icon.ico");
        r.set("ProductName", "Kommandozentrale");
        r.set("FileDescription", "Kommandozentrale");
        if let Err(e) = r.compile() {
            println!("cargo:warning=Icon nicht eingebettet: {e}");
        }
    }
    println!("cargo:rerun-if-changed=assets/icon.ico");
    // Update-Schlüssel: der eigene (update-schluessel.lokal.txt, nicht in Git) vor dem leeren aus Git
    let lokal = "update-schluessel.lokal.txt";
    let quelle = if std::path::Path::new(lokal).exists() { lokal } else { "update-schluessel.txt" };
    let ziel = std::path::Path::new(&std::env::var("OUT_DIR").unwrap()).join("update-schluessel.txt");
    std::fs::write(ziel, std::fs::read_to_string(quelle).unwrap_or_default()).unwrap();
    println!("cargo:rerun-if-changed={lokal}");
    println!("cargo:rerun-if-changed=update-schluessel.txt");
}

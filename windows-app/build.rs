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
    // Eigener Build: Updates vom eigenen Server. Öffentlicher Build (auch mit KZ_OEFFENTLICH=1): Updates aus den GitHub-Releases.
    let eigen = std::env::var_os("KZ_OEFFENTLICH").is_none() && std::path::Path::new(lokal).exists();
    let quelle = if eigen { lokal } else { "update-schluessel.txt" };
    println!("cargo:rustc-env=KZ_UPDATE_QUELLE={}", if eigen { "" } else { "https://github.com/Alan1411/Kommandozentrale/releases/latest/download" });
    println!("cargo:rerun-if-env-changed=KZ_OEFFENTLICH");
    bruecken_paket();
    let ziel = std::path::Path::new(&std::env::var("OUT_DIR").unwrap()).join("update-schluessel.txt");
    std::fs::write(ziel, std::fs::read_to_string(quelle).unwrap_or_default()).unwrap();
    println!("cargo:rerun-if-changed={lokal}");
    println!("cargo:rerun-if-changed=update-schluessel.txt");
}

/// Die Dateien von Server und PC-Brücke in die exe einbetten, damit auf dem PC kein heruntergeladener Ordner nötig ist.
fn bruecken_paket() {
    let wurzel = std::path::Path::new(&std::env::var("CARGO_MANIFEST_DIR").unwrap()).parent().unwrap().to_path_buf();
    let mut dateien: Vec<String> = ["kz.js", "package.json", "start.bat", "stop.bat", "setup.js", "config.example.json", "LICENSE"].map(String::from).to_vec();
    for (ordner, tief, endung) in [("server", true, ""), ("scripts", false, ""), ("web", true, ""), ("vendor", true, "")] {
        let mut offen = vec![wurzel.join(ordner)];
        println!("cargo:rerun-if-changed=../{ordner}");
        while let Some(o) = offen.pop() {
            for e in std::fs::read_dir(o).unwrap().flatten() {
                let p = e.path();
                if p.is_dir() { if tief { offen.push(p); } continue; }
                let rel = p.strip_prefix(&wurzel).unwrap().to_string_lossy().replace('\\', "/");
                if rel.ends_with(endung) { dateien.push(rel); }
            }
        }
    }
    dateien.sort();
    let liste: String = dateien.iter().map(|d| format!("    ({d:?}, include_bytes!({:?})),\n", wurzel.join(d).display().to_string())).collect();
    let ziel = std::path::Path::new(&std::env::var("OUT_DIR").unwrap()).join("bruecke-paket.rs");
    std::fs::write(ziel, format!("&[\n{liste}]")).unwrap();
}

// Zugriff auf den Server: JSON holen und schicken, Anmeldung, Live-Ereignisse (SSE).
// Alles blockiert und läuft deshalb nie im Oberflächen-Thread, sondern in einem eigenen (siehe App::im_hintergrund).
use serde_json::{json, Value};
use std::io::{BufRead, BufReader};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[derive(Debug, Clone)]
pub enum Fehler {
    /// 401: Token abgelaufen oder widerrufen → zurück zur Anmeldung
    NichtAngemeldet,
    /// 403 mit gesperrt:true → „Entsperren“ ist zugefallen
    Gesperrt,
    Text(String),
}
impl std::fmt::Display for Fehler {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Fehler::NichtAngemeldet => write!(f, "{}", crate::sprache::t("Nicht angemeldet")),
            Fehler::Gesperrt => write!(f, "{}", crate::sprache::t("Gesperrt: bitte erst entsperren")),
            Fehler::Text(t) => write!(f, "{t}"),
        }
    }
}

#[derive(Clone)]
pub struct Api {
    pub basis: Arc<String>,
    token: Arc<Mutex<Option<String>>>,
    agent: ureq::Agent,
}

fn agent(lesen: Option<Duration>) -> ureq::Agent {
    let mut b = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(10))
        .user_agent(concat!("ChicoSignalbox-Windows/", env!("CARGO_PKG_VERSION")));
    b = match lesen {
        Some(d) => b.timeout_read(d),
        None => b,
    };
    b.build()
}

/// Den Fehlertext des Servers ({ "fehler": "…" }) oder einen Ersatz aus dem Statuscode.
fn fehler_aus(code: u16, antwort: ureq::Response, login_route: bool) -> Fehler {
    crate::fehlerlog::status(code);
    let j: Value = antwort.into_json().unwrap_or(Value::Null);
    if j.get("gesperrt").and_then(Value::as_bool) == Some(true) {
        return Fehler::Gesperrt;
    }
    if code == 401 && !login_route {
        return Fehler::NichtAngemeldet;
    }
    Fehler::Text(j.get("fehler").and_then(Value::as_str).map(str::to_string).unwrap_or_else(|| format!("HTTP {code}")))
}

/// Ins Log (ohne Parameter: darin stehen Datei- und Ordnernamen), das Ergebnis geht unverändert weiter.
fn protokolliert<T>(methode: &str, pfad: &str, seit: Instant, ergebnis: Result<T, Fehler>) -> Result<T, Fehler> {
    crate::fehlerlog::anfrage(methode, pfad, seit, ergebnis.as_ref().err().map(|e| e.to_string()));
    ergebnis
}

/// Zählt beim Lesen mit, wie viel schon gesendet ist.
struct Zaehlend<R, F> {
    innen: R,
    fertig: u64,
    alles: u64,
    bei: F,
}
impl<R: std::io::Read, F: FnMut(u64, u64)> std::io::Read for Zaehlend<R, F> {
    fn read(&mut self, puffer: &mut [u8]) -> std::io::Result<usize> {
        let n = self.innen.read(puffer)?;
        self.fertig += n as u64;
        (self.bei)(self.fertig, self.alles);
        Ok(n)
    }
}

impl Api {
    pub fn neu(basis: &str, token: Option<String>) -> Self {
        // „localhost“ versucht unter Windows erst ::1 und wartet dort Sekunden; der Server hört nur auf 127.0.0.1
        Api { basis: Arc::new(basis.trim_end_matches('/').replacen("http://localhost:", "http://127.0.0.1:", 1)), token: Arc::new(Mutex::new(token)), agent: agent(Some(Duration::from_secs(30))) }
    }
    pub fn token(&self) -> Option<String> {
        self.token.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
    pub fn token_setzen(&self, t: Option<String>) {
        *self.token.lock().unwrap_or_else(|e| e.into_inner()) = t;
    }
    pub fn url(&self, pfad: &str) -> String {
        format!("{}{}", self.basis, pfad)
    }
    fn mit_token(&self, r: ureq::Request) -> ureq::Request {
        let r = r.set("x-request-id", &crate::fehlerlog::neue_nummer());
        match self.token() {
            Some(t) => r.set("Authorization", &format!("Bearer {t}")),
            None => r,
        }
    }
    fn auswerten(&self, methode: &str, seit: Instant, r: Result<ureq::Response, ureq::Error>, pfad: &str) -> Result<Value, Fehler> {
        let login_route = pfad.starts_with("/api/login") || pfad.starts_with("/api/entsperren");
        let ergebnis = match r {
            Ok(a) => a.into_json().map_err(|e| Fehler::Text(crate::sprache::t(&format!("Antwort nicht lesbar: {e}")))),
            Err(ureq::Error::Status(code, a)) => Err(fehler_aus(code, a, login_route)),
            Err(e) => Err(Fehler::Text(crate::sprache::t(&format!("Server nicht erreichbar: {e}")))),
        };
        protokolliert(methode, pfad, seit, ergebnis)
    }
    pub fn get(&self, pfad: &str) -> Result<Value, Fehler> {
        self.auswerten("GET", Instant::now(), self.mit_token(self.agent.get(&self.url(pfad))).call(), pfad)
    }
    pub fn post(&self, pfad: &str, body: &Value) -> Result<Value, Fehler> {
        self.auswerten("POST", Instant::now(), self.mit_token(self.agent.post(&self.url(pfad))).send_json(body.clone()), pfad)
    }
    /// Eine Datei vom Server in eine lokale Datei laden (streamt, nichts landet im Arbeitsspeicher). Gibt die Größe zurück.
    pub fn herunterladen(&self, pfad: &str, ziel: &std::path::Path) -> Result<u64, Fehler> {
        protokolliert("GET", pfad, Instant::now(), self.laden(pfad, ziel))
    }
    fn laden(&self, pfad: &str, ziel: &std::path::Path) -> Result<u64, Fehler> {
        let antwort = match self.mit_token(self.agent.get(&self.url(pfad))).call() {
            Ok(a) => a,
            Err(ureq::Error::Status(code, a)) => return Err(fehler_aus(code, a, false)),
            Err(e) => return Err(Fehler::Text(crate::sprache::t(&format!("Server nicht erreichbar: {e}")))),
        };
        let mut datei = std::fs::File::create(ziel).map_err(|e| Fehler::Text(crate::sprache::t(&format!("Datei nicht anlegbar: {e}"))))?;
        std::io::copy(&mut antwort.into_reader(), &mut datei).map_err(|e| Fehler::Text(crate::sprache::t(&format!("Download abgebrochen: {e}"))))
    }

    /// Eine lokale Datei an den Server schicken (POST mit dem Dateiinhalt als Rumpf).
    pub fn hochladen(&self, pfad: &str, datei: &std::path::Path) -> Result<Value, Fehler> {
        let f = std::fs::File::open(datei).map_err(|e| Fehler::Text(crate::sprache::t(&format!("Datei nicht lesbar: {e}"))))?;
        let laenge = f.metadata().map(|m| m.len()).unwrap_or(0);
        let seit = Instant::now();
        let r = self.mit_token(self.agent.post(&self.url(pfad))).set("content-type", "application/octet-stream").set("content-length", &laenge.to_string()).send(f);
        self.auswerten("POST", seit, r, pfad)
    }

    /// Converter: Datei hinschicken und warten, bis der Server fertig ist (kann Minuten dauern).
    fn umwandeln_senden(&self, pfad: &str, datei: &std::path::Path) -> Result<ureq::Response, Fehler> {
        let f = std::fs::File::open(datei).map_err(|e| Fehler::Text(crate::sprache::t(&format!("Datei nicht lesbar: {e}"))))?;
        let laenge = f.metadata().map(|m| m.len()).unwrap_or(0);
        let seit = Instant::now();
        let r = self.mit_token(agent(Some(Duration::from_secs(660))).post(&self.url(pfad))).set("content-type", "application/octet-stream").set("content-length", &laenge.to_string()).send(f);
        protokolliert("POST", pfad, seit, match r {
            Ok(a) => Ok(a),
            Err(ureq::Error::Status(code, a)) => Err(fehler_aus(code, a, false)),
            Err(e) => Err(Fehler::Text(crate::sprache::t(&format!("Server nicht erreichbar: {e}")))),
        })
    }
    pub fn umwandeln_json(&self, pfad: &str, datei: &std::path::Path) -> Result<Value, Fehler> {
        self.umwandeln_senden(pfad, datei)?.into_json().map_err(|e| Fehler::Text(crate::sprache::t(&format!("Antwort nicht lesbar: {e}"))))
    }
    pub fn umwandeln_datei(&self, pfad: &str, datei: &std::path::Path, ziel: &std::path::Path) -> Result<(), Fehler> {
        let antwort = self.umwandeln_senden(pfad, datei)?;
        let mut aus = std::fs::File::create(ziel).map_err(|e| Fehler::Text(crate::sprache::t(&format!("Datei nicht anlegbar: {e}"))))?;
        std::io::copy(&mut antwort.into_reader(), &mut aus).map(|_| ()).map_err(|e| Fehler::Text(crate::sprache::t(&format!("Download abgebrochen: {e}"))))
    }

    /// Große Datei (Login-Chat, bis 50 GB): meldet den Fortschritt (gesendet, gesamt) und wartet lange auf die Antwort,
    /// weil der Server erst antwortet, wenn alles im Speicher ist. `gast` ist leer, wenn der Besitzer hochlädt.
    pub fn hochladen_gross(&self, pfad: &str, datei: &std::path::Path, gast: &str, fortschritt: impl FnMut(u64, u64)) -> Result<Value, Fehler> {
        let f = std::fs::File::open(datei).map_err(|e| Fehler::Text(crate::sprache::t(&format!("Datei nicht lesbar: {e}"))))?;
        let alles = f.metadata().map(|m| m.len()).unwrap_or(0);
        let leser = Zaehlend { innen: f, fertig: 0, alles, bei: fortschritt };
        let seit = Instant::now();
        let r = self.mit_token(agent(Some(Duration::from_secs(3600))).post(&self.url(pfad))).set("x-gast", gast).set("content-type", "application/octet-stream").set("content-length", &alles.to_string()).send(leser);
        self.auswerten("POST", seit, r, pfad)
    }

    /// Gäste-Chat auf dem Anmeldebildschirm (Api ohne App-Token). Fehler: (Statuscode, Text), 0 = nicht erreichbar.
    pub fn gast(&self, pfad: &str, gast: &str, body: Option<&Value>) -> Result<Value, (u16, String)> {
        let url = self.url(pfad);
        let r = match body {
            Some(b) => self.agent.post(&url).set("x-gast", gast).send_json(b.clone()),
            None => self.agent.get(&url).set("x-gast", gast).call(),
        };
        match r {
            Ok(a) => a.into_json().map_err(|e| (0, crate::sprache::t(&format!("Antwort nicht lesbar: {e}")))),
            Err(ureq::Error::Status(code, a)) => Err((code, fehler_aus(code, a, true).to_string())),
            Err(e) => Err((0, crate::sprache::t(&format!("Server nicht erreichbar: {e}")))),
        }
    }
    pub fn gast_herunterladen(&self, pfad: &str, gast: &str, ziel: &std::path::Path) -> Result<u64, Fehler> {
        let antwort = match self.agent.get(&self.url(pfad)).set("x-gast", gast).call() {
            Ok(a) => a,
            Err(ureq::Error::Status(code, a)) => return Err(fehler_aus(code, a, true)),
            Err(e) => return Err(Fehler::Text(crate::sprache::t(&format!("Server nicht erreichbar: {e}")))),
        };
        let mut datei = std::fs::File::create(ziel).map_err(|e| Fehler::Text(crate::sprache::t(&format!("Datei nicht anlegbar: {e}"))))?;
        std::io::copy(&mut antwort.into_reader(), &mut datei).map_err(|e| Fehler::Text(crate::sprache::t(&format!("Download abgebrochen: {e}"))))
    }

    /// Eine Änderung am Datenbestand (wie die Web-App: POST /api/aktion). Gibt das Ergebnis des Servers zurück.
    pub fn aktion(&self, typ: &str, daten: Value) -> Result<Value, Fehler> {
        crate::fehlerlog::notieren("info", &format!("Aktion: {typ}"));
        let j = self.post("/api/aktion", &json!({ "typ": typ, "daten": daten, "wer": "ich" }))?;
        Ok(j.get("ergebnis").cloned().unwrap_or(Value::Null))
    }
    /// Anmelden; gibt das Token der App-Sitzung zurück.
    /// Ergebnis: Token und, wenn angefragt und noch keine Brücke läuft, der Schlüssel für die PC-Brücke.
    pub fn login(&self, passwort: &str, code: &str, bruecke: bool) -> Result<(String, Option<String>), Fehler> {
        let name = format!("Windows-App ({})", std::env::var("COMPUTERNAME").unwrap_or_else(|_| "PC".into()));
        // „dauerhaft“: Wer sich in der App mit Passwort + 2FA anmeldet, soll Terminal & Co. nicht noch einmal entsperren müssen (der Server setzt das nur für App-Sitzungen)
        let j = self.post("/api/login", &json!({ "passwort": passwort, "code": code, "art": "app", "name": name, "dauerhaft": true, "bruecke": bruecke }))?;
        let schluessel = j.get("brueckeSchluessel").and_then(Value::as_str).map(str::to_string);
        j.get("token").and_then(Value::as_str).map(|t| (t.to_string(), schluessel)).ok_or_else(|| Fehler::Text(crate::sprache::t("Der Server hat kein Token geschickt")))
    }

    /// Live-Ereignisse. Läuft endlos in einem eigenen Thread und ruft `bei` mit (Ereignisname, JSON) auf.
    /// Reißt die Verbindung ab, meldet `getrennt(true)`; kommt sie wieder, `getrennt(false)`. Neuverbinden alle 3 s.
    pub fn ereignisse(&self, bei: impl Fn(&str, &str), getrennt: impl Fn(bool)) -> ! {
        // Der Server schickt keine Herzschläge: nach 90 s Stille verbinden wir einfach neu (kostet nichts, bei Stille ging nichts verloren).
        let sse = agent(Some(Duration::from_secs(90)));
        loop {
            let r = self.mit_token(sse.get(&self.url("/api/events"))).call();
            match r {
                Ok(antwort) => {
                    getrennt(false);
                    let mut name = String::new();
                    for zeile in BufReader::new(antwort.into_reader()).lines() {
                        let Ok(zeile) = zeile else { break };
                        if let Some(n) = zeile.strip_prefix("event:") {
                            name = n.trim().to_string();
                        } else if let Some(d) = zeile.strip_prefix("data:") {
                            bei(&name, d.trim());
                        }
                    }
                }
                Err(ureq::Error::Status(401, _)) => { bei("abgemeldet", ""); std::thread::sleep(Duration::from_secs(30)); }
                Err(_) => getrennt(true),
            }
            std::thread::sleep(Duration::from_secs(3));
        }
    }
}

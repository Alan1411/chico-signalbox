// Die Daten der Chico Signalbox, wie der Server sie als JSON liefert (siehe CLAUDE.md, Abschnitt 4).
// Alles hat Standardwerte und unbekannte Felder werden ignoriert: ein neues Feld auf dem Server bricht die App nicht.
use serde::Deserialize;
use serde_json::Value;
use std::collections::HashMap;

#[derive(Deserialize, Default, Clone, Debug)]
#[serde(default)]
pub struct Aufgabe {
    pub id: String,
    pub text: String,
    pub fertig: bool,
    pub erledigt: Option<String>,
    pub faellig: Option<String>,
    pub wer: Option<String>,
    pub erstellt: String,
}

#[derive(Deserialize, Default, Clone, Debug)]
#[serde(default)]
pub struct Projekt {
    pub id: String,
    pub name: String,
    pub beschreibung: String,
    pub status: String,
    pub prioritaet: String,
    pub fortschritt: f64,
    pub naechster: String,
    pub tags: Vec<String>,
    pub ordner: Option<String>,
    pub obsidian: Option<String>,
    /// Drive-Ordner mit den Dateien zum Herunterladen (Reiter „Dateien“)
    #[serde(default)]
    pub dateien: Option<String>,
    pub archiviert: bool,
    pub erstellt: String,
    pub aktualisiert: String,
    pub notizen: String,
    pub aufgaben: Vec<Aufgabe>,
    /// Token-Checks nach Änderungen (`kz tokencheck`): Tokens, API-Kosten nach Listenpreis, Abo-Limits in %
    pub tokenchecks: Vec<Tokencheck>,
}

#[derive(Deserialize, Default, Clone, Debug)]
#[serde(default)]
pub struct Tokencheck {
    pub id: String,
    pub zeit: String,
    pub text: String,
    pub tokens: f64,
    #[serde(rename = "plusTokens")]
    pub plus_tokens: f64,
    pub usd: f64,
    #[serde(rename = "plusUsd")]
    pub plus_usd: f64,
    pub limit5h: Option<f64>,
    pub plus5h: Option<f64>,
    pub reset5h: Option<String>,
    #[serde(rename = "limitWoche")]
    pub limit_woche: Option<f64>,
    #[serde(rename = "plusWoche")]
    pub plus_woche: Option<f64>,
    #[serde(rename = "resetWoche")]
    pub reset_woche: Option<String>,
}

#[derive(Deserialize, Default, Clone, Debug)]
#[serde(default)]
pub struct EingangEintrag {
    pub id: String,
    pub text: String,
    pub erstellt: String,
    pub wer: String,
    pub art: String,
    pub wichtigkeit: String,
    pub projekt: Option<String>,
    pub status: String,
    pub anhaenge: Vec<String>,
    pub ergebnis: Option<String>,
    #[serde(rename = "ergebnisProjekt")]
    pub ergebnis_projekt: Option<String>,
    pub bearbeitet: Option<String>,
}

#[derive(Deserialize, Default, Clone, Debug)]
#[serde(default)]
pub struct AblageEintrag {
    pub id: String,
    pub titel: String,
    pub art: String,
    pub inhalt: String,
    pub sprache: Option<String>,
    pub ordner: Option<String>,
    pub tags: Vec<String>,
    pub erstellt: String,
    pub aktualisiert: String,
}

#[derive(Deserialize, Default, Clone, Debug)]
#[serde(default)]
pub struct Ablage {
    pub ordner: Vec<String>,
    pub eintraege: Vec<AblageEintrag>,
}

#[derive(Deserialize, Default, Clone, Debug)]
#[serde(default)]
pub struct ZwischenEintrag {
    pub id: String,
    pub art: String,
    pub inhalt: String,
    pub bild: Option<String>,
    pub app: Option<String>,
    pub erstellt: String,
    pub zuletzt: String,
    pub anzahl: u32,
    pub gepinnt: bool,
}

#[derive(Deserialize, Default, Clone, Debug)]
#[serde(default)]
pub struct VerlaufEintrag {
    pub id: String,
    pub zeit: String,
    pub wer: String,
    pub text: String,
    pub projekt: Option<String>,
    pub art: String,
    pub daten: Value,
}

#[derive(Deserialize, Default, Clone, Debug)]
#[serde(default)]
pub struct Meldung {
    pub id: String,
    pub titel: String,
    pub text: String,
    pub zeit: String,
}

/// Alles, was die App vom Server weiß. Wird von Hintergrund-Threads gefüllt und von der Oberfläche nur gelesen.
#[derive(Default)]
pub struct Daten {
    /// Eingeschaltete Module (config.json des Servers); fehlt ein Eintrag, ist das Modul an
    pub module: serde_json::Value,
    pub geladen: bool,
    pub offline: bool,
    pub fehler: HashMap<String, String>,
    pub projekte: Vec<Projekt>,
    pub eingang: Vec<EingangEintrag>,
    pub ablage: Ablage,
    pub zwischenablage: Vec<ZwischenEintrag>,
    pub verlauf: Vec<VerlaufEintrag>,
    pub meldungen: Vec<Meldung>,
    pub bewerbungen: Vec<Value>,
    /// Reiter der Bewerbungen-Seite: [{ id, name }]
    pub bewerbungen_reiter: Vec<Value>,
    pub fristen: Vec<Value>,
    /// Hello-Claude-Chats (seiten/chats.rs)
    pub chats: Vec<Value>,
    pub einstellungen: Value,
    pub tokens: Option<Value>,
    pub bruecke: Option<Value>,
    pub laeufe: Option<Value>,
}

fn liste<T: for<'a> Deserialize<'a>>(v: &Value, schluessel: &str) -> Vec<T> {
    v.get(schluessel)
        .and_then(|x| serde_json::from_value(x.clone()).ok())
        .unwrap_or_default()
}

impl Daten {
    /// Eine Datei (projekte, eingang, …) aus der Antwort von /api/daten/<name> übernehmen.
    /// Der Server liefert { daten, fehler }: bei einer kaputten Datei steht ein Text in `fehler`.
    pub fn uebernehmen(&mut self, name: &str, antwort: &Value) {
        let d = antwort.get("daten").unwrap_or(&Value::Null);
        match antwort.get("fehler").and_then(Value::as_str) {
            Some(f) => { self.fehler.insert(name.to_string(), f.to_string()); }
            None => { self.fehler.remove(name); }
        }
        match name {
            "projekte" => self.projekte = liste(d, "projekte"),
            "eingang" => self.eingang = liste(d, "eintraege"),
            "ablage" => self.ablage = serde_json::from_value(d.clone()).unwrap_or_default(),
            "zwischenablage" => self.zwischenablage = liste(d, "eintraege"),
            "verlauf" => self.verlauf = liste(d, "eintraege"),
            "meldungen" => self.meldungen = liste(d, "eintraege"),
            "bewerbungen" => {
                self.bewerbungen = liste(d, "eintraege");
                self.bewerbungen_reiter = liste(d, "reiter");
            }
            "fristen" => self.fristen = liste(d, "eintraege"),
            "chats" => self.chats = liste(d, "eintraege"),
            "einstellungen" => self.einstellungen = d.clone(),
            _ => {}
        }
    }

    /// Letzte Aktivität je Projekt: der neueste Verlaufseintrag oder „aktualisiert“ (wie `aktivitaeten` in projekte.js)
    pub fn aktivitaeten(&self) -> HashMap<String, String> {
        let mut m: HashMap<String, String> = HashMap::new();
        let mut merke = |id: &str, zeit: &str| {
            let e = m.entry(id.to_string()).or_default();
            if zeit > e.as_str() { *e = zeit.to_string(); }
        };
        for v in &self.verlauf {
            if let Some(p) = &v.projekt { merke(p, &v.zeit); }
        }
        for p in &self.projekte {
            merke(&p.id, &p.aktualisiert);
        }
        m
    }

    pub fn projekt(&self, id: &str) -> Option<&Projekt> {
        self.projekte.iter().find(|p| p.id == id)
    }
    pub fn aktive_projekte(&self) -> impl Iterator<Item = &Projekt> {
        self.projekte.iter().filter(|p| !p.archiviert)
    }
    pub fn offene_aufgaben(&self) -> usize {
        self.aktive_projekte().map(|p| p.aufgaben.iter().filter(|a| !a.fertig).count()).sum()
    }
    pub fn neu_im_eingang(&self) -> usize {
        self.eingang.iter().filter(|e| e.status == "neu").count()
    }
}

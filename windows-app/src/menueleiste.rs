// macOS: Symbol oben in der Menüleiste. Gezeichnet wird es von einem kleinen Programm im App-Bündel
// (mac/menue.swift); hier geht nur der Stand hin und die angeklickten Befehle kommen zurück.
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::Receiver;

pub struct Menueleiste {
    _programm: Child,
    eingabe: ChildStdin,
    befehle: Receiver<String>,
    zuletzt: String,
}

pub fn bauen(ctx: &eframe::egui::Context) -> Option<Menueleiste> {
    let programm = std::env::current_exe().ok()?.with_file_name("signalbox-menu");
    let mut kind = Command::new(programm).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().ok()?;
    let (eingabe, ausgabe) = (kind.stdin.take()?, kind.stdout.take()?);
    let (tx, befehle) = std::sync::mpsc::channel();
    let wecker = ctx.clone();
    std::thread::spawn(move || {
        for zeile in BufReader::new(ausgabe).lines().map_while(Result::ok) {
            if tx.send(zeile).is_err() { break; }
            wecker.request_repaint();
        }
    });
    Some(Menueleiste { _programm: kind, eingabe, befehle, zuletzt: String::new() })
}

impl Menueleiste {
    /// Stand hinschicken (nur wenn er sich geändert hat)
    pub fn senden(&mut self, stand: &serde_json::Value) {
        let text = stand.to_string();
        if text != self.zuletzt && writeln!(self.eingabe, "{text}").is_ok() { self.zuletzt = text; }
    }
    pub fn abholen(&self) -> Vec<String> {
        self.befehle.try_iter().collect()
    }
}

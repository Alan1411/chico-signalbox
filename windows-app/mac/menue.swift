// Das Symbol oben in der Mac-Menüleiste mit seinem Aufklappfenster. Eigenes kleines Programm im App-Bündel,
// weil macOS so ein Fenster (durchsichtig, Schalter, Symbole) von Haus aus zeichnet. Die App schickt je Zeile
// ihren Stand als JSON an stdin und liest je Zeile einen Befehl von stdout. Endet die App, endet auch dieses Programm.
import AppKit
import SwiftUI

struct Stand: Decodable {
    var angemeldet = false
    var status = ""
    var offen = 0
    var eingang = 0
    var projekte = 0
    var bruecke = false
    var version = ""
    var durchsicht = 0.0
    var theme = "dunkel"
    var akzent = "orange"
    var texte: [String: String] = [:]
}

final class Modell: ObservableObject {
    @Published var stand = Stand()
    var schliessen: () -> Void = {}
    func t(_ s: String) -> String { stand.texte[s] ?? s }
    func befehl(_ s: String, zu: Bool = true) {
        print(s)
        fflush(stdout)
        if zu {
            schliessen()
            // das Fenster der App nach vorn holen
            NSRunningApplication(processIdentifier: getppid())?.activate(options: [.activateIgnoringOtherApps])
        }
    }
}

let akzente: [(String, Color)] = [
    ("orange", Color(red: 1.0, green: 0.29, blue: 0.11)), ("blau", Color(red: 0.30, green: 0.62, blue: 1.0)),
    ("gruen", Color(red: 0.20, green: 0.82, blue: 0.50)), ("violett", Color(red: 0.66, green: 0.55, blue: 1.0)),
    ("pink", Color(red: 1.0, green: 0.37, blue: 0.64)),
]
let schemen = [("dunkel", "Dunkel"), ("schwarz", "Schwarz"), ("hell", "Hell"), ("weiss", "Weiß")]

/// Eine Zeile wie im Mac-Menü: Symbol, Text, rechts ein Wert oder Tastenkürzel, beim Zeigen hinterlegt.
struct Zeile: View {
    var symbol: String? = nil
    var text: String
    var wert = ""
    var aktion: () -> Void
    @State private var drueber = false
    var body: some View {
        Button(action: aktion) {
            HStack(spacing: 8) {
                if let s = symbol { Image(systemName: s).frame(width: 18).foregroundColor(drueber ? .white : .secondary) }
                Text(text)
                Spacer()
                Text(wert).foregroundColor(drueber ? .white : .secondary)
            }
            .padding(.horizontal, 8)
            .frame(height: 24)
            .foregroundColor(drueber ? .white : .primary)
            .background(RoundedRectangle(cornerRadius: 5).fill(drueber ? Color.accentColor : Color.clear))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { drueber = $0 }
    }
}

struct Ansicht: View {
    @ObservedObject var m: Modell
    let logo: NSImage?
    @State private var durchsicht: Double? = nil
    var body: some View {
        let s = m.stand
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 10) {
                if let l = logo { Image(nsImage: l).resizable().frame(width: 36, height: 36) }
                VStack(alignment: .leading, spacing: 2) {
                    Text("Chico Signalbox").font(.headline)
                    Text(s.status).font(.caption).foregroundColor(.secondary)
                }
                Spacer()
                Circle().fill(s.angemeldet ? Color.green : Color.orange).frame(width: 8, height: 8)
            }
            .padding(.horizontal, 8).padding(.bottom, 4)
            Divider()
            if s.angemeldet {
                Zeile(symbol: "checklist", text: m.t("Offene Aufgaben"), wert: "\(s.offen)") { m.befehl("seite 1") }
                Zeile(symbol: "tray", text: m.t("Neu im Eingang"), wert: "\(s.eingang)") { m.befehl("seite 3") }
                Zeile(symbol: "folder", text: m.t("Laufende Projekte"), wert: "\(s.projekte)") { m.befehl("seite 2") }
                Zeile(symbol: "desktopcomputer", text: m.t("PC-Brücke"), wert: m.t(s.bruecke ? "verbunden" : "aus")) { m.befehl("einstellungen") }
                Divider()
                HStack {
                    Image(systemName: "circle.lefthalf.filled").frame(width: 18).foregroundColor(.secondary)
                    Text(m.t("Durchsicht"))
                    Slider(value: Binding(get: { durchsicht ?? s.durchsicht }, set: { durchsicht = $0 }), in: 0...70) { zieht in
                        if !zieht, let d = durchsicht { m.befehl("durchsicht \(Int((d / 5).rounded()) * 5)", zu: false) }
                    }
                    Text("\(Int(durchsicht ?? s.durchsicht)) %").monospacedDigit().foregroundColor(.secondary).frame(width: 40, alignment: .trailing)
                }
                .padding(.horizontal, 8).frame(height: 26)
                Picker("", selection: Binding(get: { s.theme }, set: { m.stand.theme = $0; m.befehl("theme \($0)", zu: false) })) {
                    ForEach(schemen, id: \.0) { Text(m.t($0.1)).tag($0.0) }
                }
                .pickerStyle(.segmented).labelsHidden().padding(.horizontal, 8).padding(.vertical, 3)
                HStack(spacing: 10) {
                    Image(systemName: "paintpalette").frame(width: 18).foregroundColor(.secondary)
                    Text(m.t("Signalfarbe"))
                    Spacer()
                    ForEach(akzente, id: \.0) { a in
                        Button { m.stand.akzent = a.0; m.befehl("akzent \(a.0)", zu: false) } label: {
                            Circle().fill(a.1).frame(width: 16, height: 16)
                                .overlay(Circle().stroke(Color.primary, lineWidth: s.akzent == a.0 ? 2 : 0).padding(-3))
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 8).frame(height: 28)
                Divider()
            }
            Zeile(text: m.t("Signalbox öffnen"), wert: "⌘O") { m.befehl("oeffnen") }.keyboardShortcut("o")
            if s.angemeldet {
                Zeile(text: m.t("Neues Projekt"), wert: "⌘N") { m.befehl("neu") }.keyboardShortcut("n")
                Zeile(text: m.t("Einstellungen"), wert: "⌘,") { m.befehl("einstellungen") }.keyboardShortcut(",")
            }
            Zeile(text: m.t("Nach Update suchen"), wert: "⌘U") { m.befehl("update") }.keyboardShortcut("u")
            Divider()
            Zeile(text: m.t("Beenden"), wert: "⌘Q") { m.befehl("beenden") }.keyboardShortcut("q")
            Text("Version \(s.version)").font(.caption2).foregroundColor(.secondary).frame(maxWidth: .infinity).padding(.top, 2)
        }
        .font(.system(size: 13))
        .padding(8)
        .frame(width: 300)
    }
}

/// Das Logo als Vorlage für die Menüleiste: abgerundetes Quadrat mit dem gepunkteten S ausgestanzt (macOS färbt es selbst).
func leistenSymbol() -> NSImage {
    let bild = NSImage(size: NSSize(width: 18, height: 18), flipped: true) { r in
        NSColor.black.setFill()
        NSBezierPath(roundedRect: r.insetBy(dx: 1, dy: 1), xRadius: 4, yRadius: 4).fill()
        NSGraphicsContext.current?.compositingOperation = .destinationOut
        for (y, reihe) in [" ### ", "#   #", "#    ", " ### ", "    #", "#   #", " ### "].enumerated() {
            for (x, z) in reihe.enumerated() where z == "#" {
                NSBezierPath(ovalIn: NSRect(x: 4.1 + Double(x) * 2.0, y: 2.1 + Double(y) * 2.0, width: 1.9, height: 1.9)).fill()
            }
        }
        return true
    }
    bild.isTemplate = true
    return bild
}

final class Delegierter: NSObject, NSApplicationDelegate {
    let modell = Modell()
    let popover = NSPopover()
    var symbol: NSStatusItem!

    func applicationDidFinishLaunching(_ n: Notification) {
        symbol = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        symbol.button?.image = leistenSymbol()
        symbol.button?.toolTip = "Chico Signalbox"
        symbol.button?.target = self
        symbol.button?.action = #selector(umschalten)
        let logo = Bundle.main.url(forResource: "icon", withExtension: "icns").flatMap { NSImage(contentsOf: $0) }
        popover.behavior = .transient
        popover.contentViewController = NSHostingController(rootView: Ansicht(m: modell, logo: logo))
        modell.schliessen = { [weak self] in self?.popover.performClose(nil) }

        DispatchQueue.global().async {
            while let zeile = readLine() {
                guard let stand = try? JSONDecoder().decode(Stand.self, from: Data(zeile.utf8)) else { continue }
                DispatchQueue.main.async { self.modell.stand = stand }
            }
            DispatchQueue.main.async { NSApp.terminate(nil) } // die App ist zu
        }
        // nur zum Testen (Bildschirmfoto): gleich aufklappen
        if CommandLine.arguments.contains("--zeigen") {
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.umschalten() }
        }
    }

    @objc func umschalten() {
        guard let knopf = symbol.button else { return }
        if popover.isShown { popover.performClose(nil); return }
        NSApp.activate(ignoringOtherApps: true)
        popover.show(relativeTo: knopf.bounds, of: knopf, preferredEdge: .minY)
        popover.contentViewController?.view.window?.makeKey()
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let delegierter = Delegierter()
app.delegate = delegierter
app.run()

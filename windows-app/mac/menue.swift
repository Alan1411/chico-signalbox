// Das Symbol oben in der Mac-Menüleiste mit seinem Aufklappfenster. Eigenes kleines Programm im App-Bündel,
// weil macOS so ein Fenster (durchsichtig, Schalter, Symbole) von Haus aus zeichnet. Die App schickt je Zeile
// ihren Stand als JSON an stdin und liest je Zeile einen Befehl von stdout. Endet die App, endet auch dieses Programm.
import AppKit
import Combine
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
    var groesse: (CGSize) -> Void = { _ in }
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

/// Eine Zeile wie im Mac-Menü: Symbol links, Text, rechts Wert, Kürzel oder Schalter.
struct Reihe<Rechts: View>: View {
    var symbol: String? = nil
    var text: String
    @ViewBuilder var rechts: () -> Rechts
    var body: some View {
        HStack(spacing: 8) {
            if let s = symbol { Image(systemName: s).frame(width: 18).foregroundColor(.secondary) }
            Text(text)
            Spacer(minLength: 12)
            rechts()
        }
        .padding(.horizontal, 8)
        .frame(height: 26)
    }
}

/// Anklickbare Zeile, beim Zeigen hinterlegt.
struct Zeile: View {
    var symbol: String? = nil
    var text: String
    var wert = ""
    var aktion: () -> Void
    @State private var drueber = false
    var body: some View {
        Button(action: aktion) {
            Reihe(symbol: symbol, text: text) { Text(wert).monospacedDigit().foregroundColor(.secondary) }
                .background(RoundedRectangle(cornerRadius: 6).fill(Color.primary.opacity(drueber ? 0.12 : 0)))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { drueber = $0 }
    }
}

struct Trenner: View {
    var body: some View { Divider().padding(.horizontal, 8).padding(.vertical, 4) }
}

private struct Groesse: PreferenceKey {
    static var defaultValue = CGSize.zero
    static func reduce(value: inout CGSize, nextValue: () -> CGSize) { value = nextValue() }
}

struct Ansicht: View {
    @ObservedObject var m: Modell
    let logo: NSImage?
    @State private var regler: Double? = nil
    @AppStorage("durchsichtZuletzt") private var zuletzt = 45.0

    var dunkel: Bool { m.stand.theme == "dunkel" || m.stand.theme == "schwarz" }
    var signal: Color { akzente.first { $0.0 == m.stand.akzent }?.1 ?? akzente[0].1 }

    func durchsichtSetzen(_ d: Double) {
        let wert = (d / 5).rounded() * 5
        if wert > 0 { zuletzt = wert }
        regler = nil
        m.stand.durchsicht = wert
        m.befehl("durchsicht \(Int(wert))", zu: false)
    }

    var schalterDurchsicht: Binding<Bool> {
        Binding(get: { m.stand.durchsicht > 0 }, set: { durchsichtSetzen($0 ? zuletzt : 0) })
    }
    var schalterDunkel: Binding<Bool> {
        Binding(get: { dunkel }, set: { an in
            // Schwarz gehört zu Weiß, Dunkel zu Hell
            let kraeftig = m.stand.theme == "schwarz" || m.stand.theme == "weiss"
            let neu = an ? (kraeftig ? "schwarz" : "dunkel") : (kraeftig ? "weiss" : "hell")
            m.stand.theme = neu
            m.befehl("theme \(neu)", zu: false)
        })
    }

    var body: some View {
        let s = m.stand
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                if let l = logo { Image(nsImage: l).resizable().interpolation(.high).frame(width: 38, height: 38) }
                VStack(alignment: .leading, spacing: 2) {
                    Text("Chico Signalbox").font(.system(size: 13, weight: .semibold))
                    HStack(spacing: 5) {
                        Circle().fill(s.angemeldet ? Color.green : Color.orange).frame(width: 7, height: 7)
                        Text(s.status).font(.system(size: 11)).foregroundColor(.secondary)
                    }
                }
                Spacer()
                Text("v\(s.version)").font(.system(size: 11)).foregroundColor(.secondary)
            }
            .padding(.horizontal, 8).padding(.top, 4).padding(.bottom, 4)
            Trenner()
            if s.angemeldet {
                Zeile(symbol: "checklist", text: m.t("Offene Aufgaben"), wert: "\(s.offen)") { m.befehl("seite 1") }
                Zeile(symbol: "tray", text: m.t("Neu im Eingang"), wert: "\(s.eingang)") { m.befehl("seite 3") }
                Zeile(symbol: "folder", text: m.t("Laufende Projekte"), wert: "\(s.projekte)") { m.befehl("seite 2") }
                Zeile(symbol: "desktopcomputer", text: m.t("PC-Brücke"), wert: m.t(s.bruecke ? "verbunden" : "aus")) { m.befehl("einstellungen") }
                Trenner()
                Reihe(symbol: "square.on.square.dashed", text: m.t("Durchsichtig")) {
                    Toggle("", isOn: schalterDurchsicht).toggleStyle(.switch).controlSize(.mini).labelsHidden().tint(signal)
                }
                if s.durchsicht > 0 {
                    HStack(spacing: 8) {
                        Slider(value: Binding(get: { regler ?? s.durchsicht }, set: { regler = $0 }), in: 5...70) { zieht in
                            if !zieht, let d = regler { durchsichtSetzen(d) }
                        }
                        .controlSize(.small).tint(signal)
                        Text("\(Int(regler ?? s.durchsicht)) %").font(.system(size: 11)).monospacedDigit().foregroundColor(.secondary).frame(width: 36, alignment: .trailing)
                    }
                    .padding(.leading, 34).padding(.trailing, 8).frame(height: 22)
                }
                Reihe(symbol: "moon", text: m.t("Dunkles Design")) {
                    Toggle("", isOn: schalterDunkel).toggleStyle(.switch).controlSize(.mini).labelsHidden().tint(signal)
                }
                Reihe(symbol: "paintpalette", text: m.t("Signalfarbe")) {
                    HStack(spacing: 8) {
                        ForEach(akzente, id: \.0) { a in
                            Button { m.stand.akzent = a.0; m.befehl("akzent \(a.0)", zu: false) } label: {
                                Circle().fill(a.1).frame(width: 13, height: 13)
                                    .overlay(Circle().stroke(Color.primary.opacity(0.8), lineWidth: s.akzent == a.0 ? 1.5 : 0).padding(-3))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.trailing, 3)
                }
                Trenner()
            }
            Zeile(symbol: "macwindow", text: m.t("Signalbox öffnen"), wert: "⌘O") { m.befehl("oeffnen") }.keyboardShortcut("o")
            if s.angemeldet {
                Zeile(symbol: "plus", text: m.t("Neues Projekt"), wert: "⌘N") { m.befehl("neu") }.keyboardShortcut("n")
                Zeile(symbol: "gearshape", text: m.t("Einstellungen") + "…", wert: "⌘,") { m.befehl("einstellungen") }.keyboardShortcut(",")
            }
            Zeile(symbol: "arrow.triangle.2.circlepath", text: m.t("Nach Update suchen"), wert: "⌘U") { m.befehl("update") }.keyboardShortcut("u")
            Trenner()
            Zeile(symbol: "power", text: m.t("Beenden"), wert: "⌘Q") { m.befehl("beenden") }.keyboardShortcut("q")
        }
        .font(.system(size: 13))
        .padding(6)
        .frame(width: 290)
        .fixedSize()
        .background(GeometryReader { g in Color.clear.preference(key: Groesse.self, value: g.size) })
        .onPreferenceChange(Groesse.self) { m.groesse($0) }
    }
}

/// Das App-Logo (icon.icns aus assets/icon.png) klein für die Menüleiste.
func leistenSymbol(_ logo: NSImage?) -> NSImage {
    let bild = NSImage(size: NSSize(width: 18, height: 18), flipped: false) { r in
        logo?.draw(in: r)
        return true
    }
    bild.isTemplate = false
    return bild
}

/// Randloses Fenster wie bei den Menüs von macOS: durchsichtig, ohne Pfeil, holt die App nicht nach vorn.
final class Fenster: NSPanel {
    var zu: () -> Void = {}
    override var canBecomeKey: Bool { true }
    override func cancelOperation(_ sender: Any?) { zu() }
    override func resignKey() { super.resignKey(); verlassen() }
    var verlassen: () -> Void = {}
}

/// Abgerundete Maske, damit Weichzeichner und Schatten dieselben Ecken haben.
func eckenMaske(_ radius: CGFloat) -> NSImage {
    let kante = radius * 2 + 1
    let bild = NSImage(size: NSSize(width: kante, height: kante), flipped: false) { r in
        NSColor.black.setFill()
        NSBezierPath(roundedRect: r, xRadius: radius, yRadius: radius).fill()
        return true
    }
    bild.capInsets = NSEdgeInsets(top: radius, left: radius, bottom: radius, right: radius)
    bild.resizingMode = .stretch
    return bild
}

final class Delegierter: NSObject, NSApplicationDelegate {
    let modell = Modell()
    var symbol: NSStatusItem!
    var fenster: Fenster!
    var inhalt: NSHostingView<Ansicht>!
    var klickDaneben: Any?
    var beobachter: AnyCancellable?

    func applicationDidFinishLaunching(_ n: Notification) {
        let logo = Bundle.main.url(forResource: "icon", withExtension: "icns").flatMap { NSImage(contentsOf: $0) }
        symbol = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        symbol.button?.image = leistenSymbol(logo)
        symbol.button?.toolTip = "Chico Signalbox"
        symbol.button?.target = self
        symbol.button?.action = #selector(umschalten)

        fenster = Fenster(contentRect: NSRect(x: 0, y: 0, width: 290, height: 200), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        fenster.level = .popUpMenu
        fenster.isOpaque = false
        fenster.backgroundColor = .clear
        fenster.hasShadow = true
        fenster.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        fenster.zu = { [weak self] in self?.schliessen() }
        // beim Klick auf das eigene Symbol schließt `umschalten`, sonst ginge das Fenster gleich wieder auf
        fenster.verlassen = { [weak self] in if self?.zeigerAufSymbol() == false { self?.schliessen() } }
        let glas = NSVisualEffectView()
        glas.material = .menu
        glas.blendingMode = .behindWindow
        glas.state = .active
        glas.maskImage = eckenMaske(12)
        inhalt = NSHostingView(rootView: Ansicht(m: modell, logo: logo))
        inhalt.autoresizingMask = [.width, .height]
        glas.addSubview(inhalt)
        fenster.contentView = glas

        modell.schliessen = { [weak self] in self?.schliessen() }
        // hell/dunkel sofort übernehmen, auch wenn der Schalter hier im Fenster umgelegt wird
        beobachter = modell.$stand.sink { [weak self] s in self?.aussehen(s.theme) }
        modell.groesse = { [weak self] g in self?.anordnen(g) }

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

    /// Hell oder dunkel wie in der App eingestellt
    func aussehen(_ theme: String) {
        let dunkel = theme == "dunkel" || theme == "schwarz"
        fenster.appearance = NSAppearance(named: dunkel ? .darkAqua : .aqua)
    }

    /// Unter das Symbol setzen; die Oberkante bleibt, wenn sich die Höhe ändert
    func anordnen(_ g: CGSize) {
        guard g.width > 0, let knopf = symbol.button, let leiste = knopf.window else { return }
        let k = leiste.convertToScreen(knopf.convert(knopf.bounds, to: nil))
        let flaeche = (leiste.screen ?? NSScreen.main)?.visibleFrame ?? k
        let oben = min(k.minY, flaeche.maxY) - 5
        let x = max(flaeche.minX + 8, min(k.minX, flaeche.maxX - g.width - 8))
        fenster.setFrame(NSRect(x: x, y: oben - g.height, width: g.width, height: g.height), display: true)
        fenster.invalidateShadow()
    }

    func zeigerAufSymbol() -> Bool {
        guard let knopf = symbol.button, let leiste = knopf.window else { return false }
        return leiste.convertToScreen(knopf.convert(knopf.bounds, to: nil)).insetBy(dx: -2, dy: -4).contains(NSEvent.mouseLocation)
    }

    func schliessen() {
        guard fenster.isVisible else { return }
        fenster.orderOut(nil)
        symbol.button?.highlight(false)
        if let m = klickDaneben { NSEvent.removeMonitor(m); klickDaneben = nil }
    }

    @objc func umschalten() {
        if fenster.isVisible { schliessen(); return }
        inhalt.layoutSubtreeIfNeeded()
        anordnen(inhalt.fittingSize)
        fenster.makeKeyAndOrderFront(nil)
        klickDaneben = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown]) { [weak self] _ in
            // seit macOS 26 gehört die Menüleiste einem anderen Prozess: auch der Klick aufs eigene Symbol kommt hier an
            if self?.zeigerAufSymbol() == false { self?.schliessen() }
        }
        DispatchQueue.main.async { self.symbol.button?.highlight(true) }
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let delegierter = Delegierter()
app.delegate = delegierter
app.run()

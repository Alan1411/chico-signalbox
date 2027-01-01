// Kleine Diagramme, selbst gezeichnet (kein Diagramm-Paket): gestapelte Säulen, Balkenlisten, Heatmaps, Stufenlinien.
// Farben kommen von außen (theme::ki_farbe usw.), damit alles zur Abfahrtstafel passt.
use crate::theme;
use eframe::egui::{self, Align2, Color32, FontId, Pos2, Rect, Sense, Stroke, Ui, Vec2};

pub struct Serie {
    pub name: String,
    pub farbe: Color32,
    pub werte: Vec<f64>,
}

const ACHSE: f32 = 58.0;

fn mono(groesse: f32) -> FontId {
    FontId::new(groesse, theme::mono())
}

fn legende(ui: &mut Ui, serien: &[Serie]) {
    ui.horizontal_wrapped(|ui| {
        for s in serien {
            let (r, _) = ui.allocate_exact_size(Vec2::new(10.0, 14.0), Sense::hover());
            ui.painter().rect_filled(Rect::from_center_size(r.center(), Vec2::splat(9.0)), 99.0, s.farbe);
            ui.label(theme::klein(&s.name));
            ui.add_space(6.0);
        }
    });
}

/// Gestapelte Säulen: `labels[i]` ist die Säule i, `serien[k].werte[i]` ihr Anteil k.
pub fn saeulen(ui: &mut Ui, hoehe: f32, labels: &[String], serien: &[Serie], fmt: fn(f64) -> String) {
    let pal = theme::p();
    let n = labels.len().max(1);
    let summe = |i: usize| serien.iter().map(|s| s.werte.get(i).copied().unwrap_or(0.0)).sum::<f64>();
    let hoechst = (0..n).map(summe).fold(0.0_f64, f64::max).max(1.0);
    let (rect, antwort) = ui.allocate_exact_size(Vec2::new(ui.available_width(), hoehe + 24.0), Sense::hover());
    let plot = Rect::from_min_max(Pos2::new(rect.left() + ACHSE, rect.top() + 6.0), Pos2::new(rect.right() - 4.0, rect.top() + hoehe));
    let pt = ui.painter();
    for (anteil, text) in [(1.0, fmt(hoechst)), (0.5, fmt(hoechst / 2.0)), (0.0, "0".to_string())] {
        let y = plot.bottom() - plot.height() * anteil;
        pt.line_segment([Pos2::new(plot.left(), y), Pos2::new(plot.right(), y)], Stroke::new(1.0, if anteil == 0.0 { pal.border2 } else { pal.border }));
        pt.text(Pos2::new(plot.left() - 6.0, y), Align2::RIGHT_CENTER, text, mono(11.0), pal.text3);
    }
    let breite = plot.width() / n as f32;
    let balken = (breite * 0.72).clamp(2.0, 60.0);
    let schritt = ((n as f32 * 38.0) / plot.width()).ceil().max(1.0) as usize; // Beschriftung nicht überlappen lassen
    for i in 0..n {
        let x = plot.left() + i as f32 * breite + (breite - balken) / 2.0;
        let mut y = plot.bottom();
        let wuchs = theme::wachstum(ui, (i as f32 * 0.018).min(0.7), true); // Säulen flutschen gestaffelt von unten herauf
        for s in serien {
            let h = (s.werte.get(i).copied().unwrap_or(0.0) / hoechst) as f32 * (plot.height() - 4.0) * wuchs;
            if h > 0.4 {
                pt.rect_filled(Rect::from_min_size(Pos2::new(x, y - h), Vec2::new(balken, h)), 3.0, s.farbe);
                y -= h;
            }
        }
        if i % schritt == 0 {
            pt.text(Pos2::new(x + balken / 2.0, plot.bottom() + 13.0), Align2::CENTER_CENTER, &labels[i], mono(10.5), pal.text3);
        }
    }
    if let Some(p) = antwort.hover_pos().filter(|p| plot.contains(*p)) {
        let i = (((p.x - plot.left()) / breite) as usize).min(n - 1);
        let mut text = format!("{}  ·  {}", labels[i], fmt(summe(i)));
        for s in serien { if s.werte.get(i).copied().unwrap_or(0.0) > 0.0 { text += &format!("\n{}: {}", s.name, fmt(s.werte[i])); } }
        antwort.on_hover_text_at_pointer(text);
    }
    legende(ui, serien);
}

/// Waagerechte Balken: (Beschriftung, Wert, Farbe), der größte Wert füllt die Breite.
pub fn balken_liste(ui: &mut Ui, zeilen: &[(String, f64, Color32)], fmt: fn(f64) -> String) {
    let pal = theme::p();
    let hoechst = zeilen.iter().map(|z| z.1).fold(0.0_f64, f64::max).max(1.0);
    for (nr, (name, wert, farbe)) in zeilen.iter().enumerate() {
        let wuchs = theme::wachstum(ui, (nr as f32 * 0.04).min(0.6), true);
        let (rect, antwort) = ui.allocate_exact_size(Vec2::new(ui.available_width(), 22.0), Sense::hover());
        let pt = ui.painter();
        let label_b = (rect.width() * 0.38).clamp(110.0, 230.0);
        let wert_b = 74.0;
        let g = pt.layout_no_wrap(name.clone(), FontId::new(12.5, egui::FontFamily::Proportional), pal.text2);
        let clip = Rect::from_min_size(rect.min, Vec2::new(label_b - 8.0, rect.height()));
        pt.with_clip_rect(clip).galley(Pos2::new(rect.left(), rect.center().y - g.size().y / 2.0), g, pal.text2);
        let bar = Rect::from_min_max(Pos2::new(rect.left() + label_b, rect.top() + 4.0), Pos2::new(rect.right() - wert_b, rect.bottom() - 4.0));
        pt.rect_filled(bar, 99.0, theme::lampe_aus());
        pt.rect_filled(Rect::from_min_size(bar.min, Vec2::new(bar.width() * (*wert / hoechst) as f32 * wuchs, bar.height())), 99.0, *farbe);
        pt.text(Pos2::new(rect.right(), rect.center().y), Align2::RIGHT_CENTER, fmt(*wert), mono(12.0), pal.text);
        antwort.on_hover_text(name);
    }
}

/// Raster aus gleich großen Feldern (Wochentag × Stunde oder Wochen × Tage); Farbe nach Wert, Hover zeigt `hover(zeile, spalte, wert)`.
pub fn heatmap(ui: &mut Ui, zeilen: &[Vec<f64>], zeilen_namen: &[String], spalten_namen: &[(usize, String)], farbe: Color32, hover: impl Fn(usize, usize, f64) -> String) {
    let pal = theme::p();
    let spalten = zeilen.iter().map(Vec::len).max().unwrap_or(0).max(1);
    let kopf = if spalten_namen.is_empty() { 0.0 } else { 14.0 };
    let namen_b = if zeilen_namen.is_empty() { 0.0 } else { 28.0 };
    let gap = 2.0;
    let zelle = ((ui.available_width() - namen_b - gap * spalten as f32) / spalten as f32).clamp(4.0, 22.0);
    let hoehe = kopf + zeilen.len() as f32 * (zelle + gap);
    let (rect, antwort) = ui.allocate_exact_size(Vec2::new(namen_b + spalten as f32 * (zelle + gap), hoehe), Sense::hover());
    let hoechst = zeilen.iter().flatten().copied().fold(0.0_f64, f64::max).max(f64::MIN_POSITIVE);
    let pt = ui.painter();
    for (c, name) in spalten_namen { pt.text(Pos2::new(rect.left() + namen_b + *c as f32 * (zelle + gap) + zelle / 2.0, rect.top() + 6.0), Align2::CENTER_CENTER, name, mono(10.0), pal.text3); }
    for (r, z) in zeilen.iter().enumerate() {
        let y = rect.top() + kopf + r as f32 * (zelle + gap);
        if let Some(n) = zeilen_namen.get(r) { pt.text(Pos2::new(rect.left(), y + zelle / 2.0), Align2::LEFT_CENTER, n, mono(10.5), pal.text3); }
        for (c, w) in z.iter().enumerate() {
            let x = rect.left() + namen_b + c as f32 * (zelle + gap);
            let f = if *w > 0.0 { pal.card2.lerp_to_gamma(farbe, (0.18 + 0.82 * (*w / hoechst).sqrt()) as f32) } else { pal.card2 };
            pt.rect_filled(Rect::from_min_size(Pos2::new(x, y), Vec2::splat(zelle)), zelle * 0.3, f);
        }
    }
    if let Some(p) = antwort.hover_pos() {
        let (c, r) = (((p.x - rect.left() - namen_b) / (zelle + gap)).floor(), ((p.y - rect.top() - kopf) / (zelle + gap)).floor());
        if c >= 0.0 && r >= 0.0 {
            if let Some(w) = zeilen.get(r as usize).and_then(|z| z.get(c as usize)) { antwort.on_hover_text_at_pointer(hover(r as usize, c as usize, *w)); }
        }
    }
}

/// Stufenlinien (Fortschritt über die Zeit): jede Reihe = (Name, Farbe, Punkte (x, y)), y von 0 bis `y_max`.
pub fn linien(ui: &mut Ui, hoehe: f32, reihen: &[(String, Color32, Vec<(f64, f64)>)], y_max: f64, x_text: impl Fn(f64) -> String, y_text: fn(f64) -> String) {
    let pal = theme::p();
    let (x0, x1) = reihen.iter().flat_map(|r| r.2.iter().map(|p| p.0)).fold((f64::MAX, f64::MIN), |(a, b), x| (a.min(x), b.max(x)));
    let spanne = (x1 - x0).max(1.0);
    let (rect, _) = ui.allocate_exact_size(Vec2::new(ui.available_width(), hoehe + 22.0), Sense::hover());
    let plot = Rect::from_min_max(Pos2::new(rect.left() + ACHSE, rect.top() + 6.0), Pos2::new(rect.right() - 6.0, rect.top() + hoehe));
    let pt = ui.painter();
    for a in [0.0, 0.5, 1.0] {
        let y = plot.bottom() - plot.height() * a;
        pt.line_segment([Pos2::new(plot.left(), y), Pos2::new(plot.right(), y)], Stroke::new(1.0, pal.border));
        pt.text(Pos2::new(plot.left() - 6.0, y), Align2::RIGHT_CENTER, y_text(y_max * a as f64), mono(11.0), pal.text3);
    }
    for i in 0..=4 {
        let x = x0 + spanne * i as f64 / 4.0;
        pt.text(Pos2::new(plot.left() + plot.width() * i as f32 / 4.0, plot.bottom() + 13.0), Align2::CENTER_CENTER, x_text(x), mono(10.5), pal.text3);
    }
    for (_, farbe, punkte) in reihen {
        let um = |p: &(f64, f64)| Pos2::new(plot.left() + plot.width() * ((p.0 - x0) / spanne) as f32, plot.bottom() - plot.height() * (p.1 / y_max).clamp(0.0, 1.0) as f32);
        let mut vorher: Option<Pos2> = None;
        for p in punkte {
            let q = um(p);
            if let Some(v) = vorher {
                pt.line_segment([v, Pos2::new(q.x, v.y)], Stroke::new(1.6, *farbe));
                pt.line_segment([Pos2::new(q.x, v.y), q], Stroke::new(1.6, *farbe));
            }
            pt.circle_filled(q, 2.2, *farbe);
            vorher = Some(q);
        }
    }
    let serien: Vec<Serie> = reihen.iter().map(|(n, f, _)| Serie { name: n.clone(), farbe: *f, werte: vec![] }).collect();
    legende(ui, &serien);
}

// Bewegte Hintergründe der Designs, wie web/look-effekte.js: Glut (verwirbelter Verlauf, shadergradient.co), Sterne (Sternfeld, threlte.xyz),
// Raster (Bayer-Dithering, unicorn.studio), Körnung (Filmkorn, basement.studio), Winter (Nordlicht), Fusion (alles zusammen).
// Glut, Raster, Winter und Fusion laufen als Shader auf der Grafikkarte (`hintergrund.wgsl`, Pixel für Pixel wie im Web). Ohne Grafikkarten-Zugang
// und für Sterne und Körnung bleibt ein Mesh ganz unten im Fenster, vor allen Leisten und Karten. Etwa 25 Bilder pro Sekunde, ohne Fokus nur noch 4.
// Dazu der Schneefall (`schnee`), der über allem liegt.
use crate::theme::{self, Effekt};
use eframe::egui::{self, pos2, Color32, Mesh, Pos2, Rect, Shape, Vec2};
use eframe::{egui_wgpu, wgpu};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

/// Shader und Puffer für die Hintergründe; liegen in den `callback_resources` von egui-wgpu
struct Grund { glut: wgpu::RenderPipeline, raster: wgpu::RenderPipeline, winter: wgpu::RenderPipeline, fusion: wgpu::RenderPipeline, puffer: wgpu::Buffer, bindung: wgpu::BindGroup, srgb: bool }
static GPU: AtomicBool = AtomicBool::new(false);

/// Einmal beim Start: Shader für die Grafikkarte bauen. Klappt das nicht, bleibt es beim Mesh.
pub fn einrichten(cc: &eframe::CreationContext<'_>) {
    let Some(rs) = cc.wgpu_render_state.as_ref() else { return };
    let d = &rs.device;
    let modul = d.create_shader_module(wgpu::ShaderModuleDescriptor { label: Some("hintergrund"), source: wgpu::ShaderSource::Wgsl(include_str!("hintergrund.wgsl").into()) });
    let puffer = d.create_buffer(&wgpu::BufferDescriptor { label: Some("hintergrund"), size: 32, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
    let layout = d.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("hintergrund"),
        entries: &[wgpu::BindGroupLayoutEntry { binding: 0, visibility: wgpu::ShaderStages::FRAGMENT, ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None }, count: None }],
    });
    let bindung = d.create_bind_group(&wgpu::BindGroupDescriptor { label: Some("hintergrund"), layout: &layout, entries: &[wgpu::BindGroupEntry { binding: 0, resource: puffer.as_entire_binding() }] });
    let pl = d.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor { label: Some("hintergrund"), bind_group_layouts: &[Some(&layout)], immediate_size: 0 });
    let bauen = |eintritt: &str| d.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some(eintritt),
        layout: Some(&pl),
        vertex: wgpu::VertexState { module: &modul, entry_point: Some("vs"), compilation_options: Default::default(), buffers: &[] },
        primitive: wgpu::PrimitiveState::default(),
        depth_stencil: None,
        multisample: wgpu::MultisampleState::default(),
        fragment: Some(wgpu::FragmentState { module: &modul, entry_point: Some(eintritt), compilation_options: Default::default(), targets: &[Some(wgpu::ColorTargetState { format: rs.target_format, blend: None, write_mask: wgpu::ColorWrites::ALL })] }),
        multiview_mask: None,
        cache: None,
    });
    let grund = Grund { glut: bauen("glut"), raster: bauen("raster"), winter: bauen("winter"), fusion: bauen("fusion"), puffer, bindung, srgb: rs.target_format.is_srgb() };
    rs.renderer.write().callback_resources.insert(grund);
    GPU.store(true, Ordering::Relaxed);
}

/// Ein Bild des Shaders: Zeit und Zellgröße für diesen Frame
struct Maler { effekt: Effekt, zeit: f32, zelle: f32 }

impl egui_wgpu::CallbackTrait for Maler {
    fn prepare(&self, _: &wgpu::Device, queue: &wgpu::Queue, sd: &egui_wgpu::ScreenDescriptor, _: &mut wgpu::CommandEncoder, res: &mut egui_wgpu::CallbackResources) -> Vec<wgpu::CommandBuffer> {
        if let Some(g) = res.get::<Grund>() {
            let werte = [sd.size_in_pixels[0] as f32, sd.size_in_pixels[1] as f32, self.zeit, self.zelle, if g.srgb { 1.0 } else { 0.0 }, if self.effekt == Effekt::Raster { 1.0 } else { 0.0 }, crate::theme::farbdrehung(), 0.0];
            let bytes: Vec<u8> = werte.iter().flat_map(|w| w.to_ne_bytes()).collect();
            queue.write_buffer(&g.puffer, 0, &bytes);
        }
        Vec::new()
    }
    fn paint(&self, _: egui::PaintCallbackInfo, pass: &mut wgpu::RenderPass<'static>, res: &egui_wgpu::CallbackResources) {
        let Some(g) = res.get::<Grund>() else { return };
        let pipe = match self.effekt { Effekt::Raster => &g.raster, Effekt::Winter => &g.winter, Effekt::Fusion => &g.fusion, _ => &g.glut };
        pass.set_pipeline(pipe);
        pass.set_bind_group(0, &g.bindung, &[]);
        pass.draw(0..3, 0..1);
    }
}

pub fn malen(ui: &egui::Ui) {
    let effekt = theme::look().effekt;
    if effekt == Effekt::Keiner { return; }
    let ctx = ui.ctx();
    let rect = ctx.content_rect();
    let (zeit, fokus, ppp) = ctx.input(|i| (i.time as f32, i.focused, i.pixels_per_point));
    let takt = if fokus { 40 } else { 50 }; // ohne Fokus kaum langsamer: ein Fenster neben Claude soll nicht ruckeln
    if GPU.load(Ordering::Relaxed) && matches!(effekt, Effekt::Glut | Effekt::Raster | Effekt::Winter | Effekt::Fusion) {
        // Das Web rechnet mit halber Auflösung, das Raster mit einem Drittel: gleich große Felder
        let teiler = if effekt == Effekt::Raster { 3.0 } else { 2.0 };
        ui.painter().add(egui_wgpu::Callback::new_paint_callback(rect, Maler { effekt, zeit: zeit + 37.0, zelle: (teiler * ppp).round().max(1.0) }));
        ctx.request_repaint_after(Duration::from_millis(takt));
        return;
    }
    let mut mesh = Mesh::default();
    match effekt {
        Effekt::Glut => glut(&mut mesh, rect, zeit),
        Effekt::Sterne => sterne(&mut mesh, rect, zeit),
        Effekt::Raster => raster(&mut mesh, rect, zeit),
        Effekt::Koernung => koernung(&mut mesh, rect, zeit),
        Effekt::Winter => winter(&mut mesh, rect, zeit),
        Effekt::Fusion => fusion(&mut mesh, rect, zeit),
        Effekt::Keiner => {}
    }
    if effekt == Effekt::Koernung {
        // Korn liegt wie im Web über allem (die Flächen darunter sind deckend)
        ctx.layer_painter(egui::LayerId::new(egui::Order::Foreground, egui::Id::new("koernung"))).add(Shape::mesh(mesh));
    } else {
        ui.painter().add(Shape::mesh(mesh));
    }
    let takt = if !fokus { 50 } else if matches!(effekt, Effekt::Raster | Effekt::Fusion) { 70 } else { 40 }; // das Raster hat viele Zellen: etwas langsamer
    ctx.request_repaint_after(Duration::from_millis(takt));
}

fn glatt(a: f32, b: f32, x: f32) -> f32 {
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}
fn misch(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}
fn farbe(c: [f32; 3]) -> Color32 {
    Color32::from_rgb((c[0].clamp(0.0, 1.0) * 255.0) as u8, (c[1].clamp(0.0, 1.0) * 255.0) as u8, (c[2].clamp(0.0, 1.0) * 255.0) as u8)
}
/// Pseudozufall 0..1 aus einer Zahl (immer gleich für dieselbe Zahl)
fn zufall(n: u32) -> f32 {
    let mut x = n.wrapping_mul(0x9E37_79B9) ^ 0x85EB_CA6B;
    x ^= x >> 15;
    x = x.wrapping_mul(0x2C1B_3C6D);
    x ^= x >> 12;
    (x & 0xFFFF) as f32 / 65535.0
}

/// Verwirbeltes Feld aus Sinuswellen (statt Rauschen wie im Web-Shader: schnell genug für jeden Gitterpunkt)
fn feld(x: f32, y: f32, s: f32) -> (f32, f32) {
    let qx = (x * 1.1 + (y * 1.7 + s * 3.0).sin() * 0.9 + s * 2.0).sin();
    let qy = (y * 1.3 + (x * 1.2 - s * 2.5).cos() * 0.9 - s * 1.5).cos();
    let f = 0.5 + 0.5 * (((x + qx * 1.4) * 1.3 + (y + qy * 1.2) * 0.9 + s * 4.0).sin() * (0.6 + 0.4 * (x * 0.7 - y * 1.1 + qx).cos()));
    (f, ((qx * qx + qy * qy).sqrt() / 1.414).min(1.0))
}

fn gitter(mesh: &mut Mesh, rect: Rect, spalten: u32, zeilen: u32, mut f: impl FnMut(f32, f32) -> Color32) {
    for j in 0..=zeilen {
        for i in 0..=spalten {
            let (u, v) = (i as f32 / spalten as f32, j as f32 / zeilen as f32);
            mesh.colored_vertex(pos2(rect.left() + u * rect.width(), rect.top() + v * rect.height()), f(u, v));
        }
    }
    let breite = spalten + 1;
    for j in 0..zeilen {
        for i in 0..spalten {
            let a = j * breite + i;
            mesh.add_triangle(a, a + 1, a + breite);
            mesh.add_triangle(a + 1, a + breite + 1, a + breite);
        }
    }
}

fn glut(mesh: &mut Mesh, rect: Rect, zeit: f32) {
    let s = zeit * 0.045;
    let seite = rect.width() / rect.height().max(1.0);
    let kohle = [0.04, 0.02, 0.016];
    let dunkelrot = [0.42, 0.06, 0.02];
    let glutrot = [1.0, 0.26, 0.04];
    let hell = [1.0, 0.66, 0.36];
    gitter(mesh, rect, 48, 30, |u, v| {
        let (f, w) = feld(u * seite * 1.5, v * 1.5, s);
        let mut c = misch(kohle, dunkelrot, glatt(0.25, 0.8, f));
        c = misch(c, glutrot, glatt(0.35, 0.85, f * w * 1.3));
        c = misch(c, hell, glatt(0.65, 1.0, f * w * 1.4) * 0.75);
        let licht = 0.45 + 0.55 * glatt(0.0, 1.0, (1.0 - v) * 0.7 + u * 0.5);
        farbe([c[0] * licht, c[1] * licht, c[2] * licht])
    });
}

fn sterne(mesh: &mut Mesh, rect: Rect, zeit: f32) {
    mesh.add_colored_rect(rect, Color32::from_rgb(0x0a, 0x0f, 0x19));
    // zwei schwache Nebel: Koralle oben rechts, Blau unten links
    for (mitte, radius, c) in [
        (pos2(rect.left() + rect.width() * 0.78, rect.top() + rect.height() * 0.18), rect.width() * 0.5, Color32::from_rgba_unmultiplied(250, 85, 50, 26)),
        (pos2(rect.left() + rect.width() * 0.15, rect.top() + rect.height() * 0.9), rect.width() * 0.55, Color32::from_rgba_unmultiplied(70, 110, 220, 26)),
    ] {
        nebel(mesh, mitte, radius, c);
    }
    let anzahl = ((rect.width() * rect.height()) / 5200.0) as u32;
    for n in 0..anzahl {
        let z = zufall(n * 3 + 2).powi(2);
        let x = (zufall(n * 3) * rect.width() - zeit * (4.0 + z * 22.0)).rem_euclid(rect.width());
        let y = zufall(n * 3 + 1) * rect.height();
        let groesse = 0.5 + z * 1.5;
        let hell = (0.25 + 0.75 * z * (0.6 + 0.4 * (zeit * (1.0 + z * 2.0) + zufall(n + 9999) * 6.3).sin())).clamp(0.0, 1.0);
        let basis = if z > 0.85 { [255u8, 217, 207] } else { [232, 236, 246] };
        let c = Color32::from_rgba_unmultiplied(basis[0], basis[1], basis[2], (hell * 255.0) as u8);
        mesh.add_colored_rect(Rect::from_min_size(pos2(rect.left() + x, rect.top() + y), Vec2::splat(groesse)), c);
    }
}

fn nebel(mesh: &mut Mesh, mitte: Pos2, radius: f32, c: Color32) {
    let start = mesh.vertices.len() as u32;
    mesh.colored_vertex(mitte, c);
    let teile = 36;
    for i in 0..=teile {
        let w = i as f32 / teile as f32 * std::f32::consts::TAU;
        mesh.colored_vertex(mitte + Vec2::new(w.cos(), w.sin()) * radius, Color32::TRANSPARENT);
    }
    for i in 0..teile {
        mesh.add_triangle(start, start + 1 + i, start + 2 + i);
    }
}

const BAYER: [[u8; 8]; 8] = [
    [0, 32, 8, 40, 2, 34, 10, 42], [48, 16, 56, 24, 50, 18, 58, 26], [12, 44, 4, 36, 14, 46, 6, 38], [60, 28, 52, 20, 62, 30, 54, 22],
    [3, 35, 11, 43, 1, 33, 9, 41], [51, 19, 59, 27, 49, 17, 57, 25], [15, 47, 7, 39, 13, 45, 5, 37], [63, 31, 55, 23, 61, 29, 53, 21],
];

fn raster(mesh: &mut Mesh, rect: Rect, zeit: f32) {
    let zelle = 6.0; // große Pixel wie bei unicorn.studio, und so bleibt es leicht für die CPU
    let s = zeit * 0.06;
    let seite = rect.width() / rect.height().max(1.0);
    let (spalten, zeilen) = ((rect.width() / zelle) as u32 + 1, (rect.height() / zelle) as u32 + 1);
    mesh.add_colored_rect(rect, Color32::from_rgb(0x18, 0x18, 0x18));
    let glanz_mitte = (0.82 + 0.08 * (s * 2.0).sin(), 0.15);
    for j in 0..zeilen {
        let v = j as f32 / zeilen as f32;
        for i in 0..spalten {
            let u = i as f32 / spalten as f32;
            let (f, _) = feld(u * seite * 2.2 + s, v * 2.2 - s * 0.6, s);
            let abstand = ((u - glanz_mitte.0).powi(2) * seite * seite + (v - glanz_mitte.1).powi(2)).sqrt();
            let glanz = 1.0 - glatt(0.0, 1.2, abstand);
            let wert = (f * 0.8 + glanz * 0.55 - 0.32).clamp(0.0, 1.0);
            let schwelle = (f32::from(BAYER[(j % 8) as usize][(i % 8) as usize]) + 0.5) / 64.0;
            if wert <= schwelle { continue; }
            let c = misch([0.19, 0.18, 0.22], [0.42, 0.36, 0.78], glatt(0.35, 1.0, wert));
            let c = misch([0.094, 0.094, 0.094], c, 0.9);
            mesh.add_colored_rect(Rect::from_min_size(pos2(rect.left() + i as f32 * zelle, rect.top() + j as f32 * zelle), Vec2::splat(zelle)), farbe(c));
        }
    }
}

fn koernung(mesh: &mut Mesh, rect: Rect, zeit: f32) {
    let bild = (zeit * 10.0) as u32; // zehnmal pro Sekunde neues Korn
    let anzahl = ((rect.width() * rect.height()) / 700.0) as u32;
    for n in 0..anzahl {
        let k = bild.wrapping_mul(7919).wrapping_add(n * 3);
        let x = zufall(k) * rect.width();
        let y = zufall(k + 1) * rect.height();
        let a = (6.0 + zufall(k + 2) * 14.0) as u8;
        let c = if zufall(k + 2) > 0.5 { Color32::from_white_alpha(a) } else { Color32::from_black_alpha(a) };
        mesh.add_colored_rect(Rect::from_min_size(pos2(rect.left() + x, rect.top() + y), Vec2::splat(1.5)), c);
    }
}

/// Winter: Nachtblau, drei wandernde Nordlicht-Bänder in Grün und Eisblau, unten ein heller Schneedunst
fn winter(mesh: &mut Mesh, rect: Rect, zeit: f32) {
    let s = zeit * 0.05;
    let seite = rect.width() / rect.height().max(1.0);
    gitter(mesh, rect, 64, 40, |u, v| {
        let y = 1.0 - v; // wie im Shader: 0 unten, 1 oben
        let mut c = misch([0.02, 0.04, 0.08], [0.05, 0.09, 0.16], y);
        let x = u * seite;
        for i in 0..3 {
            let fi = i as f32;
            let mitte = 0.62 + fi * 0.09 + 0.08 * (x * 1.6 + s * 3.0 + fi * 2.0).sin() + 0.05 * (x * 3.1 - s * 2.0 + fi).sin();
            let band = (-((y - mitte) * (9.0 - fi * 2.0)).powi(2)).exp() * (0.6 + 0.4 * (x * 5.0 + fi * 3.0 + s * 4.0).sin());
            let ton = misch([0.15, 0.85, 0.65], [0.45, 0.7, 1.0], fi / 2.0);
            c = [c[0] + ton[0] * band * 0.38, c[1] + ton[1] * band * 0.38, c[2] + ton[2] * band * 0.38];
        }
        let dunst = glatt(0.28, 0.0, y) * 0.16;
        farbe([c[0] + 0.55 * dunst, c[1] + 0.7 * dunst, c[2] + 0.85 * dunst])
    });
}

/// Fusion: der verwirbelte Verlauf (shadergradient) in Nachtblau, Violett, Koralle und Pink, in groben Stufen gerastert (unicorn.studio),
/// mit funkelnden Sternen (threlte) und Filmkorn (basement.studio)
fn fusion(mesh: &mut Mesh, rect: Rect, zeit: f32) {
    let zelle = 8.0;
    let s = zeit * 0.04;
    let seite = rect.width() / rect.height().max(1.0);
    let (spalten, zeilen) = ((rect.width() / zelle) as u32 + 1, (rect.height() / zelle) as u32 + 1);
    for j in 0..zeilen {
        let v = j as f32 / zeilen as f32;
        for i in 0..spalten {
            let u = i as f32 / spalten as f32;
            let (f, w) = feld(u * seite * 1.4, v * 1.4, s);
            let mut c = misch([0.027, 0.027, 0.05], [0.13, 0.07, 0.3], glatt(0.3, 0.75, f));
            c = misch(c, [1.0, 0.35, 0.21], glatt(0.45, 0.9, f * w * 1.25));
            c = misch(c, [1.0, 0.6, 0.64], glatt(0.75, 1.0, f * w * 1.4) * 0.7);
            let licht = 0.35 + 0.65 * glatt(0.0, 1.0, (1.0 - v) * 0.6 + (1.0 - u) * 0.5);
            let schwelle = (f32::from(BAYER[(j % 8) as usize][(i % 8) as usize]) + 0.5) / 64.0;
            let stufe = |x: f32| { let roh = x * licht; roh * 0.45 + ((roh * 6.0 + schwelle).floor() / 6.0) * 0.55 };
            mesh.add_colored_rect(Rect::from_min_size(pos2(rect.left() + i as f32 * zelle, rect.top() + j as f32 * zelle), Vec2::splat(zelle)), farbe([stufe(c[0]), stufe(c[1]), stufe(c[2])]));
        }
    }
    let anzahl = ((rect.width() * rect.height()) / 9000.0) as u32;
    for n in 0..anzahl {
        let funkeln = 0.5 + 0.5 * (zeit * 2.0 + zufall(n + 777) * 40.0).sin();
        let c = Color32::from_rgba_unmultiplied(255, 232, 220, (funkeln * 220.0) as u8);
        mesh.add_colored_rect(Rect::from_min_size(pos2(rect.left() + zufall(n * 2 + 11) * rect.width(), rect.top() + zufall(n * 2 + 12) * rect.height()), Vec2::splat(2.0)), c);
    }
    koernung(mesh, rect, zeit);
}

/// Schneefall über allem (beim Design Winter immer, sonst Einstellung `schnee`). Jede Flocke ergibt sich aus Nummer und Zeit,
/// es gibt also keinen Zustand: drei Tiefen, nahe Flocken größer und schneller, alle pendeln im Wind.
pub fn schnee(ctx: &egui::Context, an: bool) {
    if !an { return; }
    let rect = ctx.content_rect();
    let (zeit, fokus) = ctx.input(|i| (i.time as f32, i.focused));
    let hoehe = rect.height() + 12.0;
    let anzahl = ((rect.width() * rect.height()) / 9000.0).min(260.0) as u32;
    let wind = (zeit * 0.13).sin() * 14.0;
    let mut formen = Vec::with_capacity(anzahl as usize);
    for n in 0..anzahl {
        let z = zufall(n * 5 + 1).powf(1.6);
        let tempo = 18.0 + z * 55.0;
        let y = (zufall(n * 5 + 2) * hoehe + zeit * tempo).rem_euclid(hoehe) - 6.0;
        let pendel = (zeit * (0.4 + zufall(n * 5 + 3)) + zufall(n * 5 + 4) * 6.3).sin() * 12.0 * z;
        let x = (zufall(n * 5) * rect.width() + wind * (0.4 + z) * zeit * 0.3 + pendel).rem_euclid(rect.width());
        let c = Color32::from_rgba_unmultiplied(244, 249, 255, ((0.35 + 0.55 * z) * 255.0) as u8);
        formen.push(Shape::circle_filled(pos2(rect.left() + x, rect.top() + y), 0.8 + z * 2.6, c));
    }
    ctx.layer_painter(egui::LayerId::new(egui::Order::Foreground, egui::Id::new("schnee"))).extend(formen);
    ctx.request_repaint_after(Duration::from_millis(if fokus { 33 } else { 50 }));
}

#[cfg(test)]
mod tests {
    #[test]
    fn zufall_bleibt_zwischen_null_und_eins() {
        assert!((0..10_000).map(super::zufall).all(|z| (0.0..=1.0).contains(&z)));
    }
}

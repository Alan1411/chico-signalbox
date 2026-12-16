// Bewegte Hintergründe der Designs auf der Grafikkarte, Pixel für Pixel wie web/look-effekte.js (dieselben Formeln, von GLSL übersetzt).
// Gezeichnet als ein Dreieck über das ganze Fenster (effekte.rs). Das Web rechnet mit halber Auflösung (Raster mit einem Drittel):
// `zelle` fasst darum gleich viele Pixel zu einem Feld zusammen, `koord` liefert dieselben Werte wie gl_FragCoord im Web (Ursprung unten links).

struct U { a: vec4<f32>, b: vec4<f32> } // a = Breite, Höhe (Pixel), Zeit, Zellgröße; b.x = 1, wenn das Ziel sRGB ist; b.y = 1 für harte Blöcke; b.z = Farbdrehung (Bogenmaß, eigene Signalfarbe)
@group(0) @binding(0) var<uniform> u: U;

@vertex
fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4<f32> {
    let x = f32((i << 1u) & 2u) * 2. - 1.;
    let y = f32(i & 2u) * 2. - 1.;
    return vec4(x, y, 0., 1.);
}

fn aufl() -> vec2<f32> { return ceil(u.a.xy / u.a.w); }
fn koord(pos: vec4<f32>) -> vec2<f32> {
    // Das Web vergrößert seine halbe Auflösung weich: hier fließend weiterrechnen. Nur das Raster (b.y = 1) bleibt in harten Blöcken.
    var c = pos.xy / u.a.w;
    if (u.b.y > .5) { c = floor(c) + .5; }
    return vec2(c.x, aufl().y - c.y);
}
// wie CSS hue-rotate() in der Web-App
fn farbton(c: vec3<f32>, w: f32) -> vec3<f32> {
    let k = cos(w); let s = sin(w);
    return vec3(
        dot(c, vec3(.213 + .787 * k - .213 * s, .715 - .715 * k - .715 * s, .072 - .072 * k + .928 * s)),
        dot(c, vec3(.213 - .213 * k + .143 * s, .715 + .285 * k + .140 * s, .072 - .072 * k - .283 * s)),
        dot(c, vec3(.213 - .213 * k - .787 * s, .715 - .715 * k + .715 * s, .072 + .928 * k + .072 * s)));
}

fn aus(c: vec3<f32>) -> vec4<f32> {
    var f = clamp(c, vec3(0.), vec3(1.));
    if (u.b.z != 0.) { f = clamp(farbton(f, u.b.z), vec3(0.), vec3(1.)); }
    if (u.b.x > .5) { f = pow(f, vec3(2.2)); } // sRGB-Ziel rechnet selbst um: vorher zurück, damit die Farben wie im Web bleiben
    return vec4(f, 1.);
}

// Ganzzahlig statt sin() wie im Web: auf der Grafikkarte kam derselbe Gitterpunkt aus zwei Nachbarfeldern sonst verschieden heraus (Streifen)
fn h(p: vec2<f32>) -> f32 {
    var x = (bitcast<u32>(p.x) * 1597334677u) ^ (bitcast<u32>(p.y) * 3812015801u);
    x = (x ^ (x >> 16u)) * 73244475u;
    x = (x ^ (x >> 16u)) * 73244475u;
    return f32(x >> 8u) / 16777216.;
}
fn n(p: vec2<f32>) -> f32 {
    let i = floor(p);
    var f = fract(p);
    f = f * f * (3. - 2. * f);
    return mix(mix(h(i), h(i + vec2(1., 0.)), f.x), mix(h(i + vec2(0., 1.)), h(i + vec2(1., 1.)), f.x), f.y);
}
fn fbm(p0: vec2<f32>) -> f32 {
    var p = p0;
    var v = 0.;
    var a = .5;
    for (var i = 0; i < 5; i++) { v += a * n(p); p *= 2.02; a *= .5; }
    return v;
}
fn b2(a0: vec2<f32>) -> f32 { let a = floor(a0); return fract(a.x / 2. + a.y * a.y * .75); }
fn b4(a: vec2<f32>) -> f32 { return b2(.5 * a) * .25 + b2(a); }
fn b8(a: vec2<f32>) -> f32 { return b4(.5 * a) * .25 + b2(a); }

// Glut: verwirbelter Verlauf (Domain Warping) aus Kohle, Glut-Orange und hellem Gelb, mit feinem Korn
@fragment
fn glut(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
    let fc = koord(pos); let r = aufl(); let t = u.a.z;
    let uv = fc / r; let p = uv * vec2(r.x / r.y, 1.) * 1.5; let s = t * .045;
    let q = vec2(fbm(p + s), fbm(p + vec2(5.2, 1.3) - s));
    let w = vec2(fbm(p + 3. * q + vec2(1.7, 9.2) + s * 1.4), fbm(p + 3. * q + vec2(8.3, 2.8) - s));
    let f = fbm(p + 2.6 * w);
    var c = mix(vec3(.04, .02, .016), vec3(.42, .06, .02), smoothstep(.25, .8, f));
    c = mix(c, vec3(1., .26, .04), smoothstep(.5, .95, f * length(w) * 1.15));
    c = mix(c, vec3(1., .66, .36), smoothstep(.8, 1.05, f * w.x * 1.35) * .75);
    c *= .45 + .55 * smoothstep(0., 1., uv.y * .7 + uv.x * .5);
    c += (h(fc + fract(t)) - .5) * .035;
    return aus(c);
}

// Raster: geordnetes Dithering (Bayer 8×8) über einem langsam wandernden Feld, große Pixel
@fragment
fn raster(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
    let fc = koord(pos); let r = aufl(); let t = u.a.z;
    let uv = fc / r; let p = uv * vec2(r.x / r.y, 1.) * 2.2; let s = t * .06;
    let f = fbm(p + vec2(s, -s * .6) + fbm(p * 1.3 - s) * 1.2);
    let glanz = 1. - smoothstep(0., 1.2, distance(uv, vec2(.82 + .08 * sin(s * 2.), .85)));
    let v = clamp(f * .8 + glanz * .55 - .32, 0., 1.);
    let an = step(b8(fc), v);
    let grund = vec3(.094);
    let punkt = mix(vec3(.19, .18, .22), vec3(.42, .36, .78), smoothstep(.35, 1., v));
    return aus(mix(grund, punkt, an * .9));
}

// Winter: Nachtblau mit wandernden Nordlicht-Bändern in Eisblau und Grün, unten ein heller Schneedunst
@fragment
fn winter(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
    let fc = koord(pos); let r = aufl(); let t = u.a.z;
    let uv = fc / r; let p = uv * vec2(r.x / r.y, 1.); let s = t * .05;
    var c = mix(vec3(.02, .04, .08), vec3(.05, .09, .16), uv.y);
    for (var i = 0; i < 3; i++) {
        let fi = f32(i);
        let y = .62 + fi * .09 + .08 * sin(p.x * 1.6 + s * 3. + fi * 2.) + .12 * (fbm(vec2(p.x * 1.2 + s + fi, s * .5)) - .5);
        let d = (uv.y - y) * (9. - fi * 2.);
        let band = exp(-d * d) * (.55 + .45 * fbm(vec2(p.x * 5. + fi * 3., s * 2.)));
        c += band * mix(vec3(.15, .85, .65), vec3(.45, .7, 1.), fi / 2.) * .38;
    }
    c += vec3(.55, .7, .85) * (1. - smoothstep(0., .28, uv.y)) * .16;
    c += (h(fc + fract(t)) - .5) * .02;
    return aus(c);
}

// Fusion: verwirbelter Verlauf in Nachtblau, Violett, Koralle und Pink, grob gerastert, mit funkelnden Sternen und Filmkorn
@fragment
fn fusion(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
    let fc = koord(pos); let r = aufl(); let t = u.a.z;
    let uv = fc / r; let p = uv * vec2(r.x / r.y, 1.) * 1.4; let s = t * .04;
    let q = vec2(fbm(p + s), fbm(p + vec2(5.2, 1.3) - s));
    let w = vec2(fbm(p + 3. * q + vec2(1.7, 9.2) + s * 1.3), fbm(p + 3. * q + vec2(8.3, 2.8) - s));
    let f = fbm(p + 2.4 * w);
    var c = mix(vec3(.027, .027, .05), vec3(.13, .07, .3), smoothstep(.3, .75, f));
    c = mix(c, vec3(1., .35, .21), smoothstep(.55, .95, f * length(w) * 1.1));
    c = mix(c, vec3(1., .6, .64), smoothstep(.85, 1.1, f * w.y * 1.4) * .7);
    c *= .35 + .65 * smoothstep(0., 1., uv.y * .6 + (1. - uv.x) * .5);
    let stufe = 6.;
    let g = floor(c * stufe + b4(fc)) / stufe;
    c = mix(c, g, .55);
    let zelle = floor(fc / 3.);
    let stern = step(.9975, h(zelle)) * (.5 + .5 * sin(t * 2. + h(zelle + 7.) * 40.));
    c += stern * vec3(1., .9, .85) * .8;
    c += (h(fc + fract(t * 7.)) - .5) * .05;
    return aus(c);
}

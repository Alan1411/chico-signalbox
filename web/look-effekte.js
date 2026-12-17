// Bewegte Hintergründe der Designs (Einstellungen → Darstellung → Designs) und der Schneefall. Je eine Leinwand, nur solange sie gebraucht wird.
// glut = Shader-Verlauf (shadergradient.co), raster = Bayer-Dithering (unicorn.studio), sterne = Sternfeld (threlte.xyz), winter = Nordlicht, fusion = alles zusammen.
// Gedrosselt auf etwa 30 Bilder pro Sekunde, Pause im Hintergrund-Tab, bei „Bewegung reduzieren“ nur ein stehendes Bild.

const RUHIG = matchMedia('(prefers-reduced-motion: reduce)');
let aktiv = { name: null, stopp: () => {} };
let schnee = { an: false, stopp: () => {} };
const SHADER = { glut: () => [GLUT, 2], raster: () => [RASTER, 3], winter: () => [WINTER, 2], fusion: () => [FUSION, 2] };

export function effektStarten(name) {
  if (aktiv.name === name) return;
  aktiv.stopp();
  aktiv = { name, stopp: () => {} };
  if (!(name in SHADER || name === 'sterne') || !document.body) return;
  aktiv.stopp = leinwand('look-grund', (c) => (name === 'sterne' ? sterne(c) : shader(c, ...SHADER[name]())));
}

// Schneefall (Einstellung `schnee`, beim Design Winter immer an): eine durchsichtige Leinwand über allem, Klicks gehen durch
export function schneeStarten(an) {
  if (schnee.an === an) return;
  schnee.stopp();
  schnee = { an, stopp: () => {} };
  if (an && document.body) schnee.stopp = leinwand('schnee', flocken);
}

// Leinwand anlegen und mit ~30 Bildern pro Sekunde zeichnen; Pause im Hintergrund-Tab, nur 4 Bilder pro Sekunde ohne Fensterfokus (Fenster liegt neben einem anderen Programm), bei „Bewegung reduzieren“ ein stehendes Bild
function leinwand(klasse, machen) {
  const c = document.createElement('canvas');
  c.className = klasse;
  c.setAttribute('aria-hidden', 'true');
  document.body.prepend(c);
  const zeichner = machen(c);
  if (!zeichner) { c.remove(); return () => {}; }
  let raf = 0, zuletzt = 0;
  const start = performance.now() - Math.random() * 60000;
  const bild = (jetzt) => {
    raf = RUHIG.matches || document.hidden ? 0 : requestAnimationFrame(bild);
    if (jetzt - zuletzt < (document.hasFocus() ? 32 : 250)) return;
    zuletzt = jetzt;
    zeichner.male((jetzt - start) / 1000);
  };
  const weiter = () => { if (!raf && !document.hidden) raf = requestAnimationFrame(bild); };
  const neu = () => { zeichner.groesse(innerWidth, innerHeight); zeichner.male((performance.now() - start) / 1000); };
  neu();
  weiter();
  addEventListener('resize', neu);
  document.addEventListener('visibilitychange', weiter);
  RUHIG.addEventListener?.('change', weiter);
  return () => {
    cancelAnimationFrame(raf);
    removeEventListener('resize', neu);
    document.removeEventListener('visibilitychange', weiter);
    RUHIG.removeEventListener?.('change', weiter);
    zeichner.weg?.();
    c.remove();
  };
}

const KOPF = `precision mediump float; uniform vec2 r; uniform float t;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*n(p);p*=2.02;a*=.5;}return v;}`;

// Glut: verwirbelter Verlauf (Domain Warping) aus Kohle, Glut-Orange und hellem Gelb, mit feinem Korn
const GLUT = `${KOPF}
void main(){
  vec2 uv=gl_FragCoord.xy/r; vec2 p=uv*vec2(r.x/r.y,1.)*1.5; float s=t*.045;
  vec2 q=vec2(fbm(p+s),fbm(p+vec2(5.2,1.3)-s));
  vec2 w=vec2(fbm(p+3.*q+vec2(1.7,9.2)+s*1.4),fbm(p+3.*q+vec2(8.3,2.8)-s));
  float f=fbm(p+2.6*w);
  vec3 c=mix(vec3(.04,.02,.016),vec3(.42,.06,.02),smoothstep(.25,.8,f));
  c=mix(c,vec3(1.,.26,.04),smoothstep(.5,.95,f*length(w)*1.15));
  c=mix(c,vec3(1.,.66,.36),smoothstep(.8,1.05,f*w.x*1.35)*.75);
  c*=.45+.55*smoothstep(0.,1.,uv.y*.7+uv.x*.5);
  c+=(h(gl_FragCoord.xy+fract(t))-.5)*.035;
  gl_FragColor=vec4(c,1.);
}`;

// Raster: geordnetes Dithering (Bayer 8×8) über einem langsam wandernden Feld, große Pixel
const RASTER = `${KOPF}
float b2(vec2 a){a=floor(a);return fract(a.x/2.+a.y*a.y*.75);}
float b4(vec2 a){return b2(.5*a)*.25+b2(a);}
float b8(vec2 a){return b4(.5*a)*.25+b2(a);}
void main(){
  vec2 uv=gl_FragCoord.xy/r; vec2 p=uv*vec2(r.x/r.y,1.)*2.2; float s=t*.06;
  float f=fbm(p+vec2(s,-s*.6)+fbm(p*1.3-s)*1.2);
  float glanz=smoothstep(1.2,.0,distance(uv,vec2(.82+.08*sin(s*2.),.85)));
  float v=clamp(f*.8+glanz*.55-.32,0.,1.);
  float an=step(b8(gl_FragCoord.xy),v);
  vec3 grund=vec3(.094);
  vec3 punkt=mix(vec3(.19,.18,.22),vec3(.42,.36,.78),smoothstep(.35,1.,v));
  gl_FragColor=vec4(mix(grund,punkt,an*.9),1.);
}`;

// Winter: Nachtblau mit wandernden Nordlicht-Bändern in Eisblau und Grün, unten ein heller Schneedunst
const WINTER = `${KOPF}
void main(){
  vec2 uv=gl_FragCoord.xy/r; vec2 p=uv*vec2(r.x/r.y,1.); float s=t*.05;
  vec3 c=mix(vec3(.02,.04,.08),vec3(.05,.09,.16),uv.y);
  for(int i=0;i<3;i++){
    float fi=float(i);
    float y=.62+fi*.09+.08*sin(p.x*1.6+s*3.+fi*2.)+.12*(fbm(vec2(p.x*1.2+s+fi,s*.5))-.5);
    float band=exp(-pow((uv.y-y)*(9.-fi*2.),2.))*(.55+.45*fbm(vec2(p.x*5.+fi*3.,s*2.)));
    c+=band*mix(vec3(.15,.85,.65),vec3(.45,.7,1.),fi/2.)*.38;
  }
  c+=vec3(.55,.7,.85)*smoothstep(.28,0.,uv.y)*.16;
  c+=(h(gl_FragCoord.xy+fract(t))-.5)*.02;
  gl_FragColor=vec4(c,1.);
}`;

// Fusion: alle Vorbilder in einer Leinwand. Verwirbelter Verlauf (shadergradient) in Nachtblau, Violett, Koralle und Pink (threlte, lenis),
// grob gerastert mit Bayer-Dithering (unicorn.studio), dazu funkelnde Sterne (threlte) und Filmkorn (basement.studio)
const FUSION = `${KOPF}
float b2(vec2 a){a=floor(a);return fract(a.x/2.+a.y*a.y*.75);}
float b4(vec2 a){return b2(.5*a)*.25+b2(a);}
void main(){
  vec2 uv=gl_FragCoord.xy/r; vec2 p=uv*vec2(r.x/r.y,1.)*1.4; float s=t*.04;
  vec2 q=vec2(fbm(p+s),fbm(p+vec2(5.2,1.3)-s));
  vec2 w=vec2(fbm(p+3.*q+vec2(1.7,9.2)+s*1.3),fbm(p+3.*q+vec2(8.3,2.8)-s));
  float f=fbm(p+2.4*w);
  vec3 c=mix(vec3(.027,.027,.05),vec3(.13,.07,.3),smoothstep(.3,.75,f));
  c=mix(c,vec3(1.,.35,.21),smoothstep(.55,.95,f*length(w)*1.1));
  c=mix(c,vec3(1.,.6,.64),smoothstep(.85,1.1,f*w.y*1.4)*.7);
  c*=.35+.65*smoothstep(0.,1.,uv.y*.6+(1.-uv.x)*.5);
  float stufe=6.;
  vec3 g=floor(c*stufe+b4(gl_FragCoord.xy))/stufe;
  c=mix(c,g,.55);
  vec2 zelle=floor(gl_FragCoord.xy/3.);
  float stern=step(.9975,h(zelle))*(.5+.5*sin(t*2.+h(zelle+7.)*40.));
  c+=stern*vec3(1.,.9,.85)*.8;
  c+=(h(gl_FragCoord.xy+fract(t*7.))-.5)*.05;
  gl_FragColor=vec4(c,1.);
}`;

function shader(c, quelle, teiler) {
  const gl = c.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const sh = (art, text) => { const s = gl.createShader(art); gl.shaderSource(s, text); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, quelle));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const ur = gl.getUniformLocation(prog, 'r'), ut = gl.getUniformLocation(prog, 't');
  c.style.imageRendering = teiler > 2 ? 'pixelated' : 'auto';
  return {
    groesse(b, h) {
      // höchstens ~450 000 Punkte: auf großen Fenstern (und ohne Grafikkarte) wird sonst jedes Bild zu teuer
      const t = teiler > 2 ? teiler : Math.max(teiler, Math.ceil(Math.sqrt((b * h) / 450000)));
      c.width = Math.ceil(b / t); c.height = Math.ceil(h / t); gl.viewport(0, 0, c.width, c.height); },
    male(t) { gl.uniform2f(ur, c.width, c.height); gl.uniform1f(ut, t); gl.drawArrays(gl.TRIANGLES, 0, 3); },
    weg() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}

// Sternfeld: drei Tiefen ziehen unterschiedlich schnell vorbei, einzelne Sterne funkeln, dazu ein schwacher Nebel in Koralle und Blau
function sterne(c) {
  const g = c.getContext('2d');
  let b = 0, h = 0, liste = [];
  return {
    groesse(nb, nh) {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      b = nb; h = nh; c.width = nb * dpr; c.height = nh * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
      liste = Array.from({ length: Math.round((nb * nh) / 5200) }, () => ({ x: Math.random() * nb, y: Math.random() * nh, z: Math.random() ** 2, p: Math.random() * 6.3 }));
    },
    male(t) {
      g.fillStyle = '#0a0f19';
      g.fillRect(0, 0, b, h);
      for (const [x, y, rad, farbe] of [[b * .78, h * .18, b * .5, 'rgba(250,85,50,.10)'], [b * .15, h * .9, b * .55, 'rgba(70,110,220,.10)']]) {
        const v = g.createRadialGradient(x, y, 0, x, y, rad);
        v.addColorStop(0, farbe); v.addColorStop(1, 'rgba(10,15,25,0)');
        g.fillStyle = v; g.fillRect(0, 0, b, h);
      }
      for (const s of liste) {
        const x = (((s.x - t * (4 + s.z * 22)) % b) + b) % b;
        const groesse = .5 + s.z * 1.5;
        g.globalAlpha = .25 + .75 * s.z * (.6 + .4 * Math.sin(t * (1 + s.z * 2) + s.p));
        g.fillStyle = s.z > .85 ? '#ffd9cf' : '#e8ecf6';
        g.fillRect(x, s.y, groesse, groesse);
      }
      g.globalAlpha = 1;
    },
  };
}

// Schneeflocken: drei Tiefen, nahe Flocken größer, schneller und unschärfer; jede pendelt leicht im Wind
function flocken(c) {
  const g = c.getContext('2d');
  let b = 0, h = 0, liste = [], vorher = 0;
  return {
    groesse(nb, nh) {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      b = nb; h = nh; c.width = nb * dpr; c.height = nh * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
      liste = Array.from({ length: Math.min(260, Math.round((nb * nh) / 9000)) }, () => {
        const z = Math.random() ** 1.6;
        return { x: Math.random() * nb, y: Math.random() * nh, z, r: .8 + z * 2.6, v: 18 + z * 55, p: Math.random() * 6.3, w: .4 + Math.random() };
      });
    },
    male(t) {
      const dt = vorher ? Math.min(.1, t - vorher) : 0;
      vorher = t;
      g.clearRect(0, 0, b, h);
      const wind = Math.sin(t * .13) * 14;
      for (const f of liste) {
        f.y += f.v * dt;
        f.x += (wind * (.4 + f.z) + Math.sin(t * f.w + f.p) * 12 * f.z) * dt;
        if (f.y > h + 6) { f.y = -6; f.x = Math.random() * b; }
        if (f.x > b + 6) f.x = -6; else if (f.x < -6) f.x = b + 6;
        g.globalAlpha = .35 + .55 * f.z;
        g.fillStyle = '#f4f9ff';
        g.beginPath(); g.arc(f.x, f.y, f.r, 0, 6.283); g.fill();
      }
      g.globalAlpha = 1;
    },
  };
}

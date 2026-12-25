/* =====================================================================
 *  rendu.js — qualite d'image commune aux quatre configurateurs.
 *
 *  Charge apres <model-viewer> (defer) ; ne touche ni aux cotes, ni aux
 *  teintes, ni a la realite augmentee : seulement a la lumiere, aux
 *  matieres et au decor, une fois le modele charge.
 *
 *  La page dit seulement ou poser le produit, dans data-decor (JSON) :
 *    {"nom":"studio"}                        fond de studio
 *    {"nom":"jardin","bord":-0.11,"soir":1}  terrasse ; bord : garde-corps
 *    {"nom":"mur","l":1.2,"h":1.35,"d":0.05} baie posee dans un mur, piece
 *                                            d'un cote, jardin de l'autre
 *  Le decor n'est jamais dans le modele : ni la vue reelle, ni les
 *  fichiers exportes, ni le cadrage ne le voient.
 * ===================================================================== */
(function () {
'use strict';

const mv = document.querySelector('model-viewer');
if (!mv) return;

const ici = document.currentScript.src, vers = f => new URL(f, ici).href;
const MOBILE = matchMedia('(pointer:coarse)').matches;
const SONDES = MOBILE ? 3 : 5, CARTE = MOBILE ? 1024 : 2048, IMAGES = 96, NLED = 24;
const SOLEIL = [.55, .72, -.42];                 /* celui de jardin.py */
/* cles : lampes principales (d direction, flou taille, v force, c teinte) */
const DECORS = {
  studio: { cles: [{ d: [-.45, .75, .55], flou: .22, v: 1.2 }], eclat: .03, gain: 1 },
  jardin: { cles: [{ d: SOLEIL, flou: .008, v: 4.3, c: [1, .95, .85] }], eclat: .035, gain: 1.4 },
  soir: { cles: [{ d: [.75, .3, -.6], flou: .3, v: .4, c: [1, .7, .5] }], eclat: .07, gain: 1.3 },
  mur: { cles: [{ d: SOLEIL, flou: .008, v: 4.3, c: [1, .95, .85] }, { d: [-.5, .5, .7], flou: .3, v: 1 }], eclat: .035, gain: 1.25 },
};

mv.setAttribute('tone-mapping', 'neutral');
mv.setAttribute('shadow-softness', mv.dataset.shadowSoftness || '0');
mv.setAttribute('exposure', '1');

const call = (m, fn, v) => {
  if (typeof m[fn] !== 'function') return;
  try { m[fn](v); } catch (e) { /* matiere non chargee : on la laisse telle quelle */ }
};
function tune() {
  const mats = mv.model && mv.model.materials;
  if (!mats) return;
  for (const m of mats) {
    if (m.name === 'alu' || m.name === 'alu_ext') {
      const metal = m.pbrMetallicRoughness.metallicFactor >= 0.5;
      call(m, 'setClearcoatFactor', metal ? 0.15 : 0.5);
      call(m, 'setClearcoatRoughnessFactor', 0.34);        /* laque satinee */
    } else if (m.name === 'led') call(m, 'setEmissiveStrength', 6);
  }
}
mv.addEventListener('load', tune);
window.Rendu = { tune };

/* ------------------------- fonds et eclairage ------------------------- */
const bitmap = async f => createImageBitmap(await (await fetch(vers(f))).blob());
/* un panorama ordinaire devient un eclairage HDR ; dedans : la moitie
   cote piece est remplacee par des murs clairs et une autre fenetre     */
async function hdr(f, dedans) {
  const W = 1024, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(await bitmap(f), 0, 0, W, H);
  const p = g.getImageData(0, 0, W, H).data, lin = new Float32Array(256), doux = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
  for (let i = 0; i < 256; i++) { const v = i / 255; lin[i] = v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }
  for (let i = 0; i < p.length; i += 4) {
    let r = lin[p[i]], v = lin[p[i + 1]], b = lin[p[i + 2]];
    const x = (i / 4) % W, y = Math.floor(i / 4 / W), k = 1 + 2.5 * Math.pow(Math.max(0, (Math.max(r, v, b) - .85) / .15), 2);
    /* ciel et verdure eclairent sans teinter les RAL ; la lumiere vaut celle d'un plein jour */
    const l0 = .3 * r + .6 * v + .1 * b, q = y > H * .42 ? .7 : .4, f = 1.6 * k;
    r = (r + (l0 - r) * q) * f; v = (v + (l0 - v) * q) * f; b = (b + (l0 - b) * q) * f;
    if (dedans && x > W / 2) {
      const az = 90 - (x / W - .5) * 360, el = 90 - y / H * 180;      /* az 0 : face a la baie */
      const f1 = doux(-84, -66, az) * doux(-8, -56, az) * doux(-24, -6, el) * doux(52, 36, el);
      const l = .46 + .24 * doux(-10, 60, el) - .2 * doux(-8, -30, el) + 2.4 * f1 + .5 * doux(30, 85, az);
      r = l * 1.02; v = l * .985; b = l * .93;
    }
    const m = Math.max(r, v, b, 1e-9), e = Math.max(-100, Math.ceil(Math.log2(m))), s = 255 / Math.pow(2, e);
    p[i] = r * s; p[i + 1] = v * s; p[i + 2] = b * s; p[i + 3] = e + 128;
  }
  return URL.createObjectURL(new Blob(['#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ' + H + ' +X ' + W + '\n', p])) + '#e.hdr';
}
/* fond de studio : papier continu, halo de lumiere derriere le produit,
   trame contre les paliers                                              */
function papier() {
  const W = 1024, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), d = g.createImageData(W, H);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
    const el = 90 - (y + .5) / H * 180, h = Math.exp(-Math.pow((el - 6) / 30, 2)), b = el < -8 ? Math.max(0, 1 - (-8 - el) / 70) : 1;
    const l = (.30 + .40 * h) * (.45 + .55 * b) + (Math.random() - .5) * .006;
    const s = v => 255 * (1.055 * Math.pow(Math.max(0, v), 1 / 2.4) - .055) + Math.random() - .5;
    d.data[i] = s(l * 1.0); d.data[i + 1] = s(l * .955); d.data[i + 2] = s(l * .895); d.data[i + 3] = 255;
  }
  g.putImageData(d, 0, 0);
  return new Promise(r => c.toBlob(b => r(URL.createObjectURL(b) + '#cyclo.png'), 'image/png'));
}
const FONDS = {
  studio: async () => [vers('studio-clair.hdr'), await papier()],
  jardin: async () => [await hdr('jardin.jpg'), vers('jardin.jpg')],
  soir: async () => [await hdr('jardin-soir.jpg'), vers('jardin-soir.jpg')],
  mur: async () => [await hdr('jardin.jpg', true), vers('jardin.jpg')],
};
const fonds = {};
let demande = '', decor = { nom: 'studio' }, reglage = DECORS.studio;
function lireDecor() {
  if (demande === mv.dataset.decor) return false;
  demande = mv.dataset.decor;
  try { decor = JSON.parse(demande); } catch (e) { decor = { nom: 'studio' }; }
  const nom = decor.nom === 'jardin' && decor.soir ? 'soir' : DECORS[decor.nom] ? decor.nom : 'studio';
  if (reglage !== DECORS[nom] || !fonds[nom]) {
    reglage = DECORS[nom];
    (fonds[nom] = fonds[nom] || FONDS[nom]()).then(([env, ciel]) => {
      if (reglage !== DECORS[nom]) return;
      mv.setAttribute('environment-image', env); mv.setAttribute('skybox-image', ciel);
    }).catch(e => console.error('rendu', e));
  }
  return true;
}

/* ------------------------- rendu photo -------------------------
   Crochet officiel de <model-viewer> (registerEffectComposer) : la scene
   est rendue plusieurs fois avec des lumieres et un objectif legerement
   deplaces ; la moyenne donne des ombres douces, des gorges sombres, la
   profondeur de champ et des bords lisses, comme une photo. Pendant que
   la vue bouge : une seule passe. A l'arret : l'image s'affine en deux
   secondes puis plus rien n'est calcule.                                */
const R2 = (i, a) => (0.5 + i * a) % 1, A1 = .7548776662466927, A2 = .5698402909980532;
const sym = (o, d) => { for (let p = o; p; p = Object.getPrototypeOf(p))
  for (const s of Object.getOwnPropertySymbols(p)) if (s.description === d) return o[s]; };

/* fond du jardin, tres agrandi a l'ecran : lu en spline cubique, sans carres */
const LOINTAIN = `
vec3 lointain(vec3 d){
  vec2 s = vec2(textureSize(fond, 0)), p = equirectUv(d)*s - .5, f = fract(p), a = 1. - f; p -= f;
  vec2 w0 = a*a*a/6., w1 = 2./3. - .5*f*f*(2. - f), w3 = f*f*f/6., g0 = w0 + w1, g1 = 1. - g0, h0 = (p - .5 + w1/g0)/s, h1 = (p + 1.5 + w3/g1)/s;
  return mix(mix(textureLod(fond, h1, 0.), textureLod(fond, vec2(h0.x, h1.y), 0.), g0.x), mix(textureLod(fond, vec2(h1.x, h0.y), 0.), textureLod(fond, h0, 0.), g0.x), g0.y).rgb;
}`;
/* commun aux matieres du produit et du decor ; vRepere : position dans le
   repere du modele, en metres                                           */
const TETE = `
varying vec3 vRepere, vNormale0, vLocal; uniform sampler2D fond, bruit; uniform vec4 led[${NLED}]; uniform float ledOn, piece, gain, net, f0;
${LOINTAIN}
float b1(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f); return texture2D(bruit, (i + f + .5)/256.).r; }
float fb(vec2 p){ float s = 0., a = .5; for(int i = 0; i < 4; i++){ s += a*b1(p); p = mat2(1.6,1.2,-1.2,1.6)*p + 17.; a *= .5; } return s/.9375; }
vec3 lampes(vec3 p, vec3 N){
  /* bandes qui eclairent vers le bas, et la lumiere que le sol renvoie */
  float e = 0., b = 0.;
  for(int i = 0; i < ${NLED}; i++){ vec3 d = led[i].xyz - p; float q = dot(d, d), r = q + .02; d *= inversesqrt(r); e += led[i].w*max(dot(N, d), 0.)*max(d.y, 0.)/r; b += led[i].w/(q + 3.); }
  return (e + b*(.16 + .22*max(-N.y, 0.)))*vec3(1., .74, .47);
}
float omb = 0.; int il = 0; vec3 direct = vec3(0.);
void RE_Direct_Rendu(const in IncidentLight L, const in vec3 p, const in vec3 N, const in vec3 V, const in vec3 cN, const in PhysicalMaterial m, inout ReflectedLight r){
  int i = il++;
  if(i < ${SONDES}) omb -= L.color.g*saturate(dot(N, L.direction));
#ifdef DECOR
  else if(i == ${SONDES}) direct = L.color*saturate(dot(N, L.direction))*RECIPROCAL_PI;
#else
  else RE_Direct_Physical(L, p, N, V, cN, m, r);
#endif
}
#undef RE_Direct
#define RE_Direct RE_Direct_Rendu
void main() {`;
const VISIBLE = `#include <lights_fragment_maps>
float vis = 1.;
#if NUM_DIR_LIGHTS > ${SONDES}
{ float tot = 0.;
  for(int i = 0; i < ${SONDES}; i++) tot += saturate(dot(geometryNormal, directionalLights[i].direction));
  if(tot > 1e-3) vis = clamp(omb/tot, 0., 1.); }
#endif
`;
const PRODUIT = VISIBLE + `
{ /* une sous-face voit le sol eclaire, meme quand le ciel lui est cache */
  vec3 nm = inverseTransformDirection(geometryNormal, viewMatrix), rm = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix);
  float vr = mix(.08, 1., mix(vis, 1., .6*smoothstep(0., .6, -rm.y)));
  iblIrradiance *= gain*mix(mix(vis, 1., .6*smoothstep(.2, 1., -nm.y)), 1., .10 + .3*dot(material.diffuseColor, vec3(.333)));
  radiance *= gain*vr;
#ifdef USE_CLEARCOAT
  clearcoatRadiance *= gain*vr;
#endif
  if(ledOn > 0.) iblIrradiance += PI*ledOn*vis*lampes(vRepere, nm);
}
#ifdef VERRE
{ /* reflets nets, un peu ondules, differents sur chacun des deux verres */
  vec2 q = vLocal.xy*2.7 + vLocal.z*977.;
  vec3 r = inverseTransformDirection(reflect(-geometryViewDir, normalize(geometryNormal + .011*(vec3(b1(q), b1(q + 40.), .5) - .5))), viewMatrix);
  if(net > .5 && (piece < .5 || r.z < 0.)) radiance = 1.5*lointain(r);
  else radiance *= piece > .5 ? .2 : .5;             /* le jour dehors ecrase le reflet de la piece */
}
#endif`;

/* matieres du decor, toutes calculees : 0 papier de studio, 1 dalles de
   pierre 60 x 60, 2 pelouse, 3 parquet de chene, 4 peinture interieure,
   5 enduit de facade, 6 pierre des appuis, 7 blanc                      */
const DECOR = `
uniform sampler2D ombreSol; uniform vec4 cadre, baie, mur; uniform vec3 soleil; uniform float phase, ecart, force, jour;
varying float vMat;
float dansBaie(vec2 q, float f){ vec2 a = smoothstep(baie.xz - f, baie.xz + f, q), b = smoothstep(-baie.yw - f, -baie.yw + f, -q); return a.x*a.y*b.x*b.y; }
/* le soleil n'entre que par la baie */
float passe(vec3 p){
  vec2 k = (mur.xy - p.z)/soleil.z;
  return dansBaie(p.xy + soleil.xy*k.x, .004)*(p.z > mur.y ? dansBaie(p.xy + soleil.xy*k.y, .004) : 1.);
}
float aire(vec3 p, vec3 N, vec3 c, vec3 n, float A){ vec3 d = c - p; float r = dot(d, d); d *= inversesqrt(r); return A*max(dot(N, d), 0.)*max(-dot(n, d), 0.)/(PI*r + A); }
float coin(float d){ return 1. - .30*exp(-max(d, 0.)/.16); }
vec3 dedans(vec3 p, vec3 N){
  vec3 c = vec3(.5*(baie.x + baie.y), .5*(baie.z + baie.w), mur.y); float A = (baie.y - baie.x)*(baie.w - baie.z);
  float a = 1.;
  if(abs(N.y) < .5) a *= coin(p.y - mur.z)*coin(mur.w - p.y);
  if(abs(N.x) < .5) a *= coin(ecart - abs(p.x));
  if(N.z < .5) a *= coin(p.z - mur.y);
  vec3 E = vec3(.80, .78, .745)*a*(.93 + .07*N.y);
  E += vec3(1., 1.06, 1.12)*1.5*aire(p, N, c, vec3(0., 0., 1.), A);
  vec3 t = c - soleil*(c.y - mur.z)/soleil.y;
  E += vec3(1., .86, .66)*force*.30*aire(p, N, t, vec3(0., 1., 0.), A*.58);
  if(p.z < mur.y && p.z > 0. && p.y > baie.z - .02) E = vec3(.66, .655, .64) + vec3(.36, .39, .42)*exp(-p.z/.10)*(1. - .5*max(-N.y, 0.));
  return E;
}
vec3 dehors(vec3 p, vec3 N){
  float d = max(mur.x - p.z, 0.), v = N.y > .5 ? .5 + .5*d/sqrt(d*d + 9.) : 1.;
  return mix(vec3(.46, .42, .35), vec3(.72, .80, .92), N.y*.5 + .5)*v;
}
/* ombre du sol, de plus en plus douce a mesure qu'on s'ecarte du produit */
vec2 ombreDouce(vec3 p, vec2 u){
  vec2 d = max(abs(p.xz - cadre.xy) - (.5/cadre.zw - 2.5), 0.), s = texture2D(ombreSol, u + .5).rg; float r = .004 + .12*length(d);
  for(int i = 1; i < 14; i++){ float a = float(i)*2.39996; s += texture2D(ombreSol, u + .5 + r*sqrt(float(i)/13.)*vec2(cos(a), sin(a))*cadre.zw).rg; }
  return s/14.;
}
void texture_(int k, vec3 p, vec3 N, out vec3 c, out float g, out vec3 dn){
  vec2 P = abs(N.x) > .5 ? p.zy : abs(N.z) > .5 ? p.xy : p.xz; float px = max(fwidth(P.x), fwidth(P.y));
  g = 0.; dn = vec3(0.); c = vec3(.8);
  if(k == 1){
    vec2 q = P/.6, id = floor(q), f = abs(fract(q) - .5)*.6; vec4 h = texture2D(bruit, (id + .5)/256.);
    float j = smoothstep(.2983 - px, .2986 + px*.3, max(f.x, f.y)); vec2 s = P + h.xy*9.;
    float n = fb(s*2.6), v = fb(s*vec2(1.6, 4.2) + 2.2*n);
    c = mix(vec3(.300, .268, .222), vec3(.352, .322, .276), n)*(.93 + .14*h.z)*(1. - .05*smoothstep(.05, 0., abs(v - .5)))*(.90 + .20*b1(s*170.));
    c = mix(c, vec3(.150, .135, .115), j); g = (1. - j)*(.5 + .4*n); dn = vec3(h.x - .5, 0., h.y - .5)*.010;
  } else if(k == 2){
    float l = p.y < -1. ? .85 : smoothstep(4., 11., length(p.xz)), n = .6*fb(P*.7) + .4*fb(P*5.), b = mix(.55*b1(P*vec2(110., 70.)) + .45*b1(P*vec2(45., 80.) + 9.), .5, l);
    c = mix(vec3(.078, .096, .046), vec3(.142, .158, .084), n)*(.45 + 1.1*b);
  } else if(k == 3){
    float w = P.x/.18, r = floor(w), z = P.y/2.1 + 7.*texture2D(bruit, (vec2(r, 3.) + .5)/256.).r; vec4 h = texture2D(bruit, (vec2(r, floor(z)) + .5)/256.);
    float j = max(smoothstep(.0888 - px, .0893, abs(fract(w) - .5)*.18), smoothstep(1.0484 - px, 1.0488, abs(fract(z) - .5)*2.1));
    vec2 s = vec2(P.x*42. + h.x*90., P.y*2.4 + h.y*31.); float v = .55*fb(s) + .45*fb(s*vec2(5., 1.3) + 3.*fb(s*.5));
    c = mix(vec3(.235, .152, .086), vec3(.445, .322, .208), v)*(.84 + .32*h.z); c = mix(c, vec3(.05, .032, .02), .62*j); g = 1. - j; dn = vec3(h.x - .5, 0., h.y - .5)*.006;
  } else if(k == 4){ c = vec3(.80, .785, .75)*(.985 + .03*fb(P*240.)); }
  else if(k == 5){ vec3 b = vec3(fb(P*210.), fb(P*210. + 60.), b1(P*40. + 90.)); c = vec3(.76, .705, .62)*(.94 + .10*fb(P*1.1))*(.95 + .10*b.x); dn = (b - .5)*vec3(.26, .26, .05); }
  else if(k == 6){ c = vec3(.52, .49, .435)*(.88 + .24*fb(P*8.))*(.94 + .12*b1(P*260.)); g = .5; }
  else c = vec3(.84, .83, .80);
}
`;
const DECOR_FIN = `
{ int k = int(vMat + .5); vec3 p = vRepere, N = normalize(vNormale0), c, dn; float g;
  vec3 loin = lointain(normalize(vRepere + cadreMonde - cameraPosition))*(piece > .5 ? mix(1., 1.25, jour) : 1.);

  float nl = max(dot(N, soleil), 0.);
  if(phase > .5){ gl_FragColor = vec4(vis, clamp(direct.g*PI/(force*max(nl, .01)), 0., 1.), 0., 1.); return; }
  vec2 u = vec2(p.x - cadre.x, cadre.y - p.z)*cadre.zw, sol = vec2(1.);
  if(piece < .5 && N.y > .5 && max(abs(u.x), abs(u.y)) < .5) sol = mix(ombreDouce(p, u), vec2(1.), smoothstep(.40, .5, max(abs(u.x), abs(u.y))));
  float vs = sol.x;
  if(k == 0) outgoingLight = loin*(.10 + .52*vs + .38*sol.y);
  else {
    texture_(k, p, N, c, g, dn);
    float NL = max(dot(normalize(N + dn), soleil), 0.); vec3 s = nl > 0. ? direct*NL/nl : vec3(0.), V = normalize(cameraPosition - cadreMonde - p);
    float F = .04 + .96*pow(1. - max(dot(N, V), 0.), 5.);
    if(piece > .5 && p.z > 0.){
      float in_ = mix(.17, 1.12, jour);
      outgoingLight = c*(dedans(p, N)*in_ + 1.5*s*passe(p));
      if(k == 3){ /* la baie se reflete dans le parquet */
        vec3 r = reflect(-V, normalize(N + dn + .5*(c - .28)*vec3(.03, 0., .03))); float t = (mur.y - p.z)/r.z;
        vec3 m = vec3(.62, .60, .56)*in_; vec3 y = lointain(r); if(r.z < 0. && t > 0.) m = mix(m, mix(y, vec3(dot(y, vec3(.3, .6, .1))*1.4), .6), dansBaie(p.xy + r.xy*t, .04 + .22*t));
        outgoingLight += .6*F*g*m;
      }
    } else {
      vec3 E = piece > .5 ? dehors(p, N) : iblIrradiance*RECIPROCAL_PI*.66;
      if(ledOn > 0.) E += ledOn*lampes(p, normalize(N + dn));
      outgoingLight = (c*(E*vs + s) + F*g*.8*radiance*vs)*(piece > .5 ? mix(1., 1.25, jour) : 1.);
      if(k == 2) outgoingLight = mix(outgoingLight, loin, p.y < -1. ? smoothstep(1., 7., length(p.xz)) : smoothstep(7., 12., length(p.xz)));
    }
  }
}
#include <opaque_fragment>`;

let R, S, C, K = null, G, sondes = [], cles = [], A, B, quad, oeil, encore, Vp, echec = false, debut = performance.now();
let bouge = false, pas = 0, moy = 25, avant = 0;                 /* finesse pendant le mouvement */
let n = 0, nl = 0, pose = '', tirage = -1, t0 = 0, modele = null, objets = [], vitres = [], carte = null;
const U = { fond: { value: null }, bruit: { value: null }, led: { value: [] }, ledOn: { value: 0 }, piece: { value: 0 }, ombreSol: { value: null }, cadre: { value: null },
  baie: { value: null }, mur: { value: null }, soleil: { value: null }, phase: { value: 0 }, ecart: { value: 0 }, force: { value: 1 }, gain: { value: 1 }, net: { value: 0 }, f0: { value: 0 }, jour: { value: 1 }, cadreMonde: { value: null } };

const FX = {
  setRenderer(r) { R = r; },
  setMainCamera(c) { C = c; },
  setMainScene(s) {
    S = s; const base = s.queueRender;
    encore = () => base.call(s);
    s.queueRender = () => { n = 0; bouge = true; sym(mv, 'renderer').scaleStep = pas; encore(); };
  },

  setSize() {}, beforeRender() {},
  render() {
    if (lireDecor()) modele = null;
    if (!K || !S.background || !S.model) {
      /* on attend le rendu photo ; apres 4 s, ou s'il a echoue : rendu simple */
      R.autoClear = true; R.toneMapping = S.toneMapping;
      if (echec || performance.now() - debut > 4000) R.render(S, C);
      return;
    }
    /* la vue bouge : image moins fine si l'appareil ne tient pas 30 images
       par seconde ; a l'arret : pleine finesse, quel que soit l'appareil    */
    const t = performance.now(), rd = sym(mv, 'renderer');
    if (bouge && t - avant < 250) {
      moy += .2 * (t - avant - moy);
      if (moy > 36 && pas < 3) { pas++; moy = 26; } else if (moy < 18 && pas) { pas--; moy = 26; }
    }
    avant = bouge ? t : 0; rd.avgFrameDuration = 50; rd.lastStep = 3; rd.scaleStep = bouge ? pas : 0; bouge = false;
    R.getCurrentViewport(Vp);
    const w = Vp.z, h = Vp.w;
    if (!A || A.width !== w || A.height !== h) {
      if (A) { A.dispose(); B.dispose(); }
      A = new K.RT(w, h, { type: 1016, samples: MOBILE ? 2 : 4 });
      B = new K.RT(w, h, { type: 1016, depthBuffer: false, generateMipmaps: true, minFilter: 1008 });
      n = 0;
    }
    if (S.model !== modele) habiller();
    if (!n) t0 = t;
    U.fond.value = S.background; U.cadreMonde.value.copy(S.target.position);
    /* un seul verre visible compte pour toutes les faces du vitrage : reflet renforce */
    U.gain.value = reglage.gain; U.net.value = decor.nom === 'studio' ? 0 : 1; U.f0.value = decor.nom === 'jardin' ? .075 : .125;
    /* dans un mur : l'appareil s'expose pour la piece, ou pour la facade */
    const cz = (C.position.z - S.target.position.z) / C.position.length(); U.jour.value = U.piece.value ? Math.min(1, Math.max(0, .5 + 3 * cz)) : 1;

    /* ombres : refaites si les lampes ou le modele ont bouge, pas si seule la vue tourne */
    const p = mv.currentTime + '|' + mv.animationName + '|' + S.model.uuid, change = p !== pose;
    if (change) { pose = p; nl = 0; }
    if (change || tirage !== n) { poser(n); tirage = n; R.shadowMap.needsUpdate = true; }
    R.shadowMap.enabled = true; R.shadowMap.type = 0; R.shadowMap.autoUpdate = false;
    /* objectif : 6 mm de rayon d'ouverture, mise au point sur le produit */
    const far = C.far, near = C.near, pos = C.position.clone(), e = C.projectionMatrix.elements, f = Math.max(.1, pos.length());
    C.far = 120; C.near = Math.min(near, .05); C.updateProjectionMatrix();
    if (n) {
      const q = .006 * Math.sqrt(R2(n, .3819660112501051)), a = 2 * Math.PI * R2(n, .6180339887498949), m = C.matrixWorld.elements, dx = q * Math.cos(a), dy = q * Math.sin(a);
      C.position.x += m[0] * dx + m[4] * dy; C.position.y += m[1] * dx + m[5] * dy; C.position.z += m[2] * dx + m[6] * dy;
      e[8] += (R2(n, A1) - .5) * 2 / w - e[0] * dx / f; e[9] += (R2(n, A2) - .5) * 2 / h - e[5] * dy / f;
      C.projectionMatrixInverse.copy(C.projectionMatrix).invert(); C.updateMatrixWorld();
    }
    G.visible = true; if (S.shadow) S.shadow.visible = false;
    /* le fond est peint par notre propre voile, plus net que celui de three */
    const ciel = S.background; S.background = null;
    for (const [o, , deux] of vitres) { o.material = deux; o.geometry.groups = VITRE; }
    R.autoClear = true; R.setRenderTarget(A); R.render(S, C);
    for (const [o, m] of vitres) { o.material = m; o.geometry.groups = []; }
    S.background = ciel;
    U.gain.value = 1; U.net.value = U.f0.value = 0;             /* la vue reelle ne passe pas par ici : matieres d'origine */
    if (nl < IMAGES && !U.piece.value) ombrerSol();
    G.visible = false;
    C.position.copy(pos); C.far = far; C.near = near; C.updateProjectionMatrix(); C.updateMatrixWorld();
    R.autoClear = false;
    passe(quad.melange, A, B, 1 / (n + 1));
    R.toneMapping = S.toneMapping; quad.sortie.uniforms.eclat.value = reglage.eclat;
    passe(quad.sortie, B, null);
    if (++n < IMAGES && (n < 24 || t - t0 < 5000)) Promise.resolve().then(encore);
  },
};
function passe(mat, src, dst, a) {
  mat.uniforms.t.value = src.texture; if (a !== undefined) mat.uniforms.a.value = a;
  quad.material = mat; R.setRenderTarget(dst); R.render(quad, oeil);
}
/* part de ciel vue par chaque point du sol, moyennee dans une carte vue de
   dessus : elle reste juste quand la vue tourne                         */
function ombrerSol() {
  const caches = [...objets, K.ciel].filter(o => o.visible); for (const o of caches) o.visible = false;
  carte.sol.visible = true; U.phase.value = 1;
  R.setRenderTarget(carte.brut); R.render(G, carte.oeil);
  carte.sol.visible = false; U.phase.value = 0; for (const o of caches) o.visible = true;
  R.autoClear = false; passe(quad.melange, carte.brut, carte.moyenne, 1 / (++nl));
}

/* sondes d'ombre reparties sur le ciel, et lampes principales */
function poser(i) {
  const b = S.boundingBox, c = b.getCenter(S.size.clone()), s = S.size, ext = [s.x / 2 + .05, s.y / 2 + .05, s.z / 2 + .05];
  const place = (l, d) => {
    const D = 20, cam = l.shadow.camera;
    l.position.set(c.x + d[0] * D, c.y + d[1] * D, c.z + d[2] * D); l.target.position.copy(c);
    /* cadre serre : la boite du modele vue depuis la lumiere */
    const L = Math.hypot(d[0], d[2]) || 1e-4, r = [d[2] / L, 0, -d[0] / L], u = [-d[0] * d[1] / L, L, -d[2] * d[1] / L];
    const mx = Math.abs(r[0]) * ext[0] + Math.abs(r[2]) * ext[2], my = Math.abs(u[0]) * ext[0] + Math.abs(u[1]) * ext[1] + Math.abs(u[2]) * ext[2];
    cam.left = -mx; cam.right = mx; cam.top = my; cam.bottom = -my; cam.near = D - 9; cam.far = D + 9; cam.updateProjectionMatrix();
  };
  sondes.forEach((l, k) => {
    const j = i * SONDES + k, y = -.25 + 1.25 * R2(j, A1), a = 2 * Math.PI * R2(j, A2), r = Math.sqrt(1 - y * y);
    place(l, [r * Math.cos(a), y, r * Math.sin(a)]);
  });
  cles.forEach((l, k) => {
    const o = reglage.cles[k]; l.visible = !!o; if (!o) return;
    const rr = o.flou * Math.sqrt(i ? R2(i, A1) : 0), aa = 2 * Math.PI * R2(i, A2), d = [o.d[0] + rr * Math.cos(aa), o.d[1], o.d[2] + rr * Math.sin(aa)], L = Math.hypot(...d), u = d.map(v => v / L);
    l.intensity = o.v; l.color.setRGB(...(o.c || [1, 1, 1])); place(l, u);
    if (!k) { U.soleil.value.set(...u); U.force.value = o.v; }
  });
  G.updateMatrixWorld(true);
}

/* ------------------------------ matieres ------------------------------ */
function brancher(s, tete, lumieres, fin) {
  Object.assign(s.uniforms, U);
  s.vertexShader = s.vertexShader.replace('void main() {', 'varying vec3 vRepere, vNormale0, vLocal; uniform vec3 cadreMonde;\n#ifdef DECOR\nattribute float matiere; varying float vMat;\n#endif\nvoid main() {')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvLocal = transformed; vNormale0 = normal; vRepere = (modelMatrix*vec4(transformed, 1.)).xyz - cadreMonde;\n#ifdef DECOR\nvMat = matiere;\n#endif');
  s.fragmentShader = s.fragmentShader.replace('void main() {', (tete || '') + TETE).replace('#include <lights_fragment_maps>', lumieres);
  if (fin) s.fragmentShader = fin(s.fragmentShader);
}
/* vitrage clair, teinte ou reflechissant : deux dessins en fondu sur l'image,
   ce que le verre retient puis ce qu'il reflete. La transmission de three
   dessinerait toute la scene deux fois ; elle ne sert plus qu'au depoli.
   Un vitrage a toujours deux verres : chacun compte pour moitie.          */
const VITRE = [0, 1].map(i => ({ start: 0, count: Infinity, materialIndex: i }));
function vitrage(m) {
  const V3 = S.size.constructor, e = m.thickness / m.attenuationDistance, k = m.transmission * (1 - m.metalness), T = ['r', 'g', 'b'].map(c => Math.sqrt(k * m.color[c] * Math.pow(m.attenuationColor[c], e)));
  const voile = new K.Shader({ uniforms: { T: { value: new V3(...T) }, C: { value: m.color }, metal: { value: m.metalness }, f0: U.f0 }, transparent: true, depthWrite: false, blending: 5, blendSrc: 200, blendDst: 202,
    vertexShader: 'varying vec3 a, b; void main(){ vec4 p = modelViewMatrix*vec4(position, 1.); a = normalMatrix*normal; b = -p.xyz; gl_Position = projectionMatrix*p; }',
    fragmentShader: 'uniform vec3 T, C; uniform float metal, f0; varying vec3 a, b; void main(){ vec3 F = mix(vec3(f0), C, metal); gl_FragColor = vec4(T*(1. - .5*(F + (1. - F)*pow(1. - clamp(dot(normalize(a), normalize(b)), 0., 1.), 5.))), 1.); }' });
  const reflet = m.clone(), reste = { value: .5 * (1 - m.transmission) };
  Object.assign(reflet, { transmission: 0, transparent: true, depthWrite: false, blending: 5, blendSrc: 201, blendDst: 201 });
  verrer(reflet, s => { s.uniforms.reste = reste; });
  return [voile, reflet];
}
function verrer(m, plus) {
  m.defines = Object.assign({}, m.defines, { VERRE: 1 });
  m.onBeforeCompile = s => { brancher(s, 'uniform float reste;\n', PRODUIT, t => t
    .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nif(f0 > 0.) material.specularColor = mix(vec3(f0), diffuseColor.rgb, metalnessFactor);')
    .replace('#include <transmission_fragment>', '#ifdef USE_TRANSMISSION\n#include <transmission_fragment>\n#else\ntotalDiffuse *= reste; totalSpecular *= .5;\n#endif')); if (plus) plus(s); };
  m.customProgramCacheKey = () => 'verre';
}
/* peinture : grain de poudre tres fin, il s'efface tout seul de loin */
const GRAIN = `#include <clearcoat_normal_fragment_maps>
{ vec3 a = abs(vNormale0); vec2 q = a.x > .7 ? vLocal.yz : a.y > .7 ? vLocal.xz : vLocal.xy;
  vec3 g = (texture2D(bruit, q*6.).rgb + .5*texture2D(bruit, q*2.3 + .4).rgb - .75)*.032*saturate(1.6*dot(normal, normalize(vViewPosition)));
  normal = normalize(normal + g);
  #ifdef USE_CLEARCOAT
  clearcoatNormal = normal;
  #endif
}`;
function habiller() {
  modele = S.model; modele.updateWorldMatrix(true, true);
  const bandes = []; vitres = [];
  modele.traverse(o => {
    if (!o.isMesh) return;
    const m = o.material, verre = m.transmission > 0 || m.transparent, peint = /^(alu|alu_ext|panneau)$/.test(m.name);
    o.castShadow = !verre; o.receiveShadow = true;
    if (m.name === 'led' && m.emissive.r > 0) bandes.push(o);
    if (m.transmission > 0 && m.roughness < .2) { vitres.push([o, m, m.rendu = m.rendu || vitrage(m)]); return; }
    if (m.rendu) return;
    m.rendu = true; m.shadowSide = 1;
    if (m.transmission > 0) verrer(m);
    else {
      m.onBeforeCompile = s => brancher(s, '', PRODUIT, peint && (t => t.replace('#include <clearcoat_normal_fragment_maps>', GRAIN)));
      m.customProgramCacheKey = () => 'rendu' + (peint ? 'p' : '');
    }
    m.needsUpdate = true;
  });
  /* points lumineux le long des bandes de LED */
  U.ledOn.value = bandes.length ? 1 : 0;
  if (bandes.length) {
    const T = [];
    for (const o of bandes) { const p = o.geometry.attributes.position, x = o.geometry.index, v = S.size.clone();
      for (let i = 0; i < x.count; i += 6) { const q = []; for (let k = 0; k < 6; k++) { v.fromBufferAttribute(p, x.getX(i + k)).applyMatrix4(o.matrixWorld).sub(S.target.position); q.push(v.toArray()); }
        const mn = [0, 1, 2].map(a => Math.min(...q.map(e => e[a]))), mx = [0, 1, 2].map(a => Math.max(...q.map(e => e[a])));
        if (mx[1] - mn[1] < 1e-4) T.push([mn, mx]); } }
    const bas = T.filter((_, i) => i % 2 === 0), long = b => Math.max(b[1][0] - b[0][0], b[1][2] - b[0][2]), tot = bas.reduce((s, b) => s + long(b), 0);
    for (let i = 0; i < NLED; i++) {
      let d = (i + .5) / NLED * tot, b = bas[0]; for (b of bas) { if (d <= long(b)) break; d -= long(b); }
      const t = d / long(b), ax = b[1][0] - b[0][0] > b[1][2] - b[0][2] ? 0 : 2, q = [0, 1, 2].map(a => a === ax ? b[0][a] + t * (b[1][a] - b[0][a]) : (b[0][a] + b[1][a]) / 2);
      U.led.value[i].set(q[0], q[1], q[2], 1.9 * tot / NLED);
    }
  }
  batir();
  n = nl = 0; pose = '';
}

/* ------------------------------- decors -------------------------------
   Des rectangles d'axes, chacun avec son numero de matiere.             */
function face(L, ax, s, v, u0, u1, w0, w1, m) {
  const P = (u, w) => ax === 0 ? [v, w, u] : ax === 1 ? [u, v, w] : [u, w, v];
  const q = [P(u0, w0), P(u1, w0), P(u1, w1), P(u0, w1)];
  const e = (i, j) => q[j].map((x, a) => x - q[i][a]), a = e(0, 1), b = e(0, 3), i = (ax + 1) % 3, j = (ax + 2) % 3;
  if ((a[i] * b[j] - a[j] * b[i]) * s < 0) q.reverse();
  const nn = [0, 0, 0]; nn[ax] = s; L.push([q, nn, m]);
}
function pave(L, x0, x1, y0, y1, z0, z1, m, dessus) {
  face(L, 0, -1, x0, z0, z1, y0, y1, m); face(L, 0, 1, x1, z0, z1, y0, y1, m); face(L, 1, -1, y0, x0, x1, z0, z1, m);
  face(L, 1, 1, y1, x0, x1, z0, z1, dessus === undefined ? m : dessus); face(L, 2, -1, z0, x0, x1, y0, y1, m); face(L, 2, 1, z1, x0, x1, y0, y1, m);
}
function maillage(L, ombre) {
  const p = [], nn = [], m = [], x = [];
  L.forEach(([q, o, k], i) => { for (const v of q) { p.push(...v); nn.push(...o); m.push(k); } x.push(4 * i, 4 * i + 1, 4 * i + 2, 4 * i, 4 * i + 2, 4 * i + 3); });
  const g = new K.Geo(); g.setIndex(x);
  g.setAttribute('position', new K.Attr(p, 3)); g.setAttribute('normal', new K.Attr(nn, 3)); g.setAttribute('matiere', new K.Attr(m, 1));
  const o = new K.Mesh(g, K.matiereDecor); o.castShadow = !!ombre; o.receiveShadow = true; o.frustumCulled = false; o.userData.noHit = true;
  G.add(o); return o;
}
function batir() {
  for (const o of objets) { G.remove(o); o.geometry.dispose(); }
  const b = S.boundingBox, L = [], M = [], o = decor, F = 45;
  let y = b.min.y;
  U.piece.value = 0;
  if (o.nom === 'mur' && o.l && o.h) {
    const X = o.l / 2, H = o.h, D = (o.d || .06) / 2, libre = 2.2 - H, a = o.allege !== undefined ? o.allege : libre < .25 ? 0 : Math.min(1.1, libre);
    const ze = -D - .07, zi = Math.max(ze + .25, D + .10), yp = Math.max(2.75 - a, H + .25), xp = X + 1.7, zf = zi + 5.4, haut = yp + .55;
    for (const [z, s, m, e, t] of [[ze, -1, 5, 9, haut], [zi, 1, 4, xp, yp]]) {
      face(M, 2, s, z, -e, -X, -a, t, m); face(M, 2, s, z, X, e, -a, t, m); face(M, 2, s, z, -X, X, H, t, m); if (a) face(M, 2, s, z, -X, X, -a, 0, m);
    }
    for (const [z0, z1, m] of [[ze, 0, 5], [0, zi, 4]]) { face(M, 0, 1, -X, z0, z1, 0, H, m); face(M, 0, -1, X, z0, z1, 0, H, m); face(M, 1, -1, H, -X, X, z0, z1, m); if (a) face(M, 1, 1, -.02, -X, X, z0, z1, m); }
    if (a) { pave(L, -X - .05, X + .05, -.034, -.001, D - .004, zi + .035, 6); pave(L, -X - .05, X + .05, -.045, -.004, ze - .045, -D + .004, 6); }
    face(L, 1, 1, -a, -xp, xp, 0, zf, 3); face(L, 1, -1, yp, -xp, xp, zi, zf, 7);
    face(L, 0, 1, -xp, zi, zf, -a, yp, 4); face(L, 0, -1, xp, zi, zf, -a, yp, 4); face(L, 2, -1, zf, -xp, xp, -a, yp, 4);
    for (const [x0, x1] of a ? [[-xp, xp]] : [[-xp, -X - .004], [X + .004, xp]]) pave(L, x0, x1, -a, -a + .09, zi, zi + .014, 7);
    pave(L, -9.05, 9.05, haut, haut + .06, ze - .05, ze + .35, 6);
    pave(L, -9, 9, -a - .14, -a - .004, ze - 3.2, 0, 6, 1); face(L, 1, 1, -a - .14, -F, F, -F, F, 2);
    U.piece.value = 1; U.baie.value.set(-X, X, 0, H); U.mur.value.set(ze, zi, -a, yp); U.ecart.value = xp; y = -a;
  } else if (o.nom === 'jardin') {
    /* pergola : terrasse a fleur de pelouse ; garde-corps : terrasse a l'etage */
    const x = b.max.x + (o.bord ? 7 : 5), x0 = o.bord ? -x : b.min.x - 1.5, z0 = o.bord || b.min.z - 1.5, z1 = b.max.z + 9, m = o.bord ? 2.9 : .03;
    pave(L, x0, x, -.045, 0, z0, z1, 6, 1); if (o.bord) pave(L, x0, x, -m, -.045, z0 + .03, z1, 5); face(L, 1, 1, -m, -F, F, -F, F, 2); y = 0;
  } else face(L, 1, 1, y - .001, -F, F, -F, F, 0);
  objets = [maillage(L)]; if (M.length) objets.push(maillage(M, true));
  /* carte d'ombre du sol : le produit et 2,5 m autour */
  if (carte) { G.remove(carte.sol); carte.sol.geometry.dispose(); }
  const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2, rx = (b.max.x - b.min.x) / 2 + 2.5, rz = (b.max.z - b.min.z) / 2 + 2.5, Q = [];
  face(Q, 1, 1, y, cx - rx, cx + rx, cz - rz, cz + rz, 1);
  carte = carte || { brut: new K.RT(MOBILE ? 512 : 1024, MOBILE ? 512 : 1024, { type: 1016, depthBuffer: false }), moyenne: new K.RT(MOBILE ? 512 : 1024, MOBILE ? 512 : 1024, { type: 1016, depthBuffer: false }) };
  carte.sol = maillage(Q); carte.sol.material = K.matiereCarte; carte.sol.visible = false;
  carte.oeil = new K.Ortho(-rx, rx, rz, -rz, .1, 20); carte.oeil.rotation.x = -Math.PI / 2;
  carte.oeil.position.set(cx + S.target.position.x, y + 10 + S.target.position.y, cz + S.target.position.z); carte.oeil.updateMatrixWorld();
  U.cadre.value.set(cx, cz, .5 / rx, .5 / rz); U.ombreSol.value = carte.moyenne.texture;
}
function bruit() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), d = g.createImageData(256, 256);
  let s = 1; for (let i = 0; i < d.data.length; i++) { s = (s * 48271) % 2147483647; d.data[i] = i % 4 === 3 ? 255 : (s >> 8) & 255; }
  g.putImageData(d, 0, 0);
  const t = new K.Texture(c); t.wrapS = t.wrapT = 1000; t.minFilter = 1008; t.magFilter = 1006; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

/* les classes three.js viennent des objets de la scene : <model-viewer>
   ne les publie pas                                                     */
async function preparer() {
  const ombre = S && S.shadow;
  if (!ombre || !ombre.renderTarget || !(R.extensions.has('EXT_color_buffer_float') || R.extensions.has('EXT_color_buffer_half_float'))) throw new Error('rendu photo indisponible');
  const g = await sym(mv, 'renderer').loader.load('data:model/gltf+json,' + encodeURIComponent(JSON.stringify({ asset: { version: '2.0' }, extensionsUsed: ['KHR_lights_punctual', 'KHR_materials_clearcoat'],
    extensions: { KHR_lights_punctual: { lights: [{ type: 'directional' }] } }, nodes: [{ extensions: { KHR_lights_punctual: { light: 0 } } }], scenes: [{ nodes: [0] }], scene: 0 })), mv, () => {});
  let Lumiere; g.scene.traverse(o => { if (o.isDirectionalLight) Lumiere = o.constructor; });
  let Matiere; S.model.traverse(o => { if (o.isMesh && o.material.isMeshPhysicalMaterial) Matiere = o.material.constructor; });
  const Plane = ombre.floor.geometry.constructor, k = { RT: ombre.renderTarget.constructor, Ortho: ombre.camera.constructor, Shader: ombre.horizontalBlurMaterial.constructor,
    Mesh: ombre.floor.constructor, Geo: Object.getPrototypeOf(Plane), Attr: new Plane(1, 1).attributes.position.constructor, Vide: S.target.constructor,
    Texture: Object.getPrototypeOf(ombre.renderTarget.texture).constructor };
  Vp = ombre.renderTarget.viewport.clone();
  G = new k.Vide(); G.visible = false; S.target.add(G);
  const creer = (v, taille) => { const l = new Lumiere(0xffffff, v); l.castShadow = true; l.shadow.mapSize.set(taille, taille); G.add(l, l.target); return l; };
  for (let i = 0; i < SONDES; i++) sondes.push(creer(-1, CARTE));
  cles = [creer(1, 2048), creer(1, CARTE)];
  const V3 = S.size.constructor, V4 = Vp.constructor;
  U.soleil.value = new V3(); U.cadreMonde.value = new V3(); for (const c of ['cadre', 'baie', 'mur']) U[c].value = new V4(0, 1, 0, 1);
  U.led.value = Array.from({ length: NLED }, () => new V4());
  K = k; U.bruit.value = bruit();
  const matiere = () => { const m = new Matiere({ roughness: .5 }); m.defines = Object.assign({}, m.defines, { DECOR: 1 }); m.shadowSide = 1; m.customProgramCacheKey = () => 'decor';
    m.onBeforeCompile = s => brancher(s, 'uniform vec3 cadreMonde;\n', VISIBLE, t => t.replace('float omb = 0.;', DECOR + 'float omb = 0.;').replace('#include <opaque_fragment>', DECOR_FIN)); return m; };
  k.matiereDecor = matiere(); k.matiereCarte = matiere();
  k.ciel = new k.Mesh(new Plane(2, 2), new k.Shader({ uniforms: { fond: U.fond, piece: U.piece, jour: U.jour }, depthWrite: false,
    vertexShader: 'varying vec3 d; void main(){ vec4 v = inverse(projectionMatrix)*vec4(position.xy, 1., 1.); d = mat3(inverse(viewMatrix))*v.xyz/v.w; gl_Position = vec4(position.xy, 1., 1.); }',
    fragmentShader: `#include <common>
      uniform sampler2D fond; uniform float piece, jour; varying vec3 d; ${LOINTAIN}
      void main(){ gl_FragColor = vec4(lointain(normalize(d))*(piece > .5 ? mix(1., 1.25, jour) : 1.), 1.); }` }));
  k.ciel.frustumCulled = false; k.ciel.renderOrder = 1; k.ciel.userData.noHit = true; G.add(k.ciel);
  const vs = 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0., 1.); }';
  quad = new k.Mesh(new Plane(2, 2)); quad.frustumCulled = false; oeil = new k.Ortho(-1, 1, 1, -1, 0, 1);
  quad.melange = new k.Shader({ uniforms: { t: { value: null }, a: { value: 1 } }, vertexShader: vs, transparent: true, depthTest: false, depthWrite: false,
    fragmentShader: 'uniform sampler2D t; uniform float a; varying vec2 v; void main(){ gl_FragColor = vec4(texture2D(t, v).rgb, a); }' });
  /* sortie : leger halo des hautes lumieres (niveaux flous de l'image), courbe photo, trame */
  quad.sortie = new k.Shader({ uniforms: { t: { value: null }, eclat: { value: 0 } }, vertexShader: vs, depthTest: false, depthWrite: false,
    fragmentShader: `uniform sampler2D t; uniform float eclat; varying vec2 v;
      void main(){ vec3 c = texture2D(t, v).rgb, h = vec3(0.); vec2 px = 1./vec2(textureSize(t, 0));
        for(int l = 3; l < 7; l++){ vec2 d = px*exp2(float(l))*.75; h += textureLod(t, v + d, float(l)).rgb + textureLod(t, v - d, float(l)).rgb + textureLod(t, v + vec2(d.x, -d.y), float(l)).rgb + textureLod(t, v + vec2(-d.x, d.y), float(l)).rgb; }
        gl_FragColor = vec4(mix(c, h/16., eclat), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += (fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5)/255.; }` });
  S.queueRender();
}
lireDecor();
let essai = false;
mv.addEventListener('load', () => {
  if (essai) return; essai = true;
  preparer().catch(e => { echec = true; K = null; if (G) G.visible = false; console.error('rendu', e); S && S.queueRender(); });
});
if (mv.registerEffectComposer) mv.registerEffectComposer(FX);

})();

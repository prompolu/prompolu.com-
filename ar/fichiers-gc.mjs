/* Fichiers tout prets du garde-corps S80B (models-gc/), pour les telephones
   qui ne savent pas afficher le modele en direct : memes cotes et memes
   matieres que la page, prises dans gardecorps.js et garde-corps/index.html.

     node ar/fichiers-gc.mjs [dossier]      (macOS : usdcat et usdzip d'Apple)

   2 remplissages x 5 longueurs : 6 finitions en .glb (Android), 7 en .usdz
   (iPhone). A relancer apres tout changement de gardecorps.js.             */
import vm from 'node:vm';
import { execFile } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const ici = dirname(fileURLToPath(import.meta.url)), sortie = resolve(process.argv[2] || join(ici, 'models-gc'));
const lancer = promisify(execFile);

/* le generateur tel qu'il tourne dans la page */
let dernier;
const fenetre = {}, ctx = vm.createContext({ window: fenetre, TextEncoder, URL: { createObjectURL: (b) => ((dernier = b), '') },
  Blob: class { constructor(p) { this.octets = Buffer.concat(p.map((x) => Buffer.from(x.buffer, x.byteOffset, x.byteLength))); this.size = this.octets.length; } } });
vm.runInContext(readFileSync(join(ici, 'gardecorps.js'), 'utf8'), ctx);
const { GardeCorps, K3 } = fenetre;
const page = readFileSync(join(ici, 'garde-corps', 'index.html'), 'utf8');
const liste = (nom) => vm.runInNewContext(page.match(new RegExp(`const ${nom} *= (\\[[\\s\\S]*?\\]);`))[1]);
const FINITIONS = liste('FINISHES').map((f) => ({ id: f.id, lin: K3.hexLin(f.hex), m: f.m, r: f.r, glb: true }));
FINITIONS.push({ id: 'bronze-anodise', lin: [0.0667, 0.0431, 0.0235], m: 0.85, r: 0.32 });
const LONGUEURS = liste('AR_LEN'), HAUTEUR = 1.1, VERRE = liste('TINTS')[0].ar;

function modele(remplissage, cm, f) {
  GardeCorps.make({ system: 's80b', length: cm / 100, height: HAUTEUR, glass: '88.4', infill: remplissage, handrail: true, recessed: false, led: false },
    f, null, { lin: VERRE.lin, r: VERRE.r, tr: 0, att: [1, 1, 1], dist: 1 }, false);
  const b = dernier.octets, n = b.readUInt32LE(12), g = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(28 + n);
  /* le verre passe en transparence simple, comme dans la vue reelle de la page */
  for (const m of g.materials) if (m.name === 'verre') {
    delete m.extensions; m.alphaMode = 'BLEND';
    m.pbrMetallicRoughness = { baseColorFactor: [...VERRE.lin, VERRE.a], metallicFactor: 0, roughnessFactor: VERRE.r };
  }
  const lire = (i) => { const a = g.accessors[i], v = g.bufferViews[a.bufferView], T = a.componentType === 5126 ? Float32Array : Uint32Array, k = a.count * (a.type === 'VEC3' ? 3 : 1);
    return new T(bin.buffer.slice(bin.byteOffset + v.byteOffset, bin.byteOffset + v.byteOffset + k * 4)); };
  return { g, pieces: g.meshes[0].primitives.map((p) => ({ mat: g.materials[p.material], pos: lire(p.attributes.POSITION), nor: lire(p.attributes.NORMAL), idx: lire(p.indices) })) };
}
const bornes = (pos) => [Math.min, Math.max].map((f) => [0, 1, 2].map((c) => { let v = pos[c]; for (let i = c; i < pos.length; i += 3) v = f(v, pos[i]); return v; }));

function glb({ pieces }) {
  const vues = [], acces = [], morceaux = []; let o = 0;
  const poser = (t, cible, a) => { const b = Buffer.from(t.buffer, t.byteOffset, t.byteLength), v = Buffer.alloc((4 - (b.length % 4)) % 4);
    vues.push({ buffer: 0, byteOffset: o, byteLength: b.length, target: cible }); morceaux.push(b, v); o += b.length + v.length; return acces.push({ bufferView: vues.length - 1, ...a }) - 1; };
  const primitives = pieces.map((p, i) => { const [min, max] = bornes(p.pos), n = p.pos.length / 3;
    if (n > 65535) throw new Error('trop de sommets pour des indices courts');
    return { attributes: { POSITION: poser(p.pos, 34962, { componentType: 5126, count: n, type: 'VEC3', min, max }), NORMAL: poser(p.nor, 34962, { componentType: 5126, count: n, type: 'VEC3' }) },
      indices: poser(Uint16Array.from(p.idx), 34963, { componentType: 5123, count: p.idx.length, type: 'SCALAR' }), material: i }; });
  const json = Buffer.from(JSON.stringify({ asset: { version: '2.0', generator: 'prompolu garde-corps' }, extensionsUsed: [...new Set(pieces.flatMap((p) => Object.keys(p.mat.extensions || {})))],
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'garde-corps', mesh: 0 }], meshes: [{ primitives }], materials: pieces.map((p) => p.mat), accessors: acces, bufferViews: vues, buffers: [{ byteLength: o }] }));
  const j = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, ' ')]), bin = Buffer.concat(morceaux), u = (...v) => Buffer.from(Uint32Array.from(v).buffer);
  return Buffer.concat([u(0x46546c67, 2, 28 + j.length + bin.length, j.length, 0x4e4f534a), j, u(bin.length, 0x004e4942), bin]);
}

const nb = (v) => String(+v.toFixed(5)), triplets = (t) => { const s = []; for (let i = 0; i < t.length; i += 3) s.push(`(${nb(t[i])}, ${nb(t[i + 1])}, ${nb(t[i + 2])})`); return s.join(', '); };
function usda({ pieces }) {
  const ext = pieces.map((p) => bornes(p.pos)), tout = [0, 1].map((k) => [0, 1, 2].map((c) => (k ? Math.max : Math.min)(...ext.map((e) => e[k][c]))));
  return `#usda 1.0
(
    defaultPrim = "Root"
    metersPerUnit = 1
    upAxis = "Y"
)

def Xform "Root" (
    kind = "component"
)
{
    float3[] extentsHint = [${triplets(tout.flat())}]
    custom token preliminary:anchoring:type = "plane"
    custom token preliminary:planeAnchoring:alignment = "horizontal"

${pieces.map((p, i) => `    def Mesh "${p.mat.name}" (
        prepend apiSchemas = ["MaterialBindingAPI"]
    )
    {
        float3[] extent = [${triplets(ext[i].flat())}]
        int[] faceVertexCounts = [${Array(p.idx.length / 3).fill(3).join(', ')}]
        int[] faceVertexIndices = [${p.idx.join(', ')}]
        rel material:binding = </Root/Materials/${p.mat.name}>
        normal3f[] normals = [${triplets(p.nor)}] (
            interpolation = "vertex"
        )
        point3f[] points = [${triplets(p.pos)}]
        uniform token subdivisionScheme = "none"
    }
`).join('')}
    def Scope "Materials"
    {
${pieces.map(({ mat }) => { const q = mat.pbrMetallicRoughness, c = q.baseColorFactor, v = (mat.extensions || {}).KHR_materials_clearcoat;
    return `        def Material "${mat.name}"
        {
            token outputs:surface.connect = </Root/Materials/${mat.name}/surface.outputs:surface>

            def Shader "surface"
            {
                uniform token info:id = "UsdPreviewSurface"
                color3f inputs:diffuseColor = (${c.slice(0, 3).map(nb).join(', ')})
                float inputs:metallic = ${q.metallicFactor}
                float inputs:roughness = ${q.roughnessFactor}
                float inputs:opacity = ${c[3]}
${v ? `                float inputs:clearcoat = ${v.clearcoatFactor}
                float inputs:clearcoatRoughness = ${v.clearcoatRoughnessFactor}
` : ''}                token outputs:surface
            }
        }
`; }).join('')}    }
}
`;
}

mkdirSync(sortie, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'gc-')), travaux = []; let n = 0, poids = 0;
for (const remplissage of ['barreaudage', 'mixte']) for (const cm of LONGUEURS) for (const f of FINITIONS) {
  const nom = `gc-s80b-${remplissage}-${cm}-${f.id}`, m = modele(remplissage, cm, f);
  if (f.glb) { const b = glb(m); writeFileSync(join(sortie, `${nom}.glb`), b); n++; poids += b.length; }
  travaux.push(async () => {
    writeFileSync(join(tmp, `${nom}.usda`), usda(m));
    await lancer('/usr/bin/usdcat', [`${nom}.usda`, '-o', `${nom}.usdc`], { cwd: tmp });
    rmSync(join(sortie, `${nom}.usdz`), { force: true });
    await lancer('/usr/bin/usdzip', [join(sortie, `${nom}.usdz`), `${nom}.usdc`], { cwd: tmp });
    n++; poids += readFileSync(join(sortie, `${nom}.usdz`)).length;
  });
}
await Promise.all(Array.from({ length: 4 }, async () => { for (let t; (t = travaux.shift()); ) await t(); }));
rmSync(tmp, { recursive: true, force: true });
console.log(`${n} fichiers, ${(poids / 1048576).toFixed(1)} Mo, dans ${sortie}`);

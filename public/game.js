import * as THREE from "three";
import { Sky } from "three/addons/objects/Sky.js";

/* =====================================================================
   Farm Simulator HD — klien
   ===================================================================== */
const $ = id => document.getElementById(id);
const socket = io();
function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36) + "xxxx").replace(/[^A-Za-z0-9-]/g, "").slice(0, 40);

/* ---------- Identitas & penyimpanan lokal ---------- */
const tabId = sessionStorage.getItem("farm_tab") || rid();
sessionStorage.setItem("farm_tab", tabId);
function getPid() {
  const guest = sessionStorage.getItem("farm_pid_guest");
  if (guest) return guest;
  let p = localStorage.getItem("farm_pid");
  if (!p) { p = rid(); localStorage.setItem("farm_pid", p); }
  return p;
}
const readJSON = (k, def = null) => { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } };

/* ---------- Renderer & kualitas ---------- */
const QUALITY = {
  low: { pr: 1, shadow: 1024, grass: 1500, aniso: 2 },
  mid: { pr: Math.min(devicePixelRatio || 1, 1.75), shadow: 2048, grass: 4500, aniso: 4 },
  hd:  { pr: Math.min(Math.max(devicePixelRatio || 1, 1.5), 2.5), shadow: 4096, grass: 9000, aniso: 16 }
};
let quality = localStorage.getItem("farm_quality");
if (!QUALITY[quality]) quality = matchMedia("(pointer: coarse)").matches ? "mid" : "hd";

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xbfdcf0, 45, 135);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.3, 5000);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.72;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$("game").appendChild(renderer.domElement);

// Langit fisik + cahaya matahari
const sky = new Sky(); sky.scale.setScalar(4000); scene.add(sky);
const su = sky.material.uniforms;
su.turbidity.value = 3; su.rayleigh.value = 1.3; su.mieCoefficient.value = 0.004; su.mieDirectionalG.value = 0.8;
const sunDir = new THREE.Vector3(-0.45, 0.62, 0.35).normalize();
su.sunPosition.value.copy(sunDir);

scene.add(new THREE.HemisphereLight(0xcfe8ff, 0x6a8f4a, 1.15));
const sun = new THREE.DirectionalLight(0xfff2d6, 3);
sun.position.copy(sunDir).multiplyScalar(60);
sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 140 });
sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.03;
scene.add(sun);

/* ---------- Cache geometri/material & tekstur prosedural ---------- */
const geoCache = {}, matCache = {};
const G = (k, f) => geoCache[k] || (geoCache[k] = f());
const M = (c, o) => { const k = c + (o ? JSON.stringify(o) : ""); return matCache[k] || (matCache[k] = new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, ...o })); };
function mesh(parent, geo, mat, x = 0, y = 0, z = 0, o = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (o.s) m.scale.set(...o.s);
  if (o.r) m.rotation.set(...o.r);
  m.castShadow = o.cast !== false; m.receiveShadow = !!o.recv;
  parent.add(m); return m;
}
const aniTex = [];
function canvasTex(size, draw, repeat) {
  const c = document.createElement("canvas"); c.width = c.height = size;
  draw(c.getContext("2d"), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat);
  t.colorSpace = THREE.SRGBColorSpace;
  aniTex.push(t); return t;
}
const grassTex = canvasTex(512, (c, s) => {
  const r = rng(7);
  c.fillStyle = "#68a84a"; c.fillRect(0, 0, s, s);
  for (let i = 0; i < 40; i++) { c.fillStyle = `rgba(${r() < .5 ? "255,255,190" : "20,80,30"},.05)`; c.beginPath(); c.arc(r() * s, r() * s, 20 + r() * 50, 0, 7); c.fill(); }
  for (let i = 0; i < 11000; i++) {
    c.fillStyle = `rgba(${30 + r() * 60 | 0},${110 + r() * 90 | 0},${30 + r() * 40 | 0},.4)`;
    c.fillRect(r() * s, r() * s, 1 + r() * 1.6, 2 + r() * 5);
  }
}, 56);
const soilTex = canvasTex(256, (c, s) => {
  const r = rng(11);
  c.fillStyle = "#7a4b2a"; c.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 32) {
    const g = c.createLinearGradient(0, y, 0, y + 32);
    g.addColorStop(0, "rgba(0,0,0,.28)"); g.addColorStop(.35, "rgba(0,0,0,0)"); g.addColorStop(.7, "rgba(255,220,170,.1)"); g.addColorStop(1, "rgba(0,0,0,.28)");
    c.fillStyle = g; c.fillRect(0, y, s, 32);
  }
  for (let i = 0; i < 2600; i++) {
    c.fillStyle = r() < .5 ? "rgba(40,20,8,.35)" : "rgba(200,150,100,.25)";
    c.fillRect(r() * s, r() * s, 1 + r() * 2.5, 1 + r() * 2.5);
  }
}, 1);

/* ---------- Lingkungan ---------- */
const ground = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

// Jalan tanah menuju gerbang & lumbung
const dirt = M(0xcdb27c, { roughness: 1 });
mesh(scene, G("pathA", () => new THREE.BoxGeometry(2.6, .06, 16)), dirt, 0, .03, 17, { cast: false, recv: true });
mesh(scene, G("pathB", () => new THREE.BoxGeometry(18, .06, 2.4)), dirt, -10, .03, 9.4, { cast: false, recv: true });
mesh(scene, G("pathC", () => new THREE.BoxGeometry(2.4, .06, 18)), dirt, -17, .03, 0, { cast: false, recv: true });

// Pagar
(function buildFence() {
  const H = 8.6, step = (2 * 8.6) / 10, wood = M(0x9c7040), rail = M(0xb48650);
  const posts = [];
  for (let v = -H; v <= H + 0.01; v += step) {
    posts.push([v, -H], [v, H], [-H, v], [H, v]);
  }
  const filtered = posts.filter(([x, z]) => !(z === H && Math.abs(x) < 1.7));
  const inst = new THREE.InstancedMesh(G("post", () => new THREE.BoxGeometry(.2, 1.15, .2)), wood, filtered.length);
  const m4 = new THREE.Matrix4();
  filtered.forEach(([x, z], i) => { m4.makeTranslation(x, .575, z); inst.setMatrixAt(i, m4); });
  inst.castShadow = true; scene.add(inst);
  const rg = len => G("rail" + len, () => new THREE.BoxGeometry(len, .1, .06));
  for (const y of [.45, .85]) {
    mesh(scene, rg(H * 2), rail, 0, y, -H);
    const seg = H - 1.7;
    mesh(scene, rg(seg), rail, -(H + 1.7) / 2, y, H);
    mesh(scene, rg(seg), rail, (H + 1.7) / 2, y, H);
    mesh(scene, rg(H * 2), rail, -H, y, 0, { r: [0, Math.PI / 2, 0] });
    mesh(scene, rg(H * 2), rail, H, y, 0, { r: [0, Math.PI / 2, 0] });
  }
})();

// Lumbung
const barn = new THREE.Group(); barn.position.set(-17, 0, -9); scene.add(barn);
mesh(barn, G("barnBody", () => new THREE.BoxGeometry(6, 4, 5)), M(0xb23f2e), 0, 2, 0, { recv: true });
{
  const roofM = M(0x5a2f2a);
  const panel = G("roofP", () => new THREE.BoxGeometry(3.8, .26, 5.7));
  mesh(barn, panel, roofM, -1.55, 4.9, 0, { r: [0, 0, 0.54] });
  mesh(barn, panel, roofM, 1.55, 4.9, 0, { r: [0, 0, -0.54] });
  const tri = new THREE.Shape(); tri.moveTo(-3, 0); tri.lineTo(3, 0); tri.lineTo(0, 1.8); tri.closePath();
  const triG = G("gable", () => new THREE.ExtrudeGeometry(tri, { depth: .12, bevelEnabled: false }));
  mesh(barn, triG, M(0xb23f2e), 0, 4, 2.44);
  mesh(barn, triG, M(0xb23f2e), 0, 4, -2.56);
  mesh(barn, G("door", () => new THREE.BoxGeometry(2.2, 2.8, .12)), M(0x7a3a28), 0, 1.4, 2.54);
  const trim = M(0xf4efe2);
  const bar = G("trimBar", () => new THREE.BoxGeometry(2.8, .14, .1));
  mesh(barn, bar, trim, 0, 1.4, 2.62, { r: [0, 0, 0.84] });
  mesh(barn, bar, trim, 0, 1.4, 2.62, { r: [0, 0, -0.84] });
  mesh(barn, G("trimV", () => new THREE.BoxGeometry(.14, 2.9, .1)), trim, -1.1, 1.4, 2.62);
  mesh(barn, G("trimV", () => new THREE.BoxGeometry(.14, 2.9, .1)), trim, 1.1, 1.4, 2.62);
  mesh(barn, G("win", () => new THREE.BoxGeometry(1, 1, .1)), M(0xf4efe2), 0, 5.1, 2.6, { s: [.8, .8, 1] });
}
// Silo
const silo = new THREE.Group(); silo.position.set(-22, 0, -8); scene.add(silo);
mesh(silo, G("siloB", () => new THREE.CylinderGeometry(1.4, 1.4, 7, 20)), M(0xc8ccd0, { metalness: .3, roughness: .5 }), 0, 3.5, 0);
mesh(silo, G("siloT", () => new THREE.SphereGeometry(1.4, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2)), M(0x8d949a, { metalness: .4, roughness: .4 }), 0, 7, 0);

// Kincir angin
const windmill = new THREE.Group(); windmill.position.set(17, 0, -12); scene.add(windmill);
mesh(windmill, G("wmT", () => new THREE.CylinderGeometry(.9, 1.6, 7, 10)), M(0xe8dcc0), 0, 3.5, 0);
mesh(windmill, G("wmR", () => new THREE.ConeGeometry(1.2, 1.6, 10)), M(0x8a4b2e), 0, 7.8, 0);
const blades = new THREE.Group(); blades.position.set(0, 6.6, 1.3); windmill.add(blades);
mesh(blades, G("hub", () => new THREE.SphereGeometry(.28, 12, 10)), M(0x5a3b24), 0, 0, 0);
for (let i = 0; i < 4; i++) {
  const arm = new THREE.Group(); arm.rotation.z = i * Math.PI / 2; blades.add(arm);
  mesh(arm, G("blade", () => new THREE.BoxGeometry(.7, 3.4, .06)), M(0xf2ead6), 0, 1.9, 0);
}

// Kolam
const pond = new THREE.Group(); pond.position.set(14, 0, 9); scene.add(pond);
const water = new THREE.Mesh(new THREE.CircleGeometry(3.6, 40), new THREE.MeshPhysicalMaterial({ color: 0x3a8fd0, roughness: .08, metalness: 0, transparent: true, opacity: .88, clearcoat: 1 }));
water.rotation.x = -Math.PI / 2; water.position.y = .05; water.receiveShadow = true; pond.add(water);
{
  const r = rng(5);
  for (let i = 0; i < 18; i++) {
    const a = i / 18 * Math.PI * 2, s = .3 + r() * .35;
    mesh(pond, G("rock", () => new THREE.DodecahedronGeometry(1, 0)), M(0x8d8f8b, { roughness: 1 }), Math.cos(a) * 3.8, .15, Math.sin(a) * 3.8, { s: [s, s * .7, s], r: [r() * 3, r() * 3, 0] });
  }
}

// Pohon (acak tetap)
{
  const r = rng(21), trunk = M(0x7a4f2c), leafCols = [0x2f8a3f, 0x287b3b, 0x3a9b48, 0x4aa356];
  let placed = 0, tries = 0;
  while (placed < 46 && tries++ < 500) {
    const x = (r() - .5) * 120, z = (r() - .5) * 120;
    if (Math.abs(x) < 21 && Math.abs(z) < 22) continue;                         // area peternakan
    if (Math.hypot(x - 14, z - 9) < 7 || Math.hypot(x + 17, z + 9) < 8) continue; // kolam & lumbung
    const t = new THREE.Group(); t.position.set(x, 0, z); const k = .8 + r() * .9; t.scale.setScalar(k);
    mesh(t, G("trunk", () => new THREE.CylinderGeometry(.2, .3, 1.8, 8)), trunk, 0, .9, 0);
    const col = M(leafCols[Math.floor(r() * leafCols.length)], { roughness: .85 });
    mesh(t, G("lf1", () => new THREE.IcosahedronGeometry(1.5, 2)), col, 0, 2.5, 0);
    mesh(t, G("lf2", () => new THREE.IcosahedronGeometry(1.1, 2)), col, .6, 3.4, .3);
    mesh(t, G("lf3", () => new THREE.IcosahedronGeometry(1.0, 2)), col, -.7, 3.1, -.4);
    scene.add(t); placed++;
  }
}

// Rumput & bunga (instancing)
const GRASS_MAX = 9000;
const grass = new THREE.InstancedMesh(G("blade2", () => new THREE.ConeGeometry(.07, .6, 3).translate(0, .3, 0)), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }), GRASS_MAX);
{
  const r = rng(99), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
  for (let i = 0; i < GRASS_MAX; i++) {
    let x, z;
    do { x = (r() - .5) * 110; z = (r() - .5) * 110; } while (Math.abs(x) < 10 && Math.abs(z) < 10 || (Math.abs(x) < 1.6 && z > 0 && z < 26));
    e.set((r() - .5) * .4, r() * 6.28, (r() - .5) * .4); q.setFromEuler(e);
    const s = .7 + r() * 1.3; sc.set(s, s * (.8 + r() * .8), s); p.set(x, 0, z);
    m.compose(p, q, sc); grass.setMatrixAt(i, m);
    col.setHSL(.24 + r() * .08, .55 + r() * .2, .28 + r() * .16); grass.setColorAt(i, col);
  }
  grass.instanceMatrix.needsUpdate = true; grass.instanceColor.needsUpdate = true;
  grass.receiveShadow = true; scene.add(grass);

  const FL = 260, flowers = new THREE.InstancedMesh(G("flower", () => new THREE.SphereGeometry(.1, 8, 6)), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .6 }), FL);
  const pal = [0xff6b8b, 0xffd23f, 0xffffff, 0xb28dff, 0xff9248];
  for (let i = 0; i < FL; i++) {
    let x, z; do { x = (r() - .5) * 70; z = (r() - .5) * 70; } while (Math.abs(x) < 10 && Math.abs(z) < 10);
    m.compose(p.set(x, .35, z), q.identity(), sc.set(1, 1, 1)); flowers.setMatrixAt(i, m);
    flowers.setColorAt(i, col.setHex(pal[Math.floor(r() * pal.length)]));
  }
  scene.add(flowers);
}

// Awan
const clouds = [];
{
  const r = rng(3), cm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, emissive: 0xffffff, emissiveIntensity: .25, transparent: true, opacity: .93, fog: false });
  for (let i = 0; i < 9; i++) {
    const c = new THREE.Group();
    for (let j = 0; j < 5; j++) mesh(c, G("cloud", () => new THREE.SphereGeometry(1, 14, 10)), cm, j * 2.2 - 4, r() * 1.2, (r() - .5) * 2, { s: [2.6 + r() * 1.5, 1.5 + r(), 2.2 + r()], cast: false });
    c.position.set((r() - .5) * 220, 38 + r() * 18, (r() - .5) * 160); clouds.push(c); scene.add(c);
  }
}

applyQuality(quality);
function applyQuality(q) {
  quality = q; localStorage.setItem("farm_quality", q);
  const c = QUALITY[q];
  renderer.setPixelRatio(c.pr); renderer.setSize(innerWidth, innerHeight);
  sun.shadow.mapSize.set(c.shadow, c.shadow);
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  grass.count = Math.min(c.grass, GRASS_MAX);
  const max = renderer.capabilities.getMaxAnisotropy();
  aniTex.forEach(t => { t.anisotropy = Math.min(c.aniso, max); t.needsUpdate = true; });
  $("quality").value = q;
}
$("quality").onchange = e => applyQuality(e.target.value);

/* ---------- Petak tanah & tanaman ---------- */
const PLOT_SPACING = 3, PLOT_ORIGIN = -4.5;
const soilMats = {
  empty: new THREE.MeshStandardMaterial({ map: soilTex, color: 0xffffff, roughness: 1 }),
  dry:   new THREE.MeshStandardMaterial({ map: soilTex, color: 0xd2bcae, roughness: 1 }),
  wet:   new THREE.MeshStandardMaterial({ map: soilTex, color: 0x8c6a58, roughness: .75 })
};
const plotGroup = new THREE.Group(); scene.add(plotGroup);
const plots = [];
function buildPlots(n) {
  while (plots.length < n) {
    const i = plots.length, col = i % 4, row = Math.floor(i / 4);
    const root = new THREE.Group();
    root.position.set(PLOT_ORIGIN + col * PLOT_SPACING, 0, PLOT_ORIGIN + row * PLOT_SPACING);
    root.userData.plotId = i;
    const soil = mesh(root, G("soil", () => new THREE.BoxGeometry(2.3, .26, 2.3)), soilMats.empty, 0, .13, 0, { cast: false, recv: true });
    const wood = M(0x8a5a32);
    const long = G("bdL", () => new THREE.BoxGeometry(2.6, .32, .15)), short = G("bdS", () => new THREE.BoxGeometry(.15, .32, 2.3));
    mesh(root, long, wood, 0, .16, 1.225); mesh(root, long, wood, 0, .16, -1.225);
    mesh(root, short, wood, 1.225, .16, 0); mesh(root, short, wood, -1.225, .16, 0);
    const marker = mesh(root, G("ripe", () => new THREE.OctahedronGeometry(.18)), new THREE.MeshStandardMaterial({ color: 0xffd23f, emissive: 0xffa500, emissiveIntensity: .8 }), 0, 2.1, 0, { cast: false });
    marker.visible = false;
    plotGroup.add(root);
    plots.push({ root, soil, marker, crop: null, sig: "", state: null });
  }
}
const selRing = new THREE.Mesh(new THREE.RingGeometry(1.87, 2.05, 4), new THREE.MeshBasicMaterial({ color: 0xfff2a8, transparent: true, opacity: .9, side: THREE.DoubleSide, depthWrite: false }));
selRing.rotation.set(-Math.PI / 2, 0, Math.PI / 4); selRing.position.y = .36; selRing.visible = false; scene.add(selRing);

function buildCrop(type, stage) {
  const g = new THREE.Group();
  const green = M(0x3f9a3c), dgreen = M(0x2d7a33), lgreen = M(0x5db24b);
  const part = (geo, mat, x, y, z, o) => mesh(g, geo, mat, x, y, z, o);
  const leaf = (mat, x, y, z, ry, s = 1) => part(G("leafE", () => new THREE.SphereGeometry(.2, 8, 6)), mat, x, y, z, { s: [1.5 * s, .32 * s, .75 * s], r: [0, ry, .35] });
  const ripe = stage === 3;
  g.position.y = .26;

  if (stage === 1) {
    part(G("sprStem", () => new THREE.CylinderGeometry(.025, .04, .3, 6)), green, 0, .15, 0);
    leaf(lgreen, .1, .3, 0, 0, .8); leaf(lgreen, -.1, .27, 0, Math.PI, .8);
    return g;
  }
  const R = rng(type.length * 13 + 5);
  switch (type) {
    case "wheat":
      for (let i = 0; i < 12; i++) {
        const a = R() * 6.28, d = Math.sqrt(R()) * .8, h = .9 + R() * .25;
        const x = Math.cos(a) * d, z = Math.sin(a) * d;
        part(G("wStalk", () => new THREE.CylinderGeometry(.018, .03, 1, 5)), M(ripe ? 0xc9b34a : 0x7fae45), x, h / 2, z, { s: [1, h, 1], r: [(R() - .5) * .25, 0, (R() - .5) * .25] });
        part(G("wEar", () => new THREE.SphereGeometry(.07, 8, 6)), M(ripe ? 0xe3bf45 : 0x93b94a), x, h + .05, z, { s: [.8, 3, .8] });
      }
      break;
    case "carrot":
      for (let i = 0; i < 9; i++) {
        const a = i / 9 * 6.28 + R();
        part(G("cLeaf", () => new THREE.ConeGeometry(.045, .75, 4).translate(0, .37, 0)), i % 2 ? green : lgreen, Math.cos(a) * .12, 0, Math.sin(a) * .12, { r: [Math.sin(a) * .5, 0, -Math.cos(a) * .5] });
      }
      if (ripe) for (let i = 0; i < 3; i++) { const a = i * 2.1; part(G("cTop", () => new THREE.SphereGeometry(.13, 10, 8)), M(0xf07a24), Math.cos(a) * .28, .02, Math.sin(a) * .28, { s: [1, .55, 1] }); }
      break;
    case "potato":
      for (let i = 0; i < 7; i++) { const a = i / 7 * 6.28; leaf(i % 2 ? dgreen : green, Math.cos(a) * .3, .32 + R() * .15, Math.sin(a) * .3, -a, 1.5); }
      part(G("pBush", () => new THREE.IcosahedronGeometry(.3, 1)), green, 0, .4, 0);
      if (ripe) for (let i = 0; i < 4; i++) { const a = i * 1.6 + .5; part(G("potato", () => new THREE.SphereGeometry(.16, 10, 8)), M(0xc79d62), Math.cos(a) * .5, .04, Math.sin(a) * .5, { s: [1.2, .75, .9], r: [0, a, 0] }); }
      else for (let i = 0; i < 4; i++) { const a = i * 1.6; part(G("pFlow", () => new THREE.SphereGeometry(.05, 6, 6)), M(0xcdb4ff), Math.cos(a) * .3, .65, Math.sin(a) * .3); }
      break;
    case "tomato":
      part(G("stake", () => new THREE.CylinderGeometry(.03, .03, 1.5, 6)), M(0xa77a48), 0, .75, 0);
      part(G("tStem", () => new THREE.CylinderGeometry(.035, .05, 1.1, 6)), green, .05, .55, 0);
      for (let i = 0; i < 8; i++) { const a = i * 2.4; leaf(i % 2 ? dgreen : green, Math.cos(a) * .3, .3 + i * .1, Math.sin(a) * .3, -a, 1.2); }
      for (let i = 0; i < (ripe ? 7 : 3); i++) { const a = i * 2.4 + .6; part(G("tomato", () => new THREE.SphereGeometry(.12, 12, 10)), M(ripe ? 0xe0261c : 0x7fc24a, { roughness: .35 }), Math.cos(a) * .33, .35 + i * .1, Math.sin(a) * .33); }
      break;
    case "corn":
      for (let k = 0; k < 3; k++) {
        const ox = (k - 1) * .45, oz = (k % 2) * .2 - .1;
        part(G("cornSt", () => new THREE.CylinderGeometry(.045, .07, 1.7, 7)), green, ox, .85, oz);
        for (let i = 0; i < 5; i++) { const a = i * 1.9 + k; part(G("cornLf", () => new THREE.ConeGeometry(.09, 1, 4).translate(0, .5, 0)), i % 2 ? dgreen : lgreen, ox, .55 + i * .22, oz, { r: [Math.sin(a) * 1.1, 0, -Math.cos(a) * 1.1] }); }
        if (ripe) {
          part(G("cob", () => new THREE.CylinderGeometry(.07, .06, .4, 8)), M(0xf6d34a), ox + .1, 1.0, oz, { r: [0, 0, -.35] });
          part(G("husk", () => new THREE.ConeGeometry(.1, .3, 6)), lgreen, ox + .1, .82, oz, { r: [0, 0, -.35 + Math.PI] });
        }
      }
      break;
    case "strawberry":
      for (let i = 0; i < 9; i++) { const a = i / 9 * 6.28; leaf(i % 2 ? dgreen : green, Math.cos(a) * .3, .2 + R() * .08, Math.sin(a) * .3, -a, 1.6); }
      part(G("sBush", () => new THREE.SphereGeometry(.28, 10, 8)), dgreen, 0, .22, 0, { s: [1.3, .6, 1.3] });
      if (ripe) for (let i = 0; i < 7; i++) { const a = i * .9 + .3, d = .25 + R() * .3; part(G("berry", () => new THREE.ConeGeometry(.08, .17, 8)), M(0xe0213a, { roughness: .35 }), Math.cos(a) * d, .17, Math.sin(a) * d, { r: [Math.PI, 0, 0] }); }
      else for (let i = 0; i < 4; i++) { const a = i * 1.7; part(G("sFlow", () => new THREE.SphereGeometry(.05, 6, 6)), M(0xffffff), Math.cos(a) * .35, .3, Math.sin(a) * .35); }
      break;
    case "pumpkin":
      for (let i = 0; i < 5; i++) { const a = i / 5 * 6.28; part(G("pumLf", () => new THREE.CylinderGeometry(.34, .06, .05, 8)), i % 2 ? dgreen : green, Math.cos(a) * .55, .28 + (i % 2) * .08, Math.sin(a) * .55, { r: [Math.sin(a) * .25, 0, -Math.cos(a) * .25] }); }
      if (ripe) {
        const p = M(0xf08a1f, { roughness: .55 });
        for (let k = 0; k < 3; k++) part(G("pumpkin", () => new THREE.SphereGeometry(.4, 16, 12)), p, 0, .3, 0, { s: [1, .78, .7], r: [0, k * 1.047, 0] });
        part(G("pumSt", () => new THREE.CylinderGeometry(.04, .06, .18, 6)), M(0x5d7a2e), 0, .66, 0);
      } else part(G("pumBud", () => new THREE.SphereGeometry(.16, 10, 8)), lgreen, 0, .2, 0, { s: [1, .8, 1] });
      break;
    case "sunflower":
      part(G("sfSt", () => new THREE.CylinderGeometry(.05, .08, 1.7, 8)), green, 0, .85, 0);
      for (let i = 0; i < 4; i++) { const a = i * 1.57; leaf(i % 2 ? dgreen : green, Math.cos(a) * .25, .5 + i * .22, Math.sin(a) * .25, -a, 1.6); }
      if (ripe) {
        const head = new THREE.Group(); head.position.set(0, 1.75, .08); head.rotation.x = .35; g.add(head);
        for (let i = 0; i < 16; i++) { const a = i / 16 * 6.28; mesh(head, G("petal", () => new THREE.SphereGeometry(.13, 8, 6)), M(0xffcf1f), Math.cos(a) * .36, Math.sin(a) * .36, 0, { s: [1.8, .55, .35], r: [0, 0, a] }); }
        mesh(head, G("sfCore", () => new THREE.CylinderGeometry(.27, .27, .1, 20)), M(0x4a2c14), 0, 0, .04, { r: [Math.PI / 2, 0, 0] });
      } else part(G("sfBud", () => new THREE.SphereGeometry(.17, 10, 8)), lgreen, 0, 1.75, 0);
      break;
    default:
      part(G("defC", () => new THREE.SphereGeometry(.3, 8, 8)), green, 0, .4, 0);
  }
  if (stage === 2) g.scale.setScalar(.72);
  return g;
}

/* ---------- Pemain ---------- */
function makeLabel(text) {
  const c = document.createElement("canvas"); c.width = 512; c.height = 128;
  const x = c.getContext("2d");
  x.fillStyle = "rgba(14,48,29,.78)"; x.beginPath(); x.roundRect(8, 16, 496, 96, 40); x.fill();
  x.fillStyle = "#fff"; x.font = "600 54px Fredoka, Arial, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle";
  x.fillText(text, 256, 66, 460);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.scale.set(2.4, .6, 1); s.renderOrder = 20; return s;
}
function setLabel(p, text) {
  const u = p.userData;
  if (u.name === text) return;
  if (u.label) { p.remove(u.label); u.label.material.map.dispose(); u.label.material.dispose(); }
  u.label = makeLabel(text); u.label.position.y = 2.5; p.add(u.label); u.name = text;
}
function makePlayer(color, name) {
  const g = new THREE.Group();
  const cloth = new THREE.MeshStandardMaterial({ color, roughness: .8 });
  const skin = M(0xf0c7a0), pants = M(0x3b4a6b), straw = M(0xe9bd45), band = M(0xb8412f), dark = M(0x1a1a1a);
  mesh(g, G("pBody", () => new THREE.CapsuleGeometry(.32, .45, 6, 12)), cloth, 0, 1.0, 0);
  mesh(g, G("pHead", () => new THREE.SphereGeometry(.27, 20, 16)), skin, 0, 1.62, 0);
  mesh(g, G("eye", () => new THREE.SphereGeometry(.035, 8, 8)), dark, -.09, 1.66, .24);
  mesh(g, G("eye", () => new THREE.SphereGeometry(.035, 8, 8)), dark, .09, 1.66, .24);
  mesh(g, G("brim", () => new THREE.CylinderGeometry(.5, .5, .04, 24)), straw, 0, 1.85, 0);
  mesh(g, G("crown", () => new THREE.CylinderGeometry(.25, .29, .22, 20)), straw, 0, 1.96, 0);
  mesh(g, G("band", () => new THREE.CylinderGeometry(.295, .295, .06, 20)), band, 0, 1.89, 0);
  const limb = (geo, mat, x, y) => { const p = new THREE.Group(); p.position.set(x, y, 0); g.add(p); mesh(p, geo, mat, 0, -.27, 0); return p; };
  const legG = G("leg", () => new THREE.CapsuleGeometry(.1, .34, 4, 8)), armG = G("arm", () => new THREE.CapsuleGeometry(.075, .3, 4, 8));
  g.userData = { cloth, color, name: null, label: null,
    legL: limb(legG, pants, -.14, .62), legR: limb(legG, pants, .14, .62),
    armL: limb(armG, cloth, -.42, 1.25), armR: limb(armG, cloth, .42, 1.25) };
  setLabel(g, name);
  return g;
}
function animateWalk(p, moving, t) {
  const u = p.userData, sw = moving ? Math.sin(t * 11) * .75 : 0;
  u.legL.rotation.x += (sw - u.legL.rotation.x) * .3; u.legR.rotation.x += (-sw - u.legR.rotation.x) * .3;
  u.armL.rotation.x += (-sw - u.armL.rotation.x) * .3; u.armR.rotation.x += (sw - u.armR.rotation.x) * .3;
  p.children[0].position.y = 1.0 + (moving ? Math.abs(Math.sin(t * 11)) * .05 : 0);
}
function setPlayerColor(p, color) { if (p.userData.color !== color) { p.userData.cloth.color.set(color); p.userData.color = color; } }

/* =====================================================================
   Jaringan, UI, kartu nama, dan loop utama
   ===================================================================== */
let myId = null, myPlayer = null, myRoom = null, me = null;
let crops = {}, cropIds = [], selectedCrop = "wheat", selectedPlot = null;
let serverOffset = 0, joined = false, lastJoin = null, autoTried = false, playersData = [];
const remotes = new Map();

const last = readJSON("farm_last");
const urlRoom = (new URLSearchParams(location.search).get("room") || "").trim().toUpperCase();

/* ---------- Toast & modal ---------- */
function notify(msg) {
  const el = $("toast");
  el.textContent = msg; el.classList.add("show");
  clearTimeout(notify.t); notify.t = setTimeout(() => el.classList.remove("show"), 2600);
}
const openModal = id => { $(id).hidden = false; };
const closeModals = () => document.querySelectorAll(".modal").forEach(m => { m.hidden = true; });
document.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModals));
document.querySelectorAll(".modal").forEach(m => m.addEventListener("pointerdown", e => { if (e.target === m) closeModals(); }));
addEventListener("keydown", e => { if (e.key === "Escape") closeModals(); });

/* ---------- Lobi ---------- */
function hideLoading() { const l = $("loading"); l.classList.add("done"); setTimeout(() => { l.hidden = true; }, 350); }
function showLobby() {
  hideLoading();
  $("hud").hidden = true; $("lobby").hidden = false;
  const l = readJSON("farm_last");
  $("btnContinue").hidden = !l?.room;
  $("lastRoom").textContent = l?.room ? `(${l.room})` : "";
}
$("nameInput").value = last?.name || readJSON("farm_backup")?.name || "";
if (urlRoom) $("roomInput").value = urlRoom;

function doJoin(opts) {
  lastJoin = { tabId, name: $("nameInput").value.trim(), ...opts };
  $("lobbyMsg").textContent = "";
  if (socket.connected) socket.emit("join", lastJoin);
  else $("lobbyMsg").textContent = "Belum terhubung ke server. Coba lagi sebentar.";
}
$("btnContinue").onclick = () => { const l = readJSON("farm_last"); if (l?.room) doJoin({ room: l.room, resume: true }); };
$("btnCreate").onclick = () => doJoin({ create: true });
$("btnJoin").onclick = () => {
  const code = $("roomInput").value.trim().toUpperCase();
  if (!code) return ($("lobbyMsg").textContent = "Masukkan kode dunia dari temanmu.");
  doJoin({ room: code });
};
$("roomInput").addEventListener("keydown", e => { if (e.key === "Enter") $("btnJoin").click(); });

/* ---------- Socket ---------- */
socket.on("connect", () => {
  if (joined && lastJoin) { socket.emit("join", { ...lastJoin, room: myRoom, create: false, resume: true }); return; }
  if (autoTried) return;
  autoTried = true;
  const noauto = sessionStorage.getItem("farm_noauto");
  const known = last?.name || readJSON("farm_backup")?.name;
  if (!noauto && urlRoom && known) doJoin({ room: urlRoom });
  else if (!noauto && !urlRoom && last?.room) doJoin({ room: last.room, resume: true });
  else showLobby();
});
socket.on("disconnect", () => notify("Koneksi terputus. Mencoba menyambung kembali..."));
socket.on("notice", notify);
socket.on("saved", d => notify("💾 Game tersimpan " + new Date(d.at).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })));
socket.on("joinError", ({ code, message }) => {
  if (code === "auth") { location.href = "/"; return; }
  joined = false; showLobby();
  $("lobbyMsg").textContent = message;
});

socket.on("welcome", d => {
  myId = d.id; myRoom = d.room; crops = d.crops; cropIds = Object.keys(crops);
  buildPlots(d.state.plots.length);
  if (!myPlayer) { myPlayer = makePlayer(d.state.me.color, d.state.me.name); scene.add(myPlayer); }
  myPlayer.position.set(d.spawn.x, 0, d.spawn.z);
  if (!joined) selectedCrop = crops[d.state.me.card.favorite] ? d.state.me.card.favorite : "wheat";
  joined = true;
  sessionStorage.removeItem("farm_noauto");
  localStorage.setItem("farm_last", JSON.stringify({ room: d.room, name: d.state.me.name }));
  history.replaceState(null, "", "/game.html?room=" + d.room);
  $("lobby").hidden = true; $("hud").hidden = false; hideLoading();
  buildSeedBar(); buildFavSelect();
  renderWorld(d.state);
});
socket.on("worldState", s => { if (joined) renderWorld(s); });
socket.on("playerMoved", p => { const r = remotes.get(p.id); if (r) { r.tx = p.x; r.tz = p.z; } });

function disposeLabel(obj) { const l = obj.userData.label; if (l) { l.material.map.dispose(); l.material.dispose(); } }

function renderWorld(s) {
  playersData = s.players; me = s.me;
  if (s.now) serverOffset = s.now - Date.now();
  $("money").textContent = `💰 $${me.money}`;
  $("level").textContent = `⭐ Lv ${me.level}`;
  $("online").textContent = `👥 ${s.players.length}`;
  $("roomChip").textContent = `🏡 ${myRoom}`;
  if (!sessionStorage.getItem("farm_pid_guest")) {
    localStorage.setItem("farm_backup", JSON.stringify({ name: me.name, color: me.color, money: me.money, seeds: me.seeds, harvested: me.harvested, card: me.card }));
  }
  if (myPlayer) { setPlayerColor(myPlayer, me.color); setLabel(myPlayer, me.name); }

  const ids = new Set();
  for (const p of s.players) {
    if (p.id === myId) continue;
    ids.add(p.id);
    let r = remotes.get(p.id);
    if (!r) {
      const obj = makePlayer(p.color, p.name); obj.position.set(p.x, 0, p.z); scene.add(obj);
      remotes.set(p.id, { obj, tx: p.x, tz: p.z });
    } else { setLabel(r.obj, p.name); setPlayerColor(r.obj, p.color); r.tx = p.x; r.tz = p.z; }
  }
  for (const [id, r] of remotes) if (!ids.has(id)) { scene.remove(r.obj); disposeLabel(r.obj); remotes.delete(id); }

  s.plots.forEach((p, i) => {
    const it = plots[i]; if (!it) return;
    it.state = p;
    const sig = p.crop ? `${p.crop}:${p.stage}` : "";
    if (sig !== it.sig) {
      if (it.crop) it.root.remove(it.crop);
      it.crop = p.crop ? buildCrop(p.crop, p.stage) : null;
      if (it.crop) it.root.add(it.crop);
      it.sig = sig;
    }
    it.soil.material = !p.crop ? soilMats.empty : (p.watered ? soilMats.wet : soilMats.dry);
    it.marker.visible = p.stage >= 3;
  });
  refreshSeedBar(); updateSelectedText();
  if (!$("inviteModal").hidden) renderPlayerList();
}

function updateSelectedText() {
  const el = $("selected");
  if (selectedPlot === null || !plots[selectedPlot]?.state) { el.textContent = "Pilih petak tanah untuk mulai bertani."; return; }
  const p = plots[selectedPlot].state, n = selectedPlot + 1;
  if (!p.crop) { el.textContent = `Petak ${n}: tanah kosong. Pilih benih, lalu tekan Tanam.`; return; }
  const c = crops[p.crop];
  let eta = "";
  if (p.stage < 3) {
    const need = c.growMs * (p.watered ? 1 : 1.8);
    eta = ` • ±${Math.ceil(Math.max(0, need - (Date.now() + serverOffset - p.plantedAt)) / 1000)} dtk`;
  }
  el.textContent = `Petak ${n}: ${c.emoji} ${c.name} • ${["", "Tunas", "Bertumbuh", "Siap panen!"][p.stage]}${eta} • ${p.watered ? "💧 Sudah disiram" : "Belum disiram"}`;
}
setInterval(() => { if (joined) updateSelectedText(); }, 1000);

/* ---------- Toko & pilihan benih ---------- */
function buildSeedBar() {
  const bar = $("seedbar"); bar.innerHTML = "";
  for (const id of cropIds) {
    const c = crops[id], el = document.createElement("div");
    el.className = "seed"; el.dataset.crop = id;
    el.title = `${c.name}: panen $${c.reward}, tumbuh ±${Math.round(c.growMs / 1000)} dtk (disiram)`;
    el.innerHTML = `<div class="seed-main"><span class="e">${c.emoji}</span><span class="n">${c.name}</span><span class="c" id="own_${id}">×0</span></div><button class="buy" data-buy="${id}">Beli $${c.cost}</button>`;
    bar.appendChild(el);
  }
  bar.onclick = e => {
    const b = e.target.closest("[data-buy]");
    if (b) return socket.emit("buySeed", b.dataset.buy);
    const s = e.target.closest(".seed");
    if (s) { selectedCrop = s.dataset.crop; refreshSeedBar(); }
  };
}
function refreshSeedBar() {
  if (!me) return;
  document.querySelectorAll(".seed").forEach(el => {
    const id = el.dataset.crop;
    el.classList.toggle("sel", id === selectedCrop);
    $("own_" + id).textContent = "×" + (me.seeds[id] || 0);
    el.querySelector(".buy").disabled = me.money < crops[id].cost;
  });
}
function buildFavSelect() {
  $("cFav").innerHTML = cropIds.map(id => `<option value="${id}">${crops[id].emoji} ${crops[id].name}</option>`).join("");
}

/* ---------- Aksi ---------- */
const needPlot = () => { if (selectedPlot === null) { notify("Pilih petak tanah terlebih dahulu."); return false; } return true; };
$("plant").onclick = () => needPlot() && socket.emit("plant", { plotId: selectedPlot, crop: selectedCrop });
$("water").onclick = () => needPlot() && socket.emit("water", { plotId: selectedPlot });
$("harvest").onclick = () => needPlot() && socket.emit("harvest", { plotId: selectedPlot });
$("btnSave").onclick = () => socket.emit("save");
$("btnExit").onclick = () => {
  if (!confirm("Simpan dan keluar ke menu utama?")) return;
  let done = false;
  const finish = () => { if (done) return; done = true; sessionStorage.setItem("farm_noauto", "1"); leaveLocal(); };
  socket.emit("leaveRoom", finish); setTimeout(finish, 1500);
};
function leaveLocal() {
  joined = false;
  if (myPlayer) { scene.remove(myPlayer); disposeLabel(myPlayer); myPlayer = null; }
  for (const r of remotes.values()) { scene.remove(r.obj); disposeLabel(r.obj); }
  remotes.clear(); selectedPlot = null; me = null; playersData = [];
  plots.forEach(it => { if (it.crop) it.root.remove(it.crop); it.crop = null; it.sig = ""; it.marker.visible = false; it.soil.material = soilMats.empty; });
  closeModals(); history.replaceState(null, "", "/game.html");
  showLobby();
}

/* ---------- Undang teman ---------- */
function renderPlayerList() {
  const ul = $("playerList"); ul.innerHTML = "";
  for (const p of playersData) {
    const li = document.createElement("li"), dot = document.createElement("span"), nm = document.createElement("span"), lv = document.createElement("span"), b = document.createElement("button");
    dot.className = "dot"; dot.style.background = p.color;
    nm.textContent = p.name + (p.id === myId ? " (kamu)" : "");
    lv.className = "lv"; lv.textContent = "Lv " + p.level;
    b.className = "ghost"; b.textContent = "Kartu"; b.onclick = () => openCard(p.id === myId ? null : p);
    li.append(dot, nm, lv, b); ul.append(li);
  }
}
$("btnInvite").onclick = () => {
  const link = `${location.origin}/?room=${myRoom}`;
  $("inviteCode").textContent = myRoom; $("inviteLink").value = link;
  $("shareLink").hidden = !navigator.share;
  renderPlayerList(); openModal("inviteModal");
};
$("copyLink").onclick = async () => {
  const link = $("inviteLink").value;
  try { await navigator.clipboard.writeText(link); }
  catch { $("inviteLink").select(); document.execCommand("copy"); }
  notify("Link undangan disalin. Kirim ke temanmu!");
};
$("shareLink").onclick = () => navigator.share({ title: "Farm Simulator", text: `Ayo berkebun bareng! Kode dunia: ${myRoom}`, url: $("inviteLink").value }).catch(() => {});

/* ---------- Kartu nama petani ---------- */
const FONT = 'Fredoka, "Trebuchet MS", sans-serif';
function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function wrapLines(c, text, maxW, maxLines) {
  const words = text.split(/\s+/), lines = []; let line = "";
  for (const w of words) {
    const t = line ? line + " " + w : w;
    if (c.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines.slice(0, maxLines);
}
function drawCard(cv, d) {
  const c = cv.getContext("2d"), W = 1000, H = 600;
  c.setTransform(2, 0, 0, 2, 0, 0); c.clearRect(0, 0, W, H);
  const bg = c.createLinearGradient(0, 0, W, H); bg.addColorStop(0, "#fffbea"); bg.addColorStop(1, "#dff0cf");
  c.fillStyle = bg; rr(c, 0, 0, W, H, 34); c.fill();
  c.save(); rr(c, 0, 0, W, H, 34); c.clip();
  c.fillStyle = "rgba(47,143,78,.07)";
  for (let i = -H; i < W; i += 46) { c.beginPath(); c.moveTo(i, H); c.lineTo(i + H, 0); c.lineTo(i + H + 20, 0); c.lineTo(i + 20, H); c.fill(); }
  c.restore();
  c.strokeStyle = "#17452b"; c.lineWidth = 10; rr(c, 16, 16, W - 32, H - 32, 26); c.stroke();
  c.strokeStyle = "#f0c24b"; c.lineWidth = 3; rr(c, 34, 34, W - 68, H - 68, 18); c.stroke();

  // Avatar
  c.fillStyle = d.color || "#e76f51"; c.beginPath(); c.arc(195, 255, 118, 0, 7); c.fill();
  c.strokeStyle = "#fff"; c.lineWidth = 10; c.stroke();
  c.strokeStyle = "#f0c24b"; c.lineWidth = 5; c.beginPath(); c.arc(195, 255, 128, 0, 7); c.stroke();
  c.textAlign = "center"; c.textBaseline = "middle"; c.fillStyle = "#000";
  c.font = `110px ${FONT}`; c.fillText("🧑‍🌾", 195, 262);
  for (const [i, txt] of [`⭐ Level ${d.level || 1}`, `🧺 ${d.harvested || 0} panen`].entries()) {
    c.fillStyle = "#17452b"; rr(c, 95, 410 + i * 62, 200, 50, 25); c.fill();
    c.fillStyle = "#fff"; c.font = `600 26px ${FONT}`; c.fillText(txt, 195, 436 + i * 62);
  }

  // Teks
  c.textAlign = "left"; c.textBaseline = "alphabetic"; const X = 390;
  c.fillStyle = "#2f8f4e"; c.font = `500 24px ${FONT}`; c.fillText("Kartu Nama Petani", X, 98);
  let size = 78; const name = d.name || "Petani";
  do { c.font = `700 ${size}px ${FONT}`; size -= 4; } while (c.measureText(name).width > W - X - 70 && size > 32);
  c.fillStyle = "#17452b"; c.fillText(name, X, 190);
  c.fillStyle = "#b8782c"; c.font = `600 32px ${FONT}`; c.fillText(d.title || "Petani", X, 240);
  c.fillStyle = "#f0c24b"; c.fillRect(X, 266, W - X - 70, 4);
  c.fillStyle = "#1f3a29"; c.font = `500 32px ${FONT}`;
  c.fillText(`🏡 ${d.farm || "Kebun"}`, X, 330, W - X - 70);
  const fav = crops[d.favorite];
  c.fillText(`${fav ? fav.emoji : "🌱"} Favorit: ${fav ? fav.name : "-"}`, X, 386, W - X - 70);
  c.fillStyle = "#5f7566"; c.font = `italic 500 28px ${FONT}`;
  wrapLines(c, `“${d.motto || ""}”`, W - X - 70, 2).forEach((l, i) => c.fillText(l, X, 458 + i * 38));
  c.fillStyle = "#6f8f78"; c.font = `500 20px ${FONT}`; c.textAlign = "right";
  c.fillText(`Farm Simulator • Dunia ${myRoom || ""}`, W - 66, 556);
}
let cardView = null;
function cardData() {
  if (cardView) return { name: cardView.name, title: cardView.card.title, farm: cardView.card.farm, motto: cardView.card.motto, favorite: cardView.card.favorite, color: cardView.color, level: cardView.level, harvested: cardView.harvested };
  return { name: $("cName").value.trim() || me.name, title: $("cTitle").value.trim(), farm: $("cFarm").value.trim(), motto: $("cMotto").value.trim(), favorite: $("cFav").value, color: $("cColor").value, level: me.level, harvested: me.harvested };
}
const redrawCard = () => drawCard($("cardCanvas"), cardData());
["cName", "cTitle", "cFarm", "cMotto", "cFav", "cColor"].forEach(id => $(id).addEventListener("input", redrawCard));
function openCard(view) {
  cardView = view || null;
  const edit = !cardView;
  $("cardForm").hidden = !edit; $("cardSave").hidden = !edit;
  $("cardHeading").textContent = edit ? "Kartu nama petani" : `Kartu ${cardView.name}`;
  if (edit) {
    $("cName").value = me.name; $("cTitle").value = me.card.title; $("cFarm").value = me.card.farm;
    $("cMotto").value = me.card.motto; $("cFav").value = me.card.favorite; $("cColor").value = me.color;
  }
  closeModals(); openModal("cardModal"); redrawCard();
  document.fonts?.load(`600 30px Fredoka`).then(redrawCard).catch(() => {});
}
$("btnCard").onclick = () => openCard(null);
$("cardSave").onclick = () => {
  const d = cardData();
  socket.emit("saveCard", { name: d.name, title: d.title, farm: d.farm, motto: d.motto, favorite: d.favorite, color: d.color });
};
$("cardDownload").onclick = () => {
  $("cardCanvas").toBlob(b => {
    const a = document.createElement("a"); a.href = URL.createObjectURL(b);
    a.download = `kartu-petani-${(cardData().name || "petani").replace(/[^\w-]+/g, "_")}.png`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  });
};

/* ---------- Input: kamera, pilih petak, gerak ---------- */
let camYaw = 0, camPitch = 0.95, camDist = 17;
const canvas = renderer.domElement, ptrs = new Map();
let dragMoved = 0, pinch0 = 0, dist0 = 0;
const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2();
function pickPlot(e) {
  const r = canvas.getBoundingClientRect();
  pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  for (const h of raycaster.intersectObjects(plotGroup.children, true)) {
    let o = h.object;
    while (o && o.userData.plotId === undefined) o = o.parent;
    if (o) { selectedPlot = o.userData.plotId; updateSelectedText(); return; }
  }
}
canvas.addEventListener("pointerdown", e => {
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); canvas.setPointerCapture(e.pointerId);
  dragMoved = 0;
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); dist0 = camDist; }
});
canvas.addEventListener("pointermove", e => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  if (ptrs.size === 1) {
    camYaw -= dx * 0.006; camPitch = Math.max(0.45, Math.min(1.3, camPitch + dy * 0.004)); dragMoved += Math.abs(dx) + Math.abs(dy);
  } else if (ptrs.size === 2) {
    const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch0 > 0) camDist = Math.max(8, Math.min(32, dist0 * pinch0 / d)); dragMoved += 100;
  }
});
const endPtr = e => { if (e.type === "pointerup" && ptrs.size === 1 && dragMoved < 8 && joined) pickPlot(e); ptrs.delete(e.pointerId); };
canvas.addEventListener("pointerup", endPtr); canvas.addEventListener("pointercancel", endPtr);
canvas.addEventListener("wheel", e => { e.preventDefault(); camDist = Math.max(8, Math.min(32, camDist + e.deltaY * 0.012)); }, { passive: false });

const keys = {};
addEventListener("keydown", e => { if (/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName)) return; keys[e.key.toLowerCase()] = true; });
addEventListener("keyup", e => { keys[e.key.toLowerCase()] = false; });
addEventListener("blur", () => { for (const k in keys) keys[k] = false; });

let joystick = { x: 0, z: 0 };
const joy = $("joystick"), stick = $("stick"); let joyActive = false;
function moveJoy(e) {
  const r = joy.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
  const len = Math.min(35, Math.hypot(dx, dy)), a = Math.atan2(dy, dx), x = Math.cos(a) * len, y = Math.sin(a) * len;
  stick.style.transform = `translate(${x}px, ${y}px)`; joystick.x = x / 35; joystick.z = y / 35;
}
function resetJoy() { joyActive = false; joystick = { x: 0, z: 0 }; stick.style.transform = ""; }
joy.addEventListener("pointerdown", e => { joyActive = true; joy.setPointerCapture(e.pointerId); moveJoy(e); });
joy.addEventListener("pointermove", e => { if (joyActive) moveJoy(e); });
joy.addEventListener("pointerup", resetJoy); joy.addEventListener("pointercancel", resetJoy);

/* ---------- Loop ---------- */
const clock = new THREE.Clock();
const look = new THREE.Vector3(), desired = new THREE.Vector3();
let lastSend = 0, wasMoving = false;
const turnTo = (o, target, k) => { let d = target - o.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); o.rotation.y += d * k; };

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.1), t = clock.elapsedTime, now = performance.now();

  if (myPlayer && joined) {
    if (keys.q) camYaw += dt * 1.8;
    if (keys.e) camYaw -= dt * 1.8;
    const ix = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0) + joystick.x;
    const fw = (keys.w || keys.arrowup ? 1 : 0) - (keys.s || keys.arrowdown ? 1 : 0) - joystick.z;
    const len = Math.hypot(ix, fw), moving = len > 0.05;
    if (moving) {
      const k = Math.min(1, len) / len;
      const wx = (-Math.sin(camYaw) * fw + Math.cos(camYaw) * ix) * k;
      const wz = (-Math.cos(camYaw) * fw - Math.sin(camYaw) * ix) * k;
      myPlayer.position.x = THREE.MathUtils.clamp(myPlayer.position.x + wx * 6.2 * dt, -17, 17);
      myPlayer.position.z = THREE.MathUtils.clamp(myPlayer.position.z + wz * 6.2 * dt, -17, 17);
      turnTo(myPlayer, Math.atan2(wx, wz), Math.min(1, dt * 14));
    }
    if ((moving && now - lastSend > 66) || (!moving && wasMoving)) {
      socket.emit("move", { x: myPlayer.position.x, z: myPlayer.position.z }); lastSend = now;
    }
    wasMoving = moving;
    animateWalk(myPlayer, moving, t);
  } else {
    camYaw += dt * 0.07; // putar pelan saat di lobi
  }

  for (const r of remotes.values()) {
    const o = r.obj, dx = r.tx - o.position.x, dz = r.tz - o.position.z, mv = Math.hypot(dx, dz) > 0.03;
    const k = 1 - Math.exp(-dt * 10);
    o.position.x += dx * k; o.position.z += dz * k;
    if (mv) turnTo(o, Math.atan2(dx, dz), Math.min(1, dt * 12));
    animateWalk(o, mv, t);
  }

  plots.forEach((it, i) => {
    if (it.crop) it.crop.rotation.z = Math.sin(t * 1.6 + i) * 0.025;
    if (it.marker.visible) { it.marker.rotation.y = t * 2; it.marker.position.y = 2.1 + Math.sin(t * 3 + i) * 0.12; }
  });
  if (selectedPlot !== null && plots[selectedPlot] && joined) {
    selRing.visible = true; selRing.position.x = plots[selectedPlot].root.position.x; selRing.position.z = plots[selectedPlot].root.position.z;
    selRing.material.opacity = 0.65 + Math.sin(t * 4) * 0.25;
  } else selRing.visible = false;

  blades.rotation.z -= dt * 0.9;
  for (const c of clouds) { c.position.x += dt * 0.7; if (c.position.x > 130) c.position.x = -130; }

  // Kamera mengikuti pemain (atau berputar di lobi)
  const hasMe = myPlayer && joined, dist = hasMe ? camDist : 30, pitch = hasMe ? camPitch : 0.55;
  look.lerp(hasMe ? myPlayer.position : desired.set(0, 0, 0), 1 - Math.exp(-dt * 6));
  desired.set(look.x + Math.sin(camYaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist + 1, look.z + Math.cos(camYaw) * Math.cos(pitch) * dist);
  camera.position.lerp(desired, 1 - Math.exp(-dt * 5));
  camera.lookAt(look.x, 1, look.z);

  renderer.render(scene, camera);
}
camera.position.set(0, 20, 28);
animate();

addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// Jika server tidak merespons, tampilkan lobi
setTimeout(() => { if (!$("loading").hidden && !socket.connected) { $("loading").querySelector("span").textContent = "Menunggu server... (server gratis bisa butuh ±1 menit untuk bangun)"; } }, 6000);

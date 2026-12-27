import * as THREE from 'three';
import { RoundedBoxGeometry } from './vendor/RoundedBoxGeometry.js';
import { Jeans } from './jeans.js';
import * as sfx from './audio.js';
import * as music from './music.js';
import { online, topTen, refresh, addScore, qualifies, cleanName, newId, myBest, setMyBest } from './leaderboard.js';

const $ = id => document.getElementById(id);
const { clamp, lerp } = THREE.MathUtils;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.random() * a.length | 0];

/* ───────── 튜닝 값 ───────── */
const GRAVITY = 32, JUMP = 13 * Math.sqrt(1.4), SPEED = 7.5; // 점프 높이 약 3.7m
const STEP_UP = 0.5, EDGE = 0.24;      // 걸어서 오를 수 있는 단차 / 가장자리 여유
const COYOTE = 0.12, BUFFER = 0.13;
const AHEAD = 26, BEHIND = 8, CHAIR_LEAP = 10, FLIGHT = 3;
const SINK_SHAKE = 1.2, SINK_GONE = 2, SINK_BACK = 4.5; // 구름 발판: 흔들림 → 추락 → 2초에 사라짐 → 다시 생김
const SHOW_DIST = 8;                 // 청바지에서 이 거리(m) 안에 든 발판만 박자에 맞춰 나타난다
const FLOOD_GAP = 14;                // 차오르는 구름은 최고 높이에서 이만큼(m) 아래보다 뒤처지지 않는다
const CATCH = 0.45, TOSS = 1;        // 빨랫줄 구조: 늘어지는 시간, 튕겨 오르는 시간
const H = 1 / 120;
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;

/* ───────── 장면 ───────── */
const renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias: true });
let quality = Math.min(devicePixelRatio, 1.5);
renderer.setPixelRatio(quality);
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xffffff, 45, 190);
const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 900);
const hemi = new THREE.HemisphereLight(0xffffff, 0x8fa5c8, 1.9);
const sun = new THREE.DirectionalLight(0xfff0d0, 2.3);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 80 });
sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
scene.add(hemi, sun, sun.target);
function resize() {
  // 주소창이 있는 모바일에서도 실제로 보이는 크기에 맞춘다
  const w = renderer.domElement.clientWidth || innerWidth, h = renderer.domElement.clientHeight || innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(renderer.domElement); resize();

// 고도별 하늘: [높이, 위, 아래, 별]
const SKY = [
  [0, 0x3f9be0, 0xd9f1fb, 0], [70, 0x2f7fd6, 0xffe9c4, 0], [160, 0x5a5fb8, 0xffb08a, 0.1],
  [280, 0x2a2468, 0xd9689a, 0.6], [450, 0x0b0d33, 0x3d3f92, 1], [800, 0x04040f, 0x1c1650, 1]
].map(([h, a, b, s]) => ({ h, a: new THREE.Color(a), b: new THREE.Color(b), s }));
const skyU = { top: { value: new THREE.Color() }, bot: { value: new THREE.Color() } };
const sky = new THREE.Mesh(new THREE.SphereGeometry(600, 32, 20), new THREE.ShaderMaterial({
  uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false,
  vertexShader: 'varying vec3 p;void main(){p=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: 'uniform vec3 top,bot;varying vec3 p;void main(){gl_FragColor=vec4(mix(bot,top,smoothstep(-.12,.65,normalize(p).y)),1.);\n#include <colorspace_fragment>\n}'
}));
sky.renderOrder = -2;
const stars = (() => {
  const p = [];
  for (let i = 0; i < 1100; i++) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(560); p.push(v.x, v.y, v.z);
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  const m = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 2.4, sizeAttenuation: false, transparent: true, fog: false, depthWrite: false }));
  m.renderOrder = -1; return m;
})();
scene.add(sky, stars);
function setSky(h) {
  let i = 0; while (i < SKY.length - 2 && h > SKY[i + 1].h) i++;
  const a = SKY[i], b = SKY[i + 1], t = clamp((h - a.h) / (b.h - a.h), 0, 1);
  skyU.top.value.lerpColors(a.a, b.a, t);
  skyU.bot.value.lerpColors(a.b, b.b, t);
  scene.fog.color.copy(skyU.bot.value);
  stars.material.opacity = lerp(a.s, b.s, t);
  hemi.intensity = lerp(1.9, 1.45, clamp(h / 450, 0, 1));
}

/* ───────── 공용 지오메트리·재질 ───────── */
// 금속만 PBR, 나머지는 가벼운 Lambert
const std = (color, o = {}) => o.metalness ? new THREE.MeshStandardMaterial({ color, ...o }) : new THREE.MeshLambertMaterial({ color, ...o });
const boxCache = new Map();
function rbox(w, h, d, r = 0.12) {
  const k = [w, h, d, r].join();
  if (!boxCache.has(k)) boxCache.set(k, new RoundedBoxGeometry(w, h, d, 3, r));
  return boxCache.get(k);
}
function mergeSpheres(list) {
  const base = new THREE.IcosahedronGeometry(1, 2), pos = [], nor = [];
  const p = base.attributes.position, v = new THREE.Vector3();
  for (const [x, y, z, r, sy = 0.75] of list) for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    pos.push(v.x * r + x, v.y * r * sy + y, v.z * r + z);
    v.y /= sy; v.normalize(); nor.push(v.x, v.y, v.z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}
const MAT = {
  stone: std(0xfff4de), stair: std(0xffffff),
  tops: [0xff9f7a, 0xffc95c, 0xf58fa8, 0xc9a2ea].map(c => std(c)),
  move: std(0x18b7a5), moveBody: std(0x0d6f6c),
  cloud: std(0xffffff, { emissive: 0x8aa0c8, emissiveIntensity: 0.25 }),
  sink: std(0xb9bfe0),
  gold: std(0xffc21c, { metalness: 0.35, roughness: 0.28, emissive: 0xc06a00, emissiveIntensity: 0.45 }),
  grass: std(0x86c97a), coin: std(0xffd84a, { emissive: 0xb87800, emissiveIntensity: 0.5 }), velvet: std(0xd8324a),
  rubber: std(0x24262b), rim: std(0xc9d0d8, { metalness: 0.4, roughness: 0.4 }),
  bark: std(0x7a4a28), wood: std(0xe2b277), ring: std(0xb67c45),
  barrel: std(0xc8372d), hoop: std(0xf4efe2),
  beam: new THREE.MeshBasicMaterial({ color: 0xffdf6b, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide })
};
const arrowTex = (() => {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const g = c.getContext('2d'); g.strokeStyle = '#eafffb'; g.lineWidth = 15; g.lineCap = g.lineJoin = 'round';
  g.beginPath(); g.moveTo(60, 34); g.lineTo(28, 64); g.lineTo(60, 94); g.moveTo(196, 34); g.lineTo(228, 64); g.lineTo(196, 94); g.moveTo(34, 64); g.lineTo(222, 64); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const arrowMat = new THREE.MeshBasicMaterial({ map: arrowTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
const arrowGeo = new THREE.PlaneGeometry(2.4, 1.2).rotateX(-Math.PI / 2);
const cloudGeos = [0, 1, 2].map(() => mergeSpheres(Array.from({ length: 6 }, (_, i) =>
  [(i - 2.5) * 1.5 + rand(-0.4, 0.4), rand(-0.3, 0.6), rand(-1, 1), rand(1.1, 2.1) * (1 - Math.abs(i - 2.5) * 0.15)])));
// 가라앉는 구름 발판: 윗면은 평평하게, 둘레에 뭉게구름
const sinkGeo = mergeSpheres(Array.from({ length: 14 }, (_, i) => {
  const a = i / 14 * Math.PI * 2; return [Math.cos(a) * 1.75, -0.42, Math.sin(a) * 1.65, rand(0.5, 0.68), 0.72];
}).concat([[0, -0.75, 0, 1.5, 0.45]]));

/* ───────── 황금 의자 ───────── */
function makeChair() {
  const g = new THREE.Group();
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
  add(rbox(1.05, 0.14, 0.95, 0.05), MAT.gold, 0, 0.5, 0);
  add(rbox(0.88, 0.12, 0.8, 0.05), MAT.velvet, 0, 0.59, 0);
  add(rbox(1.05, 1.25, 0.13, 0.06), MAT.gold, 0, 1.15, -0.46);
  add(rbox(0.78, 0.86, 0.09, 0.04), MAT.velvet, 0, 1.17, -0.4);
  add(rbox(0.78, 0.86, 0.09, 0.04), MAT.velvet, 0, 1.17, -0.52);
  const leg = new THREE.CylinderGeometry(0.07, 0.045, 0.45, 10), ball = new THREE.SphereGeometry(0.11, 14, 10);
  for (const x of [-0.43, 0.43]) {
    for (const z of [-0.38, 0.38]) add(leg, MAT.gold, x, 0.225, z);
    add(rbox(0.12, 0.1, 0.8, 0.04), MAT.gold, x * 1.12, 0.92, 0);
    add(rbox(0.09, 0.4, 0.09, 0.03), MAT.gold, x * 1.12, 0.72, 0.33);
    add(ball, MAT.gold, x * 1.1, 1.84, -0.46);
  }
  add(ball, MAT.gold, 0, 1.9, -0.46).scale.setScalar(1.6);
  return g;
}

/* ───────── 플랫폼 ───────── */
const world = new THREE.Group(); scene.add(world);
let platforms = [], gen;
const plat = i => platforms[i - platforms[0].i];

// 주 경로(platforms)는 언제나 오를 수 있게 이어지고, 갈림길(sides)이 그 옆에 붙는다
let sides = [], solids = [];
const rim = (p, s, c) => { // 중심에서 그 방향으로 가장자리까지의 거리
  const x = Math.abs(s * p.c - c * p.s), z = Math.abs(s * p.s + c * p.c);
  return Math.min(p.w / 2 / Math.max(x, 1e-3), p.d / 2 / Math.max(z, 1e-3));
};
const newPlat = (i, type, yaw) => ({ i, type, fuse: 0, sunk: 0, vs: 0, dx: 0, dy: 0, dz: 0, chair: null, coins: [], shown: false, pop: 0, extra: [], yaw, s: Math.sin(yaw), c: Math.cos(yaw) });
const half = v => Math.round(v * 2) / 2;
function sizePlat(p, d) {
  if (p.type === 'move') { p.w = 3.5; p.d = 3.5; }
  else if (p.type === 'sink') { p.w = 3.6; p.d = 3.4; }
  else if (p.type === 'stair') { p.w = 4; p.d = 1.6; }
  else { p.w = half(lerp(rand(3, 5.5), rand(2.5, 4.5), d)); p.d = half(lerp(rand(3, 6), rand(2.5, 5), d)); }
}

function addPlatform() {
  const i = gen.i++, d = Math.min(1, i / 160), prev = platforms[platforms.length - 1];
  const chair = i === gen.chairAt;
  if (chair) { gen.stairs = 0; gen.chairAt = i + (rand(160, 256) | 0); }
  let type = 'normal';
  const special = prev && (prev.type === 'move' || prev.type === 'sink');
  if (i > 0) {
    if (gen.stairs > 0) { type = 'stair'; gen.stairs--; }
    else if (!chair && i > 3) {
      if (Math.random() < 0.08) { type = 'stair'; gen.stairs = 5 + (Math.random() * 5 | 0); gen.curl = pick([-1, 1]) * rand(0.08, 0.2); }
      else if (!(special && Math.random() < 0.45)) {
        const q = Math.random();
        if (q < 0.2 + 0.14 * d) type = 'move'; else if (q < 0.38 + 0.26 * d) type = 'sink';
      }
    }
  }
  const spiral = type === 'stair' && prev.type === 'stair';
  let dir = gen.heading, yaw = gen.heading;
  if (spiral) dir = yaw = gen.heading = clamp(gen.heading + gen.curl, -1.2, 1.2);
  else if (i > 0) {
    // 좌우로 꺾이는 지그재그
    gen.heading = clamp(gen.heading + rand(-0.3, 0.3), -0.9, 0.9);
    gen.zig = Math.random() < 0.75 ? -gen.zig : gen.zig;
    dir = gen.heading + gen.zig * rand(0.15, lerp(0.65, 0.95, d));
    yaw = gen.heading + (type === 'stair' ? 0 : rand(-0.35, 0.35));
  }
  const p = newPlat(i, type, yaw); sizePlat(p, d);
  if (i === 0) { p.w = p.d = 9; }
  if (chair) { p.w = p.d = 5; }

  let gap = lerp(rand(0.8, 2), rand(1.8, 3.2), d), rise = rand(0.8, 1.6);
  if (spiral) { gap = -0.12; rise = 0.4; }
  else if (i > 3 && !special && type !== 'move' && type !== 'sink') {
    const q = Math.random(); // 높은 턱, 또는 한 번 내려갔다 오르는 길
    if (q < 0.24) { rise = rand(2, 2.6); gap = Math.min(gap, 2); } else if (q < 0.38) rise = rand(-0.9, 0);
  } else gap = Math.min(gap, 2.4);
  if (i === 0) { p.bx = p.by = p.bz = 0; }
  else {
    const sn = Math.sin(dir), cs = Math.cos(dir), dist = rim(prev, sn, cs) + rim(p, sn, cs) + gap;
    p.bx = prev.bx + sn * dist; p.bz = prev.bz + cs * dist; p.by = prev.by + rise;
  }
  buildPlat(p, chair);
  if (i > 1 && !chair && Math.random() < 0.18) addCoins(p);
  if (i % 2 === 0) for (const side of [-1, 1]) {
    const c = new THREE.Mesh(pick(cloudGeos), MAT.cloud), o = side * rand(24, 64), f = rand(-8, 30);
    c.position.set(p.x + p.c * o + p.s * f, p.y + rand(-16, 14), p.z - p.s * o + p.c * f);
    c.scale.setScalar(rand(0.9, 2.6)); c.rotation.y = rand(0, 6);
    world.add(c); p.extra.push(c);
  }
  platforms.push(p); solids.push(p);
  if (i > 4) addSide(plat(i - 2), d);
}

// 두 칸 앞까지 길이 정해진 뒤, 겹치지 않는 자리에만 갈림길을 놓는다
function addSide(m, d) {
  if (m.i < 2 || (m.type === 'stair' && m.i % 3)) return;
  if (gen.branch <= 0) { gen.branch = 2 + (Math.random() * 5 | 0); gen.branchSide = -gen.branchSide; }
  gen.branch--;
  for (const side of [gen.branchSide, -gen.branchSide]) {
    const q = Math.random(), type = q < 0.5 ? 'normal' : q < 0.72 ? 'move' : 'sink';
    const p = newPlat(m.i, type, m.yaw + rand(-0.5, 0.5)); sizePlat(p, d);
    if (type === 'normal') { p.w = half(rand(2, 3.5)); p.d = half(rand(2, 3.5)); }
    const a = m.yaw + rand(-0.3, 0.3), sn = side * Math.cos(a), cs = -side * Math.sin(a);
    const dist = rim(m, sn, cs) + rim(p, sn, cs) + rand(1, 2.4) + (m.type === 'move' ? 1 : 0) + (type === 'move' ? 1 : 0);
    p.bx = m.bx + sn * dist; p.bz = m.bz + cs * dist; p.by = m.by + rand(-0.5, 1.6);
    const size = b => Math.hypot(b.w, b.d) / 2 + (b.type === 'move' ? 1 : 0);
    if (solids.some(b => Math.abs(b.by - p.by) < 3.2 && Math.hypot(b.bx - p.bx, b.bz - p.bz) < (size(b) + size(p)) * 0.86)) continue;
    buildPlat(p, false); if (Math.random() < 0.35) addCoins(p); sides.push(p); solids.push(p);
    if (Math.random() < 0.2) return; // 대개 양쪽에 하나씩
  }
}

const coinGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.08, 24).rotateX(Math.PI / 2);
const coinRim = new THREE.TorusGeometry(0.34, 0.05, 8, 28), coinMark = new THREE.BoxGeometry(0.09, 0.32, 0.12);
function addCoins(p) {
  const n = p.type === 'stair' ? 1 : 1 + (Math.random() * 2 | 0), high = Math.random() < 0.2 ? 2.7 : 0.85; // 가끔은 뛰어야 닿는 높이
  const along = p.w > p.d, room = Math.max(p.w, p.d) / 2 - 0.6;
  for (let k = 0; k < n; k++) {
    const o = n === 1 ? 0 : lerp(-room, room, k / (n - 1)) * 0.8, g = new THREE.Group();
    g.add(new THREE.Mesh(coinGeo, MAT.coin), new THREE.Mesh(coinRim, MAT.gold), new THREE.Mesh(coinMark, MAT.gold));
    g.position.set(along ? o : 0, high, along ? 0 : o); p.group.add(g);
    p.coins.push({ g, x: g.position.x, y: high, z: g.position.z });
  }
}
function takeCoins() {
  for (const p of solids) if (p.shown && p.coins.length) for (let k = p.coins.length - 1; k >= 0; k--) {
    const c = p.coins[k], x = p.x + c.x * p.c + c.z * p.s, y = p.y + c.y, z = p.z - c.x * p.s + c.z * p.c;
    if (Math.hypot(x - player.x, z - player.z) > 0.85 || y < player.y - 0.3 || y > player.y + 1.9) continue;
    p.group.remove(c.g); p.coins.splice(k, 1); coins++;
    sfx.coin(); burst(x, y, z, 9, () => 0xffd84a, 3, 0.45);
  }
}

function buildPlat(p, chair) {
  const { i, type } = p, d = Math.min(1, i / 160);
  p.x = p.bx; p.y = p.by; p.z = p.bz;
  if (type === 'move') { p.vert = Math.random() < 0.3; p.amp = p.vert ? 0.7 : lerp(1.1, 1.9, Math.random() * (0.5 + d / 2)); p.off = (Math.random() * 4 | 0) / 4; }

  const g = p.group = new THREE.Group();
  const mesh = (geo, mat, y) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; m.receiveShadow = m.castShadow = true; g.add(m); return m; };
  if (type === 'sink') {
    mesh(sinkGeo, MAT.sink, 0);
    mesh(rbox(3.5, 0.3, 3.3, 0.14), MAT.sink, -0.15);
  } else if (type === 'move') {
    mesh(rbox(p.w, 0.3, p.d), MAT.move, -0.15);
    mesh(rbox(p.w - 0.7, 0.3, p.d - 0.7), MAT.moveBody, -0.4);
    const a = new THREE.Mesh(arrowGeo, arrowMat); a.position.y = 0.012; if (p.vert) a.rotation.y = Math.PI / 2; g.add(a);
  } else {
    const top = i === 0 ? MAT.grass : type === 'stair' ? MAT.stair : MAT.tops[(i / 12 | 0) % MAT.tops.length];
    mesh(rbox(p.w, 0.26, p.d), top, -0.13);
    mesh(rbox(p.w - 0.3, 0.5, p.d - (type === 'stair' ? 0.1 : 0.3)), MAT.stone, -0.44);
  }
  if (i === 0) decorateStart(g);
  if (chair) {
    p.chair = makeChair();
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 26, 24, 1, true), MAT.beam);
    beam.position.y = 13; beam.name = 'beam'; p.chair.add(beam); g.add(p.chair);
  }
  g.rotation.y = p.yaw; g.position.set(p.x, p.y, p.z);
  g.visible = false;
  world.add(g);
}

function decorateStart(g) { // 빨랫줄에서 탈출한 청바지
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); };
  const pole = new THREE.CylinderGeometry(0.08, 0.08, 3.4, 10);
  for (const x of [-3.6, 3.6]) { add(pole, MAT.wood, x, 1.7, -3.2); add(rbox(0.12, 0.12, 1, 0.04), MAT.wood, x, 3.25, -3.2); }
  add(new THREE.CylinderGeometry(0.02, 0.02, 7.2, 6).rotateZ(Math.PI / 2), MAT.hoop, 0, 3.2, -3.2);
  const shirt = (x, mat) => { add(rbox(0.9, 1.1, 0.1, 0.04), mat, x, 2.6, -3.2); add(rbox(1.5, 0.38, 0.09, 0.04), mat, x, 2.98, -3.2); };
  shirt(-2.1, MAT.hoop); shirt(2.2, MAT.barrel);
  for (const x of [-0.45, 0.45]) add(rbox(0.07, 0.24, 0.1, 0.03), MAT.tops[1], x, 3.24, -3.2);
}

// 발판은 박자마다 하나씩 나타난다
let shown = -1, beat = 0, beatRate = 2, lastBeat = 0, lastQuarter = 0, pulse = 0;
function reveal() {
  shown++;
  for (const p of solids) if (p.i === shown) p.shown = p.group.visible = true;
}
const reach = p => { // 청바지에서 발판 가장자리까지의 수평 거리
  const dx = player.x - p.x, dz = player.z - p.z;
  return Math.hypot(Math.max(0, Math.abs(dx * p.c - dz * p.s) - p.w / 2), Math.max(0, Math.abs(dx * p.s + dz * p.c) - p.d / 2));
};
const canReveal = () => state === 'play' && shown < gen.i - 3 && solids.some(p => p.i === shown + 1 && reach(p) <= SHOW_DIST);
music.onPop(canReveal);
function stepBeat(h) {
  beat += beatRate * h;
  if (Math.floor(beat) > lastBeat) {
    lastBeat = Math.floor(beat); pulse = 1;
    if (canReveal()) reveal();
    if (lastBeat % 4 === 0 && obsTimer < 0 && state === 'play' && !player.fly) { // 장애물은 마디 첫 박에
      spawnObstacle(); obsTimer = lerp(rand(6, 9), rand(2.6, 4.4), Math.min(1, player.idx / 160));
    }
  }
  if (Math.floor(beat * 4) > lastQuarter) { lastQuarter = Math.floor(beat * 4); if ((player.fly || plat(shown + 1)?.type === 'stair') && canReveal()) reveal(); } // 계단과 비행은 촘촘하게
}
function syncBeat() { // 귀에 들리는 박자를 부드럽게 따라간다
  const b = music.heardBeat(), v = music.bps(); beatRate = v;
  if (b === null) return;
  const e = b - beat;
  if (Math.abs(e) > 1) setBeat(b); else beatRate = v + clamp(e * 5, -v * 0.6, v * 0.6);
}
function setBeat(b) { beat = b; lastBeat = Math.floor(b); lastQuarter = Math.floor(b * 4); }

function stepPlatforms(h) {
  for (const p of solids) {
    const ox = p.x, oy = p.y, oz = p.z;
    if (p.type === 'move') {
      const o = Math.sin((beat / 8 + p.off) * Math.PI * 2) * p.amp; // 여덟 박자에 한 번 왕복
      if (p.vert) p.y = p.by + o; else { p.x = p.bx + p.c * o; p.z = p.bz - p.s * o; }
    } else if (p.type === 'sink') {
      if (player.on === p && !p.fuse) p.fuse = h;
      if (p.fuse) {
        p.fuse += h;
        if (p.fuse > SINK_SHAKE && p.shown) { p.vs += GRAVITY * h; p.sunk += p.vs * h; }
        if (p.fuse > SINK_GONE && p.shown) p.shown = p.group.visible = false;
        if (p.fuse > SINK_BACK) { p.fuse = p.sunk = p.vs = p.pop = 0; p.shown = p.group.visible = true; }
      }
      p.y = p.by - p.sunk;
    }
    p.dx = p.x - ox; p.dy = p.y - oy; p.dz = p.z - oz;
  }
}
function inside(p, x, z, m) {
  const dx = x - p.x, dz = z - p.z;
  return Math.abs(dx * p.c - dz * p.s) < p.w / 2 + m && Math.abs(dx * p.s + dz * p.c) < p.d / 2 + m;
}
function clearWorld() {
  for (const o of obstacles) scene.remove(o.group);
  obstacles.length = 0;
  for (const p of solids) { world.remove(p.group); p.extra.forEach(c => world.remove(c)); }
  platforms = []; sides = []; solids = [];
}
function streamWorld() {
  while (gen.i <= player.idx + AHEAD) addPlatform();
  while (shown < Math.max(1, player.idx)) reveal();
  while (platforms[0].i < player.idx - BEHIND) {
    const p = platforms.shift(); world.remove(p.group); p.extra.forEach(c => world.remove(c));
    if (p.chair) p.chair.traverse(m => m.name === 'beam' && m.geometry.dispose());
    for (const q of sides) if (q.i <= p.i) world.remove(q.group);
    sides = sides.filter(q => q.i > p.i); solids = [...platforms, ...sides];
  }
}

/* ───────── 굴러오는 장애물 ───────── */
const obstacles = [];
const across = g => g.rotateZ(Math.PI / 2);
const GEO = {
  tire: new THREE.TorusGeometry(0.52, 0.24, 14, 30).rotateY(Math.PI / 2), hub: across(new THREE.CylinderGeometry(0.33, 0.33, 0.2, 20)),
  tread: rbox(0.36, 0.09, 0.13, 0.03), log: across(new THREE.CylinderGeometry(0.48, 0.48, 3, 14)),
  logEnd: across(new THREE.CylinderGeometry(0.42, 0.42, 3.03, 20)), logRing: across(new THREE.CylinderGeometry(0.24, 0.24, 3.05, 18)),
  knot: new THREE.CylinderGeometry(0.1, 0.13, 0.25, 8),
  barrel: new THREE.LatheGeometry([[0, -0.7], [0.5, -0.7], [0.62, -0.3], [0.65, 0], [0.62, 0.3], [0.5, 0.7], [0, 0.7]].map(a => new THREE.Vector2(...a)), 22).rotateZ(Math.PI / 2),
  hoop: new THREE.TorusGeometry(0.63, 0.045, 8, 26).rotateY(Math.PI / 2)
};
function spawnObstacle() {
  const idx = Math.min(player.idx + 8, gen.i - 3), p = plat(idx), kind = pick(['tire', 'tire', 'log', 'log', 'barrel']);
  const group = new THREE.Group(), roll = new THREE.Group(); group.add(roll);
  const add = (g, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; roll.add(o); return o; };
  let r, half;
  if (kind === 'tire') {
    r = 0.78; half = 0.24; add(GEO.tire, MAT.rubber); add(GEO.hub, MAT.rim);
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; add(GEO.tread, MAT.rubber, 0, Math.cos(a) * 0.76, Math.sin(a) * 0.76).rotation.x = a; }
  } else if (kind === 'log') {
    r = 0.48; half = 1.5; add(GEO.log, MAT.bark); add(GEO.logEnd, MAT.wood); add(GEO.logRing, MAT.ring);
    add(GEO.knot, MAT.bark, 0.7, 0.5, 0); add(GEO.knot, MAT.bark, -0.6, -0.5, 0);
  } else { r = 0.65; half = 0.7; add(GEO.barrel, MAT.barrel); add(GEO.hoop, MAT.hoop, 0.27); add(GEO.hoop, MAT.hoop, -0.27); }
  const d = Math.min(1, player.idx / 160);
  const o = { kind, group, roll, r, half, idx, vy: 0, yaw: p.yaw, lat: rand(-1, 1) * (kind === 'log' ? 0.4 : 1.2), speed: rand(5, 6) + d * 2.2, x: p.x, y: p.y + 6, z: p.z, warned: false };
  scene.add(group); obstacles.push(o);
  return o;
}
function stepObstacles(h) {
  for (let n = obstacles.length - 1; n >= 0; n--) {
    const o = obstacles[n]; let t = o.idx >= platforms[0].i ? plat(o.idx) : null;
    if (!t || o.idx < player.idx - 5 || o.y < t.y - 18) { scene.remove(o.group); obstacles.splice(n, 1); continue; }
    const lat = clamp(o.lat, 0.6 - t.w / 2, t.w / 2 - 0.6), dx = t.x + t.c * lat - o.x, dz = t.z - t.s * lat - o.z, len = Math.hypot(dx, dz);
    if (len < 0.35) { o.idx--; continue; }
    o.dx = dx / len; o.dz = dz / len;
    o.x += o.dx * o.speed * h; o.z += o.dz * o.speed * h;
    const yaw = Math.atan2(-o.dx, -o.dz); let e = yaw - o.yaw; e = Math.atan2(Math.sin(e), Math.cos(e)); o.yaw += e * Math.min(1, h * 6);
    o.vy -= GRAVITY * h; const prev = o.y; o.y += o.vy * h;
    let held = false;
    for (const p of solids) {
      const g = p.y + o.r;
      if ((p.shown || p.i > shown) && o.y > g - 0.35 && o.y < g + 1 && inside(p, o.x, o.z, 0.1)) held = true;
      if ((p.shown || p.i > shown) && o.vy <= 0 && prev >= g - 0.35 && o.y <= g && inside(p, o.x, o.z, 0.1)) {
        if (o.vy < -5) { const q = Math.hypot(o.x - player.x, o.z - player.z); if (q < 26) sfx.thud(1 - q / 26); o.vy *= -0.32; } else o.vy = 0;
        o.y = g; o.hop = false;
      }
    }
    // 발판을 벗어나는 순간, 다음 발판에 닿을 만큼 튀어 오른다
    if (!held && !o.hop) {
      o.hop = true;
      const T = Math.max(0.15, (len - rim(t, o.dx, o.dz) + 0.7) / o.speed);
      o.vy = clamp((t.y + o.r - o.y) / T + GRAVITY * T / 2, o.vy, 17);
    }
    o.roll.rotation.x -= o.speed / o.r * h;
    o.near = clamp(1 - Math.hypot(o.x - player.x, o.y - player.y, o.z - player.z) / 38, 0, 1);
    if (o.kind === 'log' && held && (o.knock = (o.knock || 0) + o.speed / o.r * h) > 1.5) { o.knock = rand(0, 0.5); sfx.knock(o.near); } // 옹이가 바닥을 치는 소리
    if (state === 'play' && player.safe <= 0 && !player.fly) {
      const ax = player.x - o.x, az = player.z - o.z, c = Math.cos(o.yaw), s = Math.sin(o.yaw);
      const along = Math.abs(ax * c - az * s), fwd = ax * s + az * c, up = clamp(o.y, player.y + 0.1, player.y + 1.55) - o.y;
      if (along < o.half + 0.22 && Math.hypot(fwd, up) < o.r + 0.17) hit(o);
    }
  }
}
function hit(o) {
  player.vx = o.dx * 5.5; player.vz = o.dz * 5.5; player.vy = 6.5;
  player.on = null; player.coyote = 0; player.stun = 0.5; player.safe = 1.3;
  sfx.hit(); shake = 0.45; burst(player.x, player.y + 0.8, player.z, 14, () => 0xffe08a, 5);
}

/* ───────── 입자와 무지개 띠 ───────── */
const PN = 420, parts = Array.from({ length: PN }, () => ({ life: 0 }));
const pPos = new Float32Array(PN * 3).fill(-9999), pCol = new Float32Array(PN * 3);
const pGeo = new THREE.BufferGeometry();
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3)); pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
const dot = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.beginPath(); g.arc(32, 32, 28, 0, 7); g.fill(); return new THREE.CanvasTexture(c);
})();
const points = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.24, map: dot, alphaTest: 0.4, vertexColors: true }));
points.frustumCulled = false; scene.add(points);
let pi = 0; const tmpC = new THREE.Color();
function burst(x, y, z, n, color, power = 3, life = 0.7) {
  while (n--) {
    const p = parts[pi], v = new THREE.Vector3().randomDirection().multiplyScalar(rand(0.3, 1) * power);
    Object.assign(p, { x, y, z, vx: v.x, vy: Math.abs(v.y), vz: v.z, life: life * rand(0.6, 1.3) });
    tmpC.set(color()); tmpC.toArray(pCol, pi * 3); pi = (pi + 1) % PN;
  }
  pGeo.attributes.color.needsUpdate = true;
}
function updateParticles(dt) {
  parts.forEach((p, i) => {
    if (p.life > 0) { p.life -= dt; p.vy -= 7 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; }
    const on = p.life > 0; pPos[i * 3] = on ? p.x : 0; pPos[i * 3 + 1] = on ? p.y : -9999; pPos[i * 3 + 2] = on ? p.z : 0;
  });
  pGeo.attributes.position.needsUpdate = true;
}
const RAINBOW = ['#ff3b3b', '#ff962b', '#ffe235', '#44d65f', '#2fb0ff', '#4c55f0', '#b14cf5'];
const RN = 200, ribPos = new Float32Array(RN * 6), ribbon = (() => {
  const c = document.createElement('canvas'); c.width = 7; c.height = 1; const g = c.getContext('2d');
  RAINBOW.forEach((k, i) => { g.fillStyle = k; g.fillRect(i, 0, 1, 1); });
  const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.BufferGeometry(), uv = [], idx = [];
  for (let i = 0; i < RN; i++) { uv.push(0, 0.5, 1, 0.5); if (i < RN - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); }
  geo.setAttribute('position', new THREE.BufferAttribute(ribPos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide, depthWrite: false, fog: false }));
  m.frustumCulled = false; m.visible = false; scene.add(m); return m;
})();
let ribN = 0;
function pushRibbon(x, y, z, yaw) {
  if (ribN >= RN) return;
  const c = Math.cos(yaw) * 1.1, s = Math.sin(yaw) * 1.1;
  for (let i = ribN; i < RN; i++) ribPos.set([x + c, y, z - s, x - c, y, z + s], i * 6);
  ribN++; ribbon.geometry.attributes.position.needsUpdate = true;
}

/* ───────── 배경을 지나가는 비행기와 새 ───────── */
const flyers = []; let flyTimer = 3;
const FLY = {
  body: new THREE.CapsuleGeometry(0.75, 6.5, 6, 14).rotateZ(Math.PI / 2), wing: rbox(1.7, 0.16, 9, 0.07), tail: rbox(0.9, 0.12, 3.2, 0.05), fin: rbox(1, 1.6, 0.14, 0.05),
  glass: rbox(0.7, 0.4, 1.1, 0.15), engine: new THREE.CapsuleGeometry(0.3, 0.8, 4, 10).rotateZ(Math.PI / 2), trail: new THREE.PlaneGeometry(34, 0.35).translate(-21, 0, 0),
  bird: new THREE.SphereGeometry(0.32, 10, 8).scale(1.9, 0.75, 0.8), feather: new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0.35, 0, 0, -0.4, 0, 0, -0.25, 0, 1.5], 3))
};
FLY.feather.computeVertexNormals();
const flyMat = { white: std(0xffffff), red: std(0xe2483d), glass: std(0x35507c), bird: std(0x33415f, { side: THREE.DoubleSide }), trail: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide }) };
function spawnFlyer(kind = Math.random() < 0.45 ? 'plane' : 'birds') {
  const group = new THREE.Group(), wings = [], side = pick([-1, 1]), s = Math.sin(camYaw), c = Math.cos(camYaw);
  const add = (geo, mat, x, y, z, to = group) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); to.add(m); return m; };
  if (kind === 'plane') {
    add(FLY.body, flyMat.white, 0, 0, 0); add(FLY.wing, flyMat.red, 0.2, -0.1, 0); add(FLY.tail, flyMat.red, -3.5, 0.2, 0); add(FLY.fin, flyMat.red, -3.6, 0.9, 0); add(FLY.glass, flyMat.glass, 3.2, 0.4, 0);
    for (const z of [-2.4, 2.4]) { add(FLY.engine, flyMat.white, 0.6, -0.4, z); add(FLY.trail, flyMat.trail, 0, -0.4, z); }
  } else for (let i = 0, n = 3 + (Math.random() * 5 | 0); i < n; i++) { // V자 편대
    const k = Math.ceil(i / 2), b = new THREE.Group(); b.position.set(-k * 1.9, rand(-0.3, 0.3), (i % 2 ? 1 : -1) * k * 1.6); group.add(b);
    add(FLY.bird, flyMat.bird, 0, 0, 0, b);
    for (const z of [1, -1]) { const w = add(FLY.feather, flyMat.bird, 0, 0.05, 0, b); w.scale.z = z; wings.push({ w, z, off: i * 0.7 }); }
  }
  const depth = kind === 'plane' ? rand(48, 80) : rand(24, 42), wide = depth * Math.max(0.9, camera.aspect) + 12, speed = kind === 'plane' ? 15 : 7;
  const dx = -c * side, dz = s * side; // 화면을 가로지르는 방향
  group.position.set(player.x + s * depth - dx * wide, player.y + rand(-3, 7), player.z + c * depth - dz * wide);
  group.rotation.y = Math.atan2(-dz, dx); group.scale.setScalar(kind === 'plane' ? 1.2 : 1.1);
  scene.add(group); flyers.push({ kind, group, wings, vx: dx * speed, vz: dz * speed, life: wide * 2 / speed + 3 });
}
function updateFlyers(dt) {
  if (state === 'play' && (flyTimer -= dt) < 0) { flyTimer = rand(7, 16); if (flyers.length < 3) spawnFlyer(); }
  for (let i = flyers.length - 1; i >= 0; i--) {
    const f = flyers[i]; f.life -= dt;
    f.group.position.x += f.vx * dt; f.group.position.z += f.vz * dt;
    if (f.kind === 'birds') f.group.position.y += Math.sin(time * 1.3 + i) * dt * 0.5;
    for (const { w, z, off } of f.wings) w.rotation.x = -z * (0.15 + Math.sin(time * 9 + off) * 0.6);
    if (f.life < 0) { scene.remove(f.group); flyers.splice(i, 1); }
  }
}

/* ───────── 아래에서 차오르는 구름 ───────── */
const SEA = 130, puffs = Array.from({ length: 140 }, () => ({ x: rand(0, SEA), z: rand(0, SEA), r: rand(5, 10), low: rand(-0.2, 0.9), off: rand(0, 6) }));
const seaMat = std(0xa9b6dc, { emissive: 0x6f7fb4, emissiveIntensity: 0.22 });
const sea = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), seaMat, puffs.length);
const seaFloor = new THREE.Mesh(new THREE.CircleGeometry(420, 48).rotateX(-Math.PI / 2), seaMat);
sea.frustumCulled = false; scene.add(sea, seaFloor);
const seaM = new THREE.Matrix4(), wrap = v => ((v % SEA) + SEA) % SEA - SEA / 2;
function drawSea() {
  seaFloor.position.set(player.x, flood - 1.6, player.z);
  puffs.forEach((q, i) => { // 청바지 둘레를 따라 돌려 쓰고, 끝에서는 작아져 티가 나지 않는다
    const dx = wrap(q.x - player.x), dz = wrap(q.z - player.z), k = q.r * clamp((SEA / 2 - Math.max(Math.abs(dx), Math.abs(dz))) / 14, 0.001, 1);
    seaM.makeScale(k, k * 0.32, k).setPosition(player.x + dx, flood - k * 0.32 - q.low + Math.sin(time * 0.8 + q.off) * 0.2, player.z + dz);
    sea.setMatrixAt(i, seaM);
  });
  sea.instanceMatrix.needsUpdate = true;
}
function stepFlood(h) {
  if (player.idx < 4 || player.fly || player.save) return; // 첫 몇 칸에서는 기다려 준다
  flood += lerp(0.4, 0.9, Math.min(1, player.idx / 160)) * h;
  flood += clamp(score - FLOOD_GAP - flood, 0, 8 * h); // 빨리 올라가도 멀리 떨어지지 않는다
}

/* ───────── 빨랫줄 구조 ───────── */
const line = { t: 9, x: 0, y: 0, z: 0, yaw: 0 }, lineG = new THREE.Group(); scene.add(lineG);
const ropeMat = std(0xfff6e2), pegMat = std(0xf0a63a), ropeGeo = new THREE.CylinderGeometry(0.05, 0.05, 1, 8);
const ropes = [-1, 1].map(side => {
  const m = new THREE.Mesh(ropeGeo, ropeMat), peg = new THREE.Mesh(rbox(0.14, 0.42, 0.14, 0.04), pegMat), c = new THREE.Mesh(cloudGeos[0], MAT.cloud);
  c.position.x = side * 7; c.scale.setScalar(0.6); lineG.add(m, peg, c); return { side, m, peg };
});
function drawLine(dt) {
  line.t += dt; lineG.visible = line.t < 1.9; if (!lineG.visible) return;
  const u = line.t - CATCH, sag = player.save && u < 0 ? player.y - line.y : Math.cos(u * 24) * Math.exp(-u * 3.5) * -0.9;
  lineG.position.set(line.x, line.y, line.z); lineG.rotation.y = line.yaw; lineG.scale.setScalar(clamp((1.9 - line.t) / 0.25, 0.01, 1));
  for (const { side, m, peg } of ropes) {
    m.position.set(side * 3.5, sag / 2, 0); m.scale.y = Math.hypot(7, sag); m.rotation.z = Math.atan2(-7 * side, -sag) ;
    peg.position.set(side * 0.7, sag * 0.9 + 0.1, 0);
  }
}
function rescue() { // 한 판에 한 번, 떨어지는 청바지를 받아 마지막 발판으로 튕겨 올린다
  const p = player; let d = null;
  for (let i = p.idx; i >= platforms[0].i && !d; i--) { const q = plat(i); if (q.type === 'normal' || q.type === 'stair') d = q; }
  if (!d) { d = plat(p.idx); d.type = 'normal'; d.fuse = d.sunk = d.vs = 0; d.y = d.by; d.shown = d.group.visible = true; }
  const y = Math.max(p.y, flood + 2.6);
  p.ropes--; p.save = { t: 0, x: p.x, y, z: p.z, d }; Object.assign(p, { on: null, vx: 0, vz: 0, stun: 0, safe: 9, coyote: 0, buffer: 0 });
  Object.assign(line, { t: 0, x: p.x, y, z: p.z, yaw: camYaw });
  toast('빨랫줄이 받아줬다!'); sfx.rescue();
}
function stepSave(h) {
  const p = player, f = p.save, was = p.y; f.t += h;
  if (f.t < CATCH) { p.x = f.x; p.z = f.z; p.y = f.y - Math.sin(f.t / CATCH * Math.PI) * 1.5; }
  else {
    const u = Math.min(1, (f.t - CATCH) / TOSS), e = u * u * (3 - 2 * u);
    p.x = lerp(f.x, f.d.x, e); p.z = lerp(f.z, f.d.z, e); p.y = lerp(f.y, f.d.y, Math.sin(u * Math.PI / 2)) + Math.sin(u * Math.PI) * 3;
    if (Math.random() < 0.3) burst(p.x, p.y, p.z, 1, () => pick([0xffffff, 0xf0a63a]), 2, 0.5);
    if (u >= 1) {
      p.save = null; p.on = f.d; p.idx = f.d.i; p.y = f.d.y; p.vy = 0; p.safe = 2; jeans.squash = 0.25; sfx.land(1);
      obsTimer = Math.max(obsTimer, 3); burst(p.x, p.y + 0.3, p.z, 18, () => 0xffffff, 4);
      return;
    }
  }
  p.vy = (p.y - was) / h;
  flood = Math.min(flood, Math.max(f.d.y - 10, flood - 14 * h)); // 다시 시작할 틈을 준다
}

/* ───────── 플레이어 ───────── */
const jeans = new Jeans(); scene.add(jeans.root);
const marker = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.4, 28).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0x152c52, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
scene.add(marker);
const player = {};
let state = 'menu', score = 0, coins = 0, best = 0, milestone = 100, obsTimer = 0, shake = 0, camYaw = 0, time = 0;
const total = () => Math.floor(score) + coins;
let beaten = false, flood = -FLOOD_GAP;
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();

function reset() {
  if (platforms.length) clearWorld();
  gen = { i: 0, heading: 0, stairs: 0, curl: 0, zig: pick([-1, 1]), branch: 0, branchSide: pick([-1, 1]), chairAt: 30 + (Math.random() * 21 | 0) };
  Object.assign(player, { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, on: null, idx: 0, coyote: 0, buffer: 0, stun: 0, safe: 0, fly: null, speed: 0 });
  shown = -1; setBeat(0); pulse = 0;
  streamWorld(); player.on = platforms[0];
  flyers.forEach(f => scene.remove(f.group)); flyers.length = 0; flyTimer = 3;
  score = coins = 0; milestone = 100; obsTimer = 7; shake = 0; camYaw = 0;
  best = myBest(); beaten = false; $('best').classList.remove('on');
  flood = -FLOOD_GAP; line.t = 9; Object.assign(player, { save: null, ropes: 1 });
  ribbon.visible = false; ribN = 0; $('rainbow').classList.remove('on'); $('toast').classList.remove('on'); jeans.glow(false); jeans.root.rotation.set(0, 0, 0);
  $('best').textContent = best ? `내 최고 기록 ${best}m` : '';
  $('meters').textContent = '0'; $('warn').classList.remove('on');
}

function sitDown(p) {
  const target = p.i + CHAIR_LEAP;
  while (gen.i <= target + 8) addPlatform();
  const dest = plat(target);
  if (dest.type === 'move' || dest.type === 'sink') { dest.type = 'normal'; } // 착지점은 멈춰 둔다
  const pts = [new THREE.Vector3(p.x, p.y, p.z)];
  for (let k = 1; k < CHAIR_LEAP; k++) {
    const q = plat(p.i + k); pts.push(new THREE.Vector3(q.bx, q.by + 2 + Math.sin(k / CHAIR_LEAP * Math.PI) * 3, q.bz));
  }
  pts.push(new THREE.Vector3(dest.x, dest.y, dest.z));
  const chair = p.chair; p.chair = null; p.group.remove(chair); chair.getObjectByName('beam').visible = false; scene.add(chair);
  player.fly = { t: -0.75, curve: new THREE.CatmullRomCurve3(pts), dest, chair, last: 0 };
  Object.assign(player, { x: p.x, y: p.y, z: p.z, vx: 0, vy: 0, vz: 0, yaw: p.yaw, on: null, stun: 0 });
  chair.position.set(p.x, p.y, p.z); chair.rotation.y = p.yaw;
  ribN = 0; ribbon.visible = true; ribbon.material.opacity = 1;
  $('rainbow').classList.add('on'); toast('무지개 점프! +10'); sfx.rainbow();
}
function stepFlight(h) {
  const f = player.fly; f.t += h;
  if (f.t > 0) {
    const u = clamp(f.t / FLIGHT, 0, 1), e = u * u * (3 - 2 * u);
    const pos = f.curve.getPointAt(e), tan = f.curve.getTangentAt(e);
    player.x = pos.x; player.y = pos.y; player.z = pos.z;
    player.yaw = Math.atan2(tan.x, tan.z);
    f.last += h; if (f.last > FLIGHT / (RN - 5)) { f.last = 0; pushRibbon(pos.x, pos.y + 0.25, pos.z, player.yaw); }
    if (Math.random() < 0.35) burst(pos.x, pos.y + 0.5, pos.z, 1, () => pick(RAINBOW), 3, 1);
    score = Math.max(score, player.y);
    while (player.idx < f.dest.i && e > (player.idx + 1 - (f.dest.i - CHAIR_LEAP)) / CHAIR_LEAP) player.idx++;
    if (u >= 1) {
      scene.remove(f.chair); burst(player.x, player.y + 0.7, player.z, 50, () => pick(RAINBOW), 7, 1.1);
      player.fly = null; player.on = f.dest; player.idx = f.dest.i; player.safe = 1.5; player.vy = 0; player.y = f.dest.y;
      jeans.squash = 0.25; $('rainbow').classList.remove('on'); sfx.land(1); obsTimer = Math.max(obsTimer, 2.5);
    }
  }
  if (player.fly) { f.chair.position.set(player.x, player.y, player.z); f.chair.rotation.y = player.yaw; }
}

function stepPlayer(h) {
  const p = player;
  p.safe -= h; p.stun -= h; p.buffer -= h; p.coyote -= h;
  if (p.fly) return stepFlight(h);
  if (p.save) return stepSave(h);
  const s = Math.sin(camYaw), c = Math.cos(camYaw);
  let ix = 0, iz = 0;
  if (state === 'play' && p.stun <= 0) {
    ix = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + stick.x;
    iz = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) + stick.y;
    const l = Math.hypot(ix, iz); if (l > 1) { ix /= l; iz /= l; }
  }
  const wx = (s * iz - c * ix) * SPEED, wz = (c * iz + s * ix) * SPEED;
  const acc = (p.stun > 0 ? 4 : p.on ? 70 : 38) * h, ex = wx - p.vx, ez = wz - p.vz, el = Math.hypot(ex, ez);
  if (el > 0) { const k = Math.min(1, acc / el); p.vx += ex * k; p.vz += ez * k; }
  if (Math.hypot(wx, wz) > 0.5) { let e = Math.atan2(wx, wz) - p.yaw; e = Math.atan2(Math.sin(e), Math.cos(e)); p.yaw += e * Math.min(1, h * 14); }
  if (p.on) { p.x += p.on.dx; p.y += p.on.dy; p.z += p.on.dz; }
  p.x += p.vx * h; p.z += p.vz * h;
  p.speed = Math.hypot(p.vx, p.vz);

  if (p.buffer > 0 && p.stun <= 0 && (p.on || p.coyote > 0)) {
    p.vy = JUMP; p.on = null; p.buffer = p.coyote = 0; sfx.jump(); jeans.squash = -0.16;
    burst(p.x, p.y + 0.1, p.z, 6, () => 0xffffff, 2, 0.4);
  }
  if (p.on) {
    let g = null;
    for (const q of solids) if (q.shown && q.y > p.y - 0.45 && q.y < p.y + STEP_UP && inside(q, p.x, p.z, EDGE) && (!g || q.y > g.y)) g = q;
    if (g) { p.on = g; p.y = g.y; p.vy = 0; } else { p.on = null; p.coyote = COYOTE; p.vy = 0; }
  } else {
    const prev = p.y; p.vy = Math.max(-38, p.vy - GRAVITY * h); p.y += p.vy * h;
    if (p.vy <= 0) for (const q of solids) {
      // 발끝이 살짝 모자라도 올라설 수 있게 0.3m 여유
      if (q.shown && prev >= q.y - 0.3 && p.y <= q.y + 0.001 && inside(q, p.x, p.z, EDGE)) {
        const v = -p.vy; p.on = q; p.y = q.y; p.vy = 0;
        jeans.squash = clamp(v / 60, 0.06, 0.28); sfx.land(v / 25); burst(p.x, p.y + 0.05, p.z, 5, () => 0xffffff, 2, 0.35); break;
      }
    }
  }
  if (p.on) {
    p.idx = p.on.i; score = Math.max(score, p.on.type === 'normal' || p.on.type === 'stair' ? p.y : p.on.by - p.on.sunk);
    if (p.on.chair && Math.hypot(p.x - p.on.x, p.z - p.on.z) < 1.15) sitDown(p.on);
  }
}

function step(h) {
  time += h; stepBeat(h);
  stepPlatforms(h);
  if (state !== 'menu') stepObstacles(h);
  if (state === 'menu') return;
  stepPlayer(h);
  if (state === 'play') takeCoins();
  if (state !== 'play') return;
  streamWorld();
  if (player.idx > 5 && !player.fly && !player.save) obsTimer -= h;
  stepFlood(h);
  music.mood(score, !!player.fly);
  const m = total();
  if (m >= milestone) { milestone = Math.floor(m / 100) * 100; toast(`${milestone}m 돌파!`); sfx.milestone(); milestone += 100; }
  if (best && !beaten && m > best) { beaten = true; toast('내 최고 기록 돌파!'); sfx.milestone(); $('best').textContent = '최고 기록 갱신 중!'; $('best').classList.add('on'); }
  const ref = plat(Math.max(platforms[0].i, player.idx - 3));
  if (player.fly || player.save) return;
  if (player.y < Math.max(flood, Math.min(ref.by, plat(player.idx).by) - 11)) player.ropes ? rescue() : gameOver();
}

/* ───────── 화면 갱신 ───────── */
let last = 0, accu = 0, slowT = 0, slowN = 0;
// 느린 기기에서는 해상도를 낮춰 프레임을 지킨다
function adapt(ms) {
  if (ms > 250) { slowT = slowN = 0; return; }
  slowT += ms; if (++slowN < 45) return;
  if (slowT / slowN > 23 && quality > 0.7) { quality = Math.max(0.7, quality * 0.82); renderer.setPixelRatio(quality); resize(); }
  slowT = slowN = 0;
}
function frame(now) {
  requestAnimationFrame(frame);
  const dt = clamp((now - last) / 1000 || 0, 0, 0.1); adapt(now - last); last = now;
  syncBeat(); accu += dt; while (accu >= H) { step(H); accu -= H; }
  draw(dt);
}
function draw(dt) {
  pulse *= Math.exp(-dt * 7);
  const beatGlow = calm ? 0 : pulse;
  for (const p of solids) {
    if (p.shown) for (const c of p.coins) c.g.rotation.y = time * 3 + c.x + c.z;
    let k = 1;
    if (p.shown && p.pop < 1) { p.pop = Math.min(1, p.pop + dt / 0.3); const q = p.pop - 1; k = Math.max(0.01, 1 + 2.7 * q * q * q + 1.7 * q * q); }
    const shake = p.fuse && p.fuse < SINK_SHAKE + 0.2 ? Math.sin(time * 55) * 0.07 * Math.min(1, p.fuse * 2) : 0; // 곧 떨어진다는 신호
    p.group.position.set(p.x + shake, p.y - (1 - Math.min(1, k)) * 1.2, p.z); p.group.scale.setScalar(k);
    for (const c of p.extra) { c.userData.s ??= c.scale.x; c.scale.setScalar(c.userData.s * (1 + beatGlow * 0.05)); }
  }
  for (const o of obstacles) { o.group.position.set(o.x, o.y, o.z); o.group.rotation.y = o.yaw; }
  const p = player, r = jeans.root;
  r.position.set(p.x, p.y, p.z); r.rotation.y = p.yaw;
  if (state === 'over') r.rotation.x += dt * 5;
  if (jeans.update(dt, { speed: p.speed, grounded: !!p.on, vy: p.vy, sit: !!p.fly, stun: p.stun > 0 || state === 'over' })) sfx.step();
  r.visible = !(p.safe > 0 && p.stun <= 0 && !p.fly && !p.save && state === 'play' && time * 12 % 2 < 0.6);
  if (p.fly) jeans.glow(true, time); else if (ribbon.visible) jeans.glow(false);
  if (ribbon.visible && !p.fly) { ribbon.material.opacity -= dt * 0.6; if (ribbon.material.opacity <= 0) ribbon.visible = false; }

  let ground = null;
  if (!p.on && !p.fly) for (const q of solids) if (q.shown && q.y <= p.y + 0.05 && inside(q, p.x, p.z, EDGE) && (!ground || q.y > ground.y)) ground = q;
  marker.visible = !!ground; if (ground) marker.position.set(p.x, ground.y + 0.02, p.z);

  const narrow = lerp(1.35, 1, clamp((camera.aspect - 0.45) / 0.75, 0, 1)); // 세로 화면에서는 뒤로 물러나 좌우를 더 보여준다
  // 카메라: 길이 이어지는 방향을 따라간다
  const a = plat(clamp(p.idx, platforms[0].i, gen.i - 4)), b = plat(a.i + 3);
  if (state === 'menu') {
    const t = Math.sin(time * 0.3) * 0.25, wide = innerWidth > 640;
    camera.position.set(Math.sin(2.75 + t) * -4.6, 1.9, Math.cos(2.75 + t) * -4.6);
    camera.lookAt(wide ? -1.25 : 0, wide ? 1.15 : 0.6, 0);
    camPos.set(0, 4.6, -8.8); camLook.set(0, 1.5, 3);
  } else {
    const way = Math.atan2(b.bx - a.bx, b.bz - a.bz);
    let e = (p.idx ? way : clamp(way, -0.12, 0.12)) - camYaw; // 출발점에서는 빨래가 청바지를 가리지 않게
    e = Math.atan2(Math.sin(e), Math.cos(e)); camYaw += e * (1 - Math.exp(-dt * 1.8));
    // 비행 중에는 옆으로 돌아 앉은 청바지를 보여주고, 착지 전에 뒤로 돌아온다
    const u = p.fly ? clamp((p.fly.t + 0.75) / (FLIGHT + 0.4), 0, 1) : 0, orbit = camYaw + Math.sin(u * Math.PI) * 2;
    const s = Math.sin(orbit), c = Math.cos(orbit), back = (p.fly ? 7.5 : 8.8) * narrow;
    const k = 1 - Math.exp(-dt * 9), ky = 1 - Math.exp(-dt * 5);
    if (state === 'play') {
      camPos.x += (p.x - s * back - camPos.x) * k; camPos.z += (p.z - c * back - camPos.z) * k; camPos.y += (p.y + (p.fly ? 2.8 : 4.6) * narrow - camPos.y) * (p.fly || p.save ? k : ky);
    }
    camLook.x += (p.x + s * 3 - camLook.x) * k; camLook.z += (p.z + c * 3 - camLook.z) * k; camLook.y += (p.y + 1.6 - camLook.y) * (p.save ? k : ky);
    camera.position.copy(camPos);
    shake = Math.max(0, shake - dt); if (shake) { camera.position.x += rand(-1, 1) * shake * 0.5; camera.position.y += rand(-1, 1) * shake * 0.5; }
    camera.lookAt(camLook);
  }
  const portrait = lerp(16, 0, clamp((camera.aspect - 0.45) / 0.75, 0, 1)), fov = (p.fly && p.fly.t > 0 ? 74 : 58) + portrait;
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * (1 - Math.exp(-dt * 4)); camera.updateProjectionMatrix(); }
  sky.position.copy(camera.position); stars.position.copy(camera.position);
  sun.position.set(p.x - 13, p.y + 30, p.z - 9); sun.target.position.set(p.x, p.y, p.z + 5);
  setSky(state === 'menu' ? 0 : score);
  updateParticles(dt); updateFlyers(dt); drawSea(); drawLine(dt);
  let rumble = 0; for (const o of obstacles) rumble = Math.max(rumble, (o.near || 0) * (o.kind === 'log' ? 1 : 0.35));
  sfx.rumble(state === 'play' && !p.fly ? rumble : 0);
  $('meters').textContent = total(); $('up').textContent = Math.floor(score); $('coins').textContent = coins;
  $('rope').hidden = !player.ropes;
  const roll = obstacles.some(o => o.idx >= p.idx && o.idx - p.idx < 5), wet = p.on && p.y - flood < 5;
  if (roll || wet) $('warn').textContent = roll ? '⚠ 굴러온다!' : '⚠ 구름이 차올라요!';
  $('warn').classList.toggle('on', state === 'play' && !p.fly && !p.save && !!(roll || wet));
  renderer.render(scene, camera);
}
function toast(t) { const e = $('toast'); e.textContent = t; e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); }

/* ───────── 상태 전환과 리더보드 ───────── */
let runId = '', saved = false, boardError = false;
function renderBoards() {
  const list = topTen();
  document.querySelectorAll('.board').forEach(b => {
    b.replaceChildren();
    const h = document.createElement('h3'), sm = document.createElement('small');
    h.textContent = '리더보드'; sm.textContent = online ? '전체 TOP 10' : '이 브라우저 TOP 10'; h.append(sm); b.append(h);
    const note = t => { const p = document.createElement('p'); p.textContent = t; b.append(p); };
    if (boardError) return note('순위를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.');
    if (!list) return note('순위를 불러오는 중…');
    if (!list.length) return note('아직 기록이 없어요. 첫 줄의 주인공이 되어보세요.');
    const ol = document.createElement('ol');
    list.forEach((r, i) => {
      const li = document.createElement('li'); if (r.id && r.id === runId) li.className = 'me';
      for (const t of [i + 1, r.n, r.m + 'm']) { const s = document.createElement('span'); s.textContent = t; li.append(s); }
      ol.append(li);
    });
    b.append(ol);
  });
}
async function loadBoards() {
  try { await refresh(); boardError = false; } catch { boardError = true; }
  renderBoards();
}
function play() {
  sfx.unlock(); reset(); music.start(); setBeat(music.heardBeat() ?? 0); state = 'play';
  const s = music.current(); $('song').textContent = `♪ ${s.title} · ${Math.round(s.bpm)} BPM`;
  $('menu').hidden = $('over').hidden = true; $('hud').hidden = false; document.activeElement?.blur();
}
function gameOver() {
  if (state !== 'play') return;
  state = 'over'; clearInput(); sfx.fall(); music.muffle();
  $('over').insertBefore($('music'), $('over').querySelector('.board'));
  const up = Math.floor(score), m = total(), id = runId = newId(); saved = false;
  $('final').textContent = m; $('sum').textContent = `높이 ${up}m + 동전 ${coins}개`; $('save').hidden = !qualifies(m); $('save').dataset.m = m; $('saveMsg').textContent = '';
  $('overLead').textContent = m > best ? '내 최고 기록이에요!' : '여기까지 올라왔어요';
  setMyBest(m);
  $('hud').hidden = true; renderBoards(); $('over').hidden = false; $('over').scrollTop = 0;
  if (!$('save').hidden && matchMedia('(pointer:fine)').matches) { held = true; $('name').focus(); }
  // 그 사이 다른 사람이 올린 기록까지 반영해 다시 판단한다
  loadBoards().then(() => { if (runId === id && !saved && !saving && state === 'over') $('save').hidden = !qualifies(m); });
}
// 이동키를 누른 채 떨어졌을 때 이름 칸에 글자가 연타되지 않게 한다
let held = false;
$('name').addEventListener('keydown', e => { if (!e.repeat) held = false; else if (held) e.preventDefault(); });
$('start').onclick = play; $('again').onclick = play;
let saving = false;
$('save').onsubmit = async e => {
  e.preventDefault();
  if ($('save').hidden || saving) return;
  const n = cleanName($('name').value), id = runId, button = $('save').querySelector('button');
  if (!n) { $('name').value = ''; $('name').focus(); return; }
  saving = button.disabled = true; $('saveMsg').textContent = '기록하는 중…';
  try {
    await addScore(id, n, +$('save').dataset.m);
    if (runId === id) { saved = true; $('save').hidden = true; if (state === 'over') $('again').focus(); }
    await loadBoards();
  } catch {
    if (runId === id) $('saveMsg').textContent = '저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.';
  } finally { saving = button.disabled = false; }
};

/* ───────── 음악 고르기 ───────── */
let fileTurn = 0;
function showMusic(msg) {
  const file = music.getMode() === 'file';
  $('mRandom').setAttribute('aria-pressed', !file); $('mFile').setAttribute('aria-pressed', file);
  $('musicMsg').textContent = msg ?? (file ? `♪ ${music.current().title} · 약 ${Math.round(music.current().bpm)} BPM` : '판마다 새 곡을 만들어요.');
}
$('mRandom').onclick = () => { fileTurn++; music.setMode('random'); showMusic(); };
$('mFile').onclick = () => $('musicFile').click();
$('musicFile').onchange = async e => {
  const f = e.target.files[0], turn = ++fileTurn; e.target.value = ''; if (!f) return;
  showMusic('비트를 찾는 중…');
  try { const t = await music.loadFile(f); if (turn === fileTurn) { music.setTrack(t); showMusic(); } }
  catch (err) { if (turn === fileTurn) showMusic(err.message); }
};
showMusic();

/* ───────── 입력 ───────── */
const keys = {}, stick = { x: 0, y: 0, id: null, ox: 0, oy: 0 };
function clearInput() { for (const k in keys) keys[k] = false; stick.x = stick.y = 0; stick.id = null; $('stick').hidden = true; }
const jump = () => { if (state === 'play') player.buffer = BUFFER; };
function toggleMute() { const m = sfx.toggle(); $('mute').textContent = m ? '🔇' : '🔊'; $('mute').setAttribute('aria-label', m ? '소리 켜기' : '소리 끄기'); }
$('mute').onclick = () => { toggleMute(); $('mute').blur(); };
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  if (e.code === 'KeyM' && !e.repeat) toggleMute();
  if (state !== 'play') return;
  if (/^(Space|Arrow)/.test(e.code)) e.preventDefault();
  if (e.code === 'Space' && !e.repeat) jump();
  keys[e.code] = true; // code를 쓰므로 한글 입력 상태에서도 동작
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', clearInput);
const cv = $('game');
cv.addEventListener('pointerdown', e => {
  if (e.pointerType === 'touch' && e.clientX < innerWidth / 2 && stick.id === null) {
    if (state !== 'play') return;
    stick.id = e.pointerId; stick.ox = e.clientX; stick.oy = e.clientY;
    const s = $('stick'); s.hidden = false; s.style.left = e.clientX + 'px'; s.style.top = e.clientY + 'px'; s.firstChild.style.transform = '';
  } else if (e.button === 0) jump();
});
addEventListener('pointermove', e => {
  if (e.pointerId !== stick.id) return;
  let x = (e.clientX - stick.ox) / 50, y = (e.clientY - stick.oy) / 50; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
  stick.x = x; stick.y = -y; $('stick').firstChild.style.transform = `translate(${x * 40}px,${y * 40}px)`;
});
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, e => { if (e.pointerId === stick.id) { stick.id = null; stick.x = stick.y = 0; $('stick').hidden = true; } });

reset(); renderBoards(); loadBoards();
if (location.hash === '#debug') window.__sky = { music, get beat() { return beat; }, get shown() { return shown; }, player, keys, step, draw, jump, play, spawnObstacle, obstacles, plat, setYaw: v => { camYaw = v; }, get camYaw() { return camYaw; }, get state() { return state; }, get score() { return score; }, get platforms() { return platforms; }, get solids() { return solids; }, get coins() { return coins; }, get flyers() { return flyers; }, spawnFlyer, reach, sea, seaFloor, renderer, get quality() { return quality; }, get flood() { return flood; }, set flood(v) { flood = v; } };
requestAnimationFrame(frame);

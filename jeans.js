// 주인공: 몸 없이 걸어다니는 청바지. 모든 형태와 텍스처를 코드로 만든다.
import * as THREE from 'three';

const SEG = 20;
const THIGH = 0.52, SHIN = 0.56, KNEE_SOFT = 0.13;

function denim(w, h, base, paint) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  // 능직 무늬
  g.lineWidth = 1.4;
  for (let i = -h; i < w; i += 5) {
    g.strokeStyle = `rgba(190,215,250,${0.07 + Math.random() * 0.12})`;
    g.beginPath(); g.moveTo(i, h); g.lineTo(i + h, 0); g.stroke();
  }
  for (let i = 0; i < w * h / 90; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(220,235,255,.10)' : 'rgba(8,20,55,.13)';
    g.fillRect(Math.random() * w, Math.random() * h, 2, 4);
  }
  paint(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function stitch(g, pts, width = 4) {
  g.setLineDash([11, 6]); g.lineWidth = width; g.strokeStyle = '#f2a83c';
  g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke();
  g.setLineDash([]);
}

function hipTexture() {
  return denim(1024, 512, '#2f62ad', (g, w, h) => {
    // u=0 앞, .25/.75 옆, .5 뒤
    for (const cx of [0.385, 0.615]) {
      const x = cx * w, a = 78, top = 165, bot = 395;
      const shape = [[x - a, top], [x + a, top], [x + a * 0.9, bot - 45], [x, bot], [x - a * 0.9, bot - 45], [x - a, top]];
      g.fillStyle = 'rgba(16,38,88,.42)';
      g.beginPath(); shape.forEach(([px, py], i) => i ? g.lineTo(px + 4, py + 7) : g.moveTo(px + 4, py + 7)); g.fill();
      g.fillStyle = '#3f77c6';
      g.beginPath(); shape.forEach(([px, py], i) => i ? g.lineTo(px, py) : g.moveTo(px, py)); g.fill();
      stitch(g, shape.map(([px, py]) => [x + (px - x) * 0.88, 270 + (py - 270) * 0.9]));
      stitch(g, [[x - a * 0.8, 262], [x - 25, 300], [x, 278], [x + 25, 300], [x + a * 0.8, 262]], 5);
    }
    stitch(g, [[w * 0.5 - 5, 60], [w * 0.5 - 5, h]]);
    stitch(g, [[w * 0.5 + 5, 60], [w * 0.5 + 5, h]]);
    for (const s of [0.25, 0.75]) stitch(g, [[w * s, 60], [w * s, h]]);
    // 앞주머니와 지퍼 라인
    stitch(g, [[95, 60], [120, 150], [235, 195]], 5);
    stitch(g, [[w - 95, 60], [w - 120, 150], [w - 235, 195]], 5);
    stitch(g, [[45, 60], [45, 260], [5, 330]], 5);
    g.fillStyle = 'rgba(10,25,65,.6)'; g.fillRect(0, 60, 5, 360); g.fillRect(w - 5, 60, 5, 360);
  });
}

function legTexture() {
  return denim(512, 768, '#2f62ad', (g, w, h) => {
    for (const [y, r] of [[170, 150], [400, 110]]) {
      for (const x of [0, w]) {
        const f = g.createRadialGradient(x, y, 5, x, y, r);
        f.addColorStop(0, 'rgba(185,212,248,.55)'); f.addColorStop(1, 'rgba(185,212,248,0)');
        g.fillStyle = f; g.fillRect(0, 0, w, h);
      }
    }
    for (const x of [0.25, 0.75]) {
      g.fillStyle = 'rgba(12,30,75,.45)'; g.fillRect(w * x - 2, 0, 4, h);
      stitch(g, [[w * x + 9, 0], [w * x + 9, h]], 3);
    }
  });
}

// rings: {y,rx,rz,z?,v?} 위에서 아래로
function loft(rings, colorOf) {
  const n = rings.length, pos = [], uv = [], col = [], idx = [];
  rings.forEach((r, j) => {
    for (let i = 0; i <= SEG; i++) {
      const p = i / SEG * Math.PI * 2;
      pos.push(Math.sin(p) * r.rx, r.y, Math.cos(p) * r.rz + (r.z || 0));
      uv.push(i / SEG, r.v ?? 1 - j / (n - 1));
      const c = colorOf ? colorOf(j) : [1, 1, 1];
      col.push(...c);
      if (j < n - 1 && i < SEG) {
        const a = j * (SEG + 1) + i, b = a + SEG + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const LEG = [];
{
  const L = THIGH + SHIN;
  for (let i = 0; i <= 15; i++) {
    const t = -0.1 + (L - 0.12 + 0.1) * i / 15, k = Math.max(0, t) / L;
    LEG.push({ t, rx: 0.19 - 0.05 * Math.min(1, k * 1.6), rz: 0.225 - 0.075 * Math.min(1, k * 1.6), c: [1, 1, 1] });
  }
  const cuff = [2.1, 1.75, 1.45];
  LEG.push({ t: L - 0.12, rx: 0.172, rz: 0.182, c: cuff }, { t: L - 0.06, rx: 0.178, rz: 0.188, c: cuff },
    { t: L, rx: 0.172, rz: 0.182, c: cuff }, { t: L, rx: 0.145, rz: 0.155, c: [0.12, 0.12, 0.16] },
    { t: L - 0.07, rx: 0.0, rz: 0.0, c: [0.04, 0.04, 0.07] });
}

class Leg {
  constructor(side, mat) {
    this.side = side;
    this.geo = loft(LEG.map(r => ({ y: -r.t, rx: r.rx, rz: r.rz, v: 1 - (r.t + 0.1) / (THIGH + SHIN + 0.1) })), j => LEG[j].c);
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.position.x = side * 0.18;
    this.low = 1;
  }
  // a: 허벅지 앞쪽 각도, b: 무릎 굽힘, s: 벌림
  pose(a, b, s = 0.04) {
    const p = this.geo.attributes.position.array;
    let k = 0, py = 0, pz = 0, last = 0, low = 0;
    for (const r of LEG) {
      const dt = r.t - last; last = r.t;
      const m = THREE.MathUtils.smoothstep(r.t, THIGH - KNEE_SOFT, THIGH + KNEE_SOFT);
      const ang = a - b * m, sn = Math.sin(ang), cs = Math.cos(ang);
      py -= cs * dt; pz += sn * dt;
      const wide = 1 + 0.12 * Math.sin(m * Math.PI) * Math.min(1, b);
      const cx = this.side * s * Math.max(0, r.t);
      for (let i = 0; i <= SEG; i++) {
        const q = i / SEG * Math.PI * 2, n = Math.cos(q) * r.rz * wide;
        const y = py + sn * n;
        p[k++] = cx + Math.sin(q) * r.rx; p[k++] = y; p[k++] = pz + cs * n;
        if (y < low) low = y;
      }
    }
    this.low = -low;
    this.geo.attributes.position.needsUpdate = true;
    this.geo.computeVertexNormals();
  }
}

export class Jeans {
  constructor() {
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    const hipMat = new THREE.MeshStandardMaterial({ map: hipTexture(), roughness: 0.88 });
    const legMat = new THREE.MeshStandardMaterial({ map: legTexture(), roughness: 0.88, vertexColors: true });
    this.mats = [hipMat, legMat];

    const hip = new THREE.Mesh(loft([
      { y: 0.46, rx: 0.315, rz: 0.215 }, { y: 0.36, rx: 0.335, rz: 0.235 }, { y: 0.25, rx: 0.36, rz: 0.262 },
      { y: 0.13, rx: 0.378, rz: 0.275, z: -0.012 }, { y: 0.02, rx: 0.372, rz: 0.262, z: -0.012 },
      { y: -0.07, rx: 0.33, rz: 0.215 }, { y: -0.14, rx: 0.2, rz: 0.13 }, { y: -0.16, rx: 0, rz: 0 }]), hipMat);
    const band = new THREE.Mesh(loft([
      { y: 0.42, rx: 0.0, rz: 0.0 }, { y: 0.42, rx: 0.295, rz: 0.195 }, { y: 0.545, rx: 0.3, rz: 0.2 },
      { y: 0.55, rx: 0.325, rz: 0.225 }, { y: 0.44, rx: 0.335, rz: 0.235 }, { y: 0.435, rx: 0.31, rz: 0.21 }],
      j => j < 2 ? [0.05, 0.06, 0.1] : j === 2 ? [0.3, 0.32, 0.4] : [1, 1, 1]),
      new THREE.MeshStandardMaterial({ color: 0x2b58a0, roughness: 0.9, vertexColors: true, side: THREE.DoubleSide }));
    this.body.add(hip, band);

    const loopMat = new THREE.MeshStandardMaterial({ color: 0x4a83d2, roughness: 0.9 });
    for (const q of [0.6, 1.57, 2.5, 3.78, 4.71, 5.68]) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.15, 0.025), loopMat);
      l.position.set(Math.sin(q) * 0.342, 0.49, Math.cos(q) * 0.242); l.rotation.y = q;
      this.body.add(l);
    }
    const button = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.025, 18),
      new THREE.MeshStandardMaterial({ color: 0xe9a53a, metalness: 0.5, roughness: 0.35 }));
    button.rotation.x = Math.PI / 2; button.position.set(0, 0.49, 0.243);
    const label = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.095, 0.02),
      new THREE.MeshStandardMaterial({ color: 0xa9622c, roughness: 0.7 }));
    label.position.set(-0.13, 0.49, -0.222); label.rotation.y = 0.27;
    this.body.add(button, label);

    this.legs = [new Leg(1, legMat), new Leg(-1, legMat)];
    this.body.add(this.legs[0].mesh, this.legs[1].mesh);
    this.phase = 0; this.air = 0; this.squash = 0; this.sit = 0; this.t = 0; this.stepSide = 0;
    this.pose = [0, 0, 0, 0];
  }

  // s: {speed, grounded, vy, sit, stun}. 발을 디딘 순간이면 true
  update(dt, s) {
    this.t += dt;
    const run = Math.min(1, s.speed / 7.5);
    this.phase += dt * (3 + s.speed * 1.55) * (run > 0.03 ? 1 : 0);
    let tgt, lean = 0;
    if (s.sit) { tgt = [1.5, 1.45, 1.5, 1.45]; lean = 0; }
    else if (s.stun) { const f = this.t * 22; tgt = [Math.sin(f) * 1.1, 0.8, -Math.sin(f) * 1.1, 0.8]; lean = -0.5; }
    else if (!s.grounded) {
      const up = THREE.MathUtils.clamp(s.vy / 12, -1, 1);
      const kick = Math.sin(this.t * 9) * 0.12;
      tgt = up > 0 ? [0.95 * up + 0.25, 1.35 * up + 0.2, -0.45, 0.5 * up + 0.3] : [0.45 + kick, 0.35, -0.35 - kick, 0.45];
      lean = 0.1;
    } else {
      const w = this.phase, amp = 0.25 + 0.6 * run;
      const k = q => 0.12 + Math.max(0, Math.cos(q)) * (0.5 + 0.9 * run);
      tgt = run > 0.03 ? [Math.sin(w) * amp + 0.08, k(w), -Math.sin(w) * amp + 0.08, k(w + Math.PI)]
        : [0.05 + Math.sin(this.t * 2.4) * 0.02, 0.06, -0.03, 0.04];
      lean = run * 0.2;
    }
    const f = 1 - Math.exp(-dt * (s.grounded && !s.sit ? 28 : 13));
    for (let i = 0; i < 4; i++) this.pose[i] += (tgt[i] - this.pose[i]) * f;
    this.legs[0].pose(this.pose[0], this.pose[1]);
    this.legs[1].pose(this.pose[2], this.pose[3]);
    const low = Math.max(this.legs[0].low, this.legs[1].low);
    this.air += ((s.grounded ? 0 : 1) - this.air) * (1 - Math.exp(-dt * 16));
    this.squash *= Math.exp(-dt * 9);
    this.body.position.y = s.sit ? 0.72 : low * (1 - this.air) + 1.02 * this.air;
    this.body.rotation.x += (lean - this.body.rotation.x) * (1 - Math.exp(-dt * 10));
    this.body.rotation.z = s.grounded && !s.sit ? Math.sin(this.phase) * 0.06 * run : 0;
    this.body.rotation.y = s.grounded && !s.sit ? Math.sin(this.phase) * -0.16 * run : 0;
    this.root.scale.set(1 + this.squash * 0.5, 1 - this.squash, 1 + this.squash * 0.5);
    const side = Math.sin(this.phase) > 0 ? 1 : 0, step = side !== this.stepSide && s.grounded && run > 0.2;
    this.stepSide = side;
    return step;
  }

  glow(on, t) {
    for (const m of this.mats) {
      if (on) m.emissive.setHSL(t * 1.3 % 1, 1, 0.33); else m.emissive.setRGB(0, 0, 0);
    }
  }
}

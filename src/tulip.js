import * as THREE from 'three';
import { NOISE, GLOW_POINT_FRAG } from './gl/chunks.js';
import { GROUND, TULIP_DIST } from './layout.js';

const clamp01 = (t) => Math.min(1, Math.max(0, t));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => {
  t = clamp01(t);
  return t * t * (3 - 2 * t);
};
const backOut = (t, s) => {
  t = clamp01(t) - 1;
  return 1 + (s + 1) * t * t * t + s * t * t;
};

export const TULIP_BASE = new THREE.Vector3(0, GROUND, -TULIP_DIST);
export const KEY_DIR = new THREE.Vector3(-3, 6, 3).normalize();
export const BACK_DIR = new THREE.Vector3(2, 3.5, -4).normalize();

const STEM_H = 1.9;
const STEM_SEG = 90;
const STEM_RAD = 10;
const PU = 30; // petal segments along the length
const PV = 14; // petal segments across
const UP = new THREE.Vector3(0, 1, 0);
const FACE = Math.PI / 2 - 0.3; // the first outer petal faces the viewer

// Six tepals: three outer, three inner. Each opens from a closed bud shape to an open cup.
// bud/open = [start angle from vertical, curl along the length]
const PETALS = [0, 1, 2, 3, 4, 5].map((i) => {
  const outer = i < 3;
  const j = i % 3;
  return {
    outer,
    phi: FACE + j * ((Math.PI * 2) / 3) + (outer ? 0 : Math.PI / 3),
    L: outer ? 0.86 : 0.8,
    W: outer ? 0.3 : 0.27,
    r0: outer ? 0.045 : 0.025,
    bud: outer ? [0.82, -1.55] : [0.74, -1.5],
    open: outer ? [0.44, 0.6] : [0.3, 0.46],
    cup: outer ? 0.44 : 0.36,
    delay: outer ? j * 0.04 : 0.13 + j * 0.04,
    seed: i * 1.7 + 0.3,
  };
});

const LEAVES = [
  { psi: Math.PI + 0.35, L: 1.35, W: 0.17, th0: 0.16, k: 1.05, r0: 0.03, seed: 1.3 },
  { psi: -0.22, L: 1.1, W: 0.15, th0: 0.22, k: 1.4, r0: 0.03, seed: 2.9 },
];

// Point on a petal surface. u: base -> tip, v: -1..1 across. b: 0 bud .. 1 open.
function petalPoint(P, u, v, b, breath, out) {
  const th0 = lerp(P.bud[0], P.open[0], b) + breath;
  let k = lerp(P.bud[1], P.open[1], b);
  if (Math.abs(k) < 1e-3) k = 1e-3;
  const th = th0 + k * u;
  const xr = P.r0 + (P.L * (Math.cos(th0) - Math.cos(th))) / k;
  const y = (P.L * (Math.sin(th) - Math.sin(th0))) / k;
  const uu = 0.05 + 0.95 * u; // reaches 1 so the tip closes in a soft dome
  const w = P.W * Math.pow(Math.sin(Math.PI * Math.pow(uu, 0.68)), 0.42); // full shoulders, rounded tip
  const rcBud = Math.max(xr * 1.04, w / 1.3, 0.03);
  const rc = lerp(rcBud, P.cup, smooth(b));
  const beta = (v * w) / rc;
  const cphi = Math.cos(P.phi);
  const sphi = Math.sin(P.phi);
  const ct = Math.cos(th);
  const st = Math.sin(th);
  const n3x = ct * cphi;
  const n3y = -st;
  const n3z = ct * sphi;
  const a =
    rc * (Math.cos(beta) - 1) +
    0.014 * v * (1 - b * 0.6) + // petals overlap like a pinwheel instead of cutting through each other
    0.012 * Math.sin(u * 9 + P.seed) * v * v * b +
    0.006 * Math.sin(v * 7 + P.seed * 2) * u * b;
  const c = rc * Math.sin(beta);
  out.x = xr * cphi + a * n3x - sphi * c;
  out.y = y + a * n3y;
  out.z = xr * sphi + a * n3z + cphi * c;
  return out;
}

function leafPoint(P, u, v, g, time, out) {
  const L = P.L * (0.25 + 0.75 * g);
  const k = P.k * (0.2 + 0.8 * g) + Math.sin(time * 0.8 + P.seed) * 0.03 * g;
  const th = P.th0 + k * u;
  const xr = P.r0 + (L * (Math.cos(P.th0) - Math.cos(th))) / k;
  const y = (L * (Math.sin(th) - Math.sin(P.th0))) / k;
  const w = P.W * (0.3 + 0.7 * g) * Math.pow(Math.sin(Math.PI * (0.16 + 0.84 * u)), 0.7);
  const cp = Math.cos(P.psi);
  const sp = Math.sin(P.psi);
  const ct = Math.cos(th);
  const st = Math.sin(th);
  const fold = Math.abs(v) * w * 0.55;
  out.x = xr * cp - sp * v * w - ct * cp * fold;
  out.y = y + st * fold;
  out.z = xr * sp + cp * v * w - ct * sp * fold;
  return out;
}

function gridGeometry(U, V) {
  const g = new THREE.BufferGeometry();
  const n = (U + 1) * (V + 1);
  const uv = new Float32Array(n * 2);
  for (let i = 0; i <= U; i++) {
    for (let j = 0; j <= V; j++) {
      const k = i * (V + 1) + j;
      uv[k * 2] = i / U;
      uv[k * 2 + 1] = j / V;
    }
  }
  const idx = [];
  for (let i = 0; i < U; i++) {
    for (let j = 0; j < V; j++) {
      const a = i * (V + 1) + j;
      const b = a + 1;
      const c = a + V + 1;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  g.setIndex(idx);
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

export function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.18, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.12)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

const PETAL_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vW;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const PETAL_FRAG = /* glsl */ `
uniform vec3 uKeyDir, uKeyCol, uBackDir, uBackCol, uAmb, uAxis;
uniform vec3 cBase, cMid, cTip, cInner, cBlotch;
uniform float uGlow, uRipen, uWorld, uDawn;
varying vec3 vN;
varying vec3 vW;
varying vec2 vUv;
${NOISE}
void main() {
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vW);
  float u = vUv.x;
  float v = vUv.y * 2.0 - 1.0;
  vec3 radial = vec3(vW.x - uAxis.x, 0.0, vW.z - uAxis.z);
  radial /= length(radial) + 1e-4;
  float inside = smoothstep(0.1, -0.1, dot(N, radial));

  vec3 col = mix(cBase, cMid, smoothstep(0.0, 0.5, u));
  col = mix(col, cTip, smoothstep(0.42, 1.0, u) * 0.8);
  col = mix(col, cInner, inside * 0.35 * smoothstep(0.15, 0.6, u));
  float blotch = 1.0 - smoothstep(0.1, 0.26, u + abs(v) * 0.04);
  col = mix(col, cBlotch, inside * blotch * 0.9);
  col += inside * vec3(0.22, 0.2, 0.08) * smoothstep(0.1, 0.2, u) * (1.0 - smoothstep(0.2, 0.3, u)) * 0.45;
  vec3 green = vec3(0.07, 0.17, 0.1) * (0.7 + u * 0.6);
  col = mix(green, col, smoothstep(0.0, 1.0, uRipen * 1.3 - (1.0 - u) * 0.3));
  float vv = v * 7.0 + sin(u * 4.0 + v * 2.0) * 0.35;
  float vein = smoothstep(0.38, 0.5, abs(fract(vv) - 0.5));
  col *= 1.0 - vein * 0.14 * smoothstep(0.1, 0.8, u);
  col *= 0.9 + 0.2 * vnoise(vec2(v * 34.0, u * 5.0));

  vec3 L = normalize(uKeyDir);
  vec3 B = normalize(uBackDir);
  float ndl = dot(N, L);
  float wrapL = max((ndl + 0.5) / 1.5, 0.0);
  float thin = mix(0.45, 1.0, smoothstep(0.2, 0.95, u)) * (0.8 + 0.4 * abs(v));
  float through = max(-ndl, 0.0) * 0.55 + max(dot(-N, B), 0.0) * 0.45 + pow(max(dot(V, -B), 0.0), 4.0) * 0.6;
  vec3 sss = col * vec3(1.5, 1.0, 1.7) * through * thin;
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), 42.0) * 0.22;
  float fres = pow(1.0 - abs(dot(N, V)), 3.0);
  vec3 amb = uAmb + vec3(0.04, 0.03, 0.07) * uWorld + vec3(0.12, 0.06, 0.05) * uDawn;
  vec3 c = col * (amb + uKeyCol * wrapL * 1.05) + sss * uBackCol + uKeyCol * spec + uBackCol * cTip * fres * 0.4;
  c *= mix(0.3, 1.0, smoothstep(0.0, 0.3, u));
  c += col * uGlow * (0.5 + 0.9 * u) + cTip * uGlow * fres * 0.6;
  gl_FragColor = vec4(c, 1.0);
}
`;

const DROP_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;
const DROP_FRAG = /* glsl */ `
uniform vec3 uKeyDir;
uniform float uAmt;
varying vec3 vN;
varying vec3 vW;
void main() {
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vW);
  vec3 H = normalize(normalize(uKeyDir) + V);
  float spec = pow(max(dot(N, H), 0.0), 160.0) * 7.0;
  float fres = pow(1.0 - max(dot(N, V), 0.0), 2.5);
  // Clear water: mostly see-through, a bright rim and a sharp highlight. Premultiplied, so it fades in cleanly.
  vec3 c = vec3(0.6, 0.55, 0.95) * fres * 0.9 + vec3(1.0, 0.95, 0.9) * spec;
  float a = clamp(0.18 + fres * 0.6, 0.0, 1.0) * uAmt;
  gl_FragColor = vec4(c * uAmt + vec3(0.03, 0.02, 0.06) * a, a);
}
`;

const BEAM_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vW;
varying float vY;
void main() {
  vY = position.y / 6.5 + 0.5;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;
const BEAM_FRAG = /* glsl */ `
uniform float uAmt;
uniform vec3 uColor;
varying vec3 vN;
varying vec3 vW;
varying float vY;
void main() {
  float f = pow(abs(dot(normalize(vN), normalize(cameraPosition - vW))), 1.6);
  float a = f * pow(1.0 - vY, 2.2) * smoothstep(0.0, 0.35, vY) * uAmt;
  gl_FragColor = vec4(uColor * a, 1.0);
}
`;

const MOTE_VERT = /* glsl */ `
uniform float uTime, uAmt, uProj, uPR;
attribute vec4 aR;
varying float vA;
varying vec3 vC;
void main() {
  float r = sqrt(aR.x) * 1.15;
  float ang = aR.y * 6.2831 + uTime * 0.03;
  float y = mod(aR.z * 2.8 + uTime * (0.03 + aR.w * 0.04), 2.8);
  vec3 p = vec3(cos(ang) * r + sin(uTime * 0.3 + aR.w * 20.0) * 0.08, y, sin(ang) * r);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float inBeam = 1.0 - smoothstep(0.5, 1.2, r);
  float tw = 0.5 + 0.5 * sin(uTime * (1.0 + aR.w * 2.0) + aR.x * 40.0);
  vA = uAmt * inBeam * tw * smoothstep(0.0, 0.3, y) * (1.0 - smoothstep(2.2, 2.8, y));
  vC = vec3(0.9, 0.82, 1.0) * 1.4;
  gl_PointSize = clamp((0.006 + aR.w * 0.008) * uProj / -mv.z, 1.0, 10.0 * uPR);
}
`;

export class Tulip {
  constructor(shared, { reduced }) {
    this.shared = shared;
    this.reduced = reduced;
    this.group = new THREE.Group();
    this.group.position.copy(TULIP_BASE);
    this.p = { seed: 1, beam: 0.15, stemGrow: 0, leafGrow: 0, budGrow: 0, ripen: 0, bloom: 0, glow: 0 };
    this.tmp = new THREE.Vector3();
    this.tmp2 = new THREE.Vector3();
    this.headWorld = new THREE.Vector3();
    const glow = glowTexture();

    // Stem
    this.curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.035, 0.5, 0.02),
      new THREE.Vector3(-0.03, 1.05, -0.01),
      new THREE.Vector3(0.02, 1.55, 0.01),
      new THREE.Vector3(0, STEM_H, 0),
    ]);
    const stemMat = new THREE.MeshStandardMaterial({ color: '#3d7a66', roughness: 0.48, metalness: 0 });
    this.stem = new THREE.Mesh(new THREE.TubeGeometry(this.curve, STEM_SEG, 0.026, STEM_RAD, false), stemMat);
    this.stem.frustumCulled = false;
    this.group.add(this.stem);

    // Leaves
    const leafMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.55,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    this.leaves = LEAVES.map((P) => {
      const geo = gridGeometry(24, 8);
      const colors = new Float32Array(25 * 9 * 3);
      const dark = new THREE.Color('#1f4a40');
      const mid = new THREE.Color('#4f8e80');
      const tip = new THREE.Color('#7bb2a3');
      const c = new THREE.Color();
      for (let i = 0; i <= 24; i++) {
        const u = i / 24;
        c.copy(dark).lerp(mid, smooth(u * 1.6)).lerp(tip, smooth((u - 0.6) / 0.4) * 0.6);
        for (let j = 0; j <= 8; j++) c.toArray(colors, (i * 9 + j) * 3);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const mesh = new THREE.Mesh(geo, leafMat);
      mesh.frustumCulled = false;
      mesh.userData.P = P;
      this.group.add(mesh);
      return mesh;
    });

    // Flower head
    this.head = new THREE.Group();
    this.group.add(this.head);
    this.petalMat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        uKeyDir: { value: KEY_DIR },
        uKeyCol: { value: new THREE.Color(1.0, 0.86, 0.74) },
        uBackDir: { value: BACK_DIR },
        uBackCol: { value: new THREE.Color(0.62, 0.55, 1.0) },
        uAmb: { value: new THREE.Color(0.05, 0.04, 0.09) },
        uAxis: { value: new THREE.Vector3() },
        uGlow: { value: 0 },
        uRipen: { value: 0 },
        uWorld: shared.uWorld,
        uDawn: shared.uDawn,
        cBase: { value: new THREE.Color('#2a0c52') },
        cMid: { value: new THREE.Color('#6a3cc4') },
        cTip: { value: new THREE.Color('#d9c2ff') },
        cInner: { value: new THREE.Color('#9d74f0') },
        cBlotch: { value: new THREE.Color('#140a2e') },
      },
      vertexShader: PETAL_VERT,
      fragmentShader: PETAL_FRAG,
    });
    this.petals = PETALS.map((P) => {
      const mesh = new THREE.Mesh(gridGeometry(PU, PV), this.petalMat);
      mesh.frustumCulled = false;
      mesh.userData.P = P;
      this.head.add(mesh);
      return mesh;
    });

    const recept = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), stemMat);
    recept.scale.set(0.065, 0.055, 0.065);
    recept.position.y = -0.01;
    this.head.add(recept);

    // Stamens and pistil, revealed as the flower opens
    this.heart = new THREE.Group();
    const filamentMat = new THREE.MeshStandardMaterial({ color: '#2a1b3d', roughness: 0.6 });
    const antherMat = new THREE.MeshStandardMaterial({ color: '#120a1e', roughness: 0.35, metalness: 0.1 });
    const pistilMat = new THREE.MeshStandardMaterial({ color: '#cdd6a6', roughness: 0.5 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.5;
      const s = new THREE.Group();
      s.position.set(Math.cos(a) * 0.045, 0.02, Math.sin(a) * 0.045);
      s.rotation.set(Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25);
      const f = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.009, 0.2, 6), filamentMat);
      f.position.y = 0.1;
      const an = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.06, 4, 8), antherMat);
      an.position.y = 0.22;
      s.add(f, an);
      this.heart.add(s);
    }
    const pistil = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.034, 0.17, 12), pistilMat);
    pistil.position.y = 0.09;
    this.heart.add(pistil);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const lobe = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), pistilMat);
      lobe.scale.set(1, 0.6, 1.4);
      lobe.position.set(Math.cos(a) * 0.02, 0.185, Math.sin(a) * 0.02);
      lobe.rotation.y = -a;
      this.heart.add(lobe);
    }
    this.head.add(this.heart);

    // A dew drop resting on the petal that faces the viewer
    this.dropMat = new THREE.ShaderMaterial({
      uniforms: { uKeyDir: { value: KEY_DIR }, uAmt: { value: 0 } },
      vertexShader: DROP_VERT,
      fragmentShader: DROP_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.drop = new THREE.Mesh(new THREE.SphereGeometry(0.017, 20, 14), this.dropMat);
    this.drop.scale.set(1, 0.82, 1);
    this.head.add(this.drop);

    // Glows: the seed of light, and the heart of the open flower
    this.seed = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glow,
        color: new THREE.Color(1.6, 1.15, 2.6),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
        transparent: true,
      }),
    );
    this.seed.scale.setScalar(0.36);
    this.group.add(this.seed);
    this.heartGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glow,
        color: new THREE.Color(1.4, 0.95, 2.0),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
        opacity: 0,
      }),
    );
    this.heartGlow.position.y = 0.22;
    this.heartGlow.scale.setScalar(1.1);
    this.head.add(this.heartGlow);

    // A soft beam of light from above, and dust floating in it
    this.beamMat = new THREE.ShaderMaterial({
      uniforms: { uAmt: { value: 0 }, uColor: { value: new THREE.Color(0.5, 0.42, 0.95).multiplyScalar(0.05) } },
      vertexShader: BEAM_VERT,
      fragmentShader: BEAM_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 1.5, 6.5, 48, 1, true), this.beamMat);
    this.beam.position.y = 3.25;
    this.beam.frustumCulled = false;
    this.group.add(this.beam);

    const motes = 150;
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(motes * 3), 3));
    const mr = new Float32Array(motes * 4);
    for (let i = 0; i < mr.length; i++) mr[i] = Math.random();
    mg.setAttribute('aR', new THREE.BufferAttribute(mr, 4));
    this.moteMat = new THREE.ShaderMaterial({
      uniforms: { uTime: shared.uTime, uAmt: { value: 0 }, uProj: shared.uProj, uPR: shared.uPR },
      vertexShader: MOTE_VERT,
      fragmentShader: GLOW_POINT_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.motes = new THREE.Points(mg, this.moteMat);
    this.motes.frustumCulled = false;
    this.group.add(this.motes);

    this.lastLeaf = -1;
    this.update(0, 0);
  }

  // Where the flower's heart is in the world (for pollen, light pools and the ending).
  getHeart(out) {
    this.heartGlow.getWorldPosition(out);
    return out;
  }

  reset() {
    Object.assign(this.p, { seed: 1, beam: 0.15, stemGrow: 0, leafGrow: 0, budGrow: 0, ripen: 0, bloom: 0, glow: 0 });
    this.lastLeaf = -1;
  }

  updatePetals(time) {
    const bloom = this.p.bloom;
    const out = this.tmp;
    for (const mesh of this.petals) {
      const P = mesh.userData.P;
      const raw = clamp01((bloom - P.delay) / 0.79);
      const b = backOut(smooth(raw), 0.8);
      const breath = this.reduced ? 0 : Math.sin(time * 0.9 + P.seed) * 0.018 * smooth(raw);
      const pos = mesh.geometry.attributes.position.array;
      for (let i = 0; i <= PU; i++) {
        const u = i / PU;
        for (let j = 0; j <= PV; j++) {
          const v = (j / PV) * 2 - 1;
          petalPoint(P, u, v, b, breath, out);
          const k = (i * (PV + 1) + j) * 3;
          pos[k] = out.x;
          pos[k + 1] = out.y;
          pos[k + 2] = out.z;
        }
      }
      mesh.geometry.attributes.position.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
    }
    // Dew drop sits on the outer surface of the front petal
    const P = PETALS[0];
    const raw = clamp01((bloom - P.delay) / 0.79);
    const b = backOut(smooth(raw), 0.8);
    const breath = this.reduced ? 0 : Math.sin(time * 0.9 + P.seed) * 0.018 * smooth(raw);
    const p0 = petalPoint(P, 0.6, 0.28, b, breath, new THREE.Vector3());
    const pu = petalPoint(P, 0.62, 0.28, b, breath, new THREE.Vector3()).sub(p0);
    const pv = petalPoint(P, 0.6, 0.31, b, breath, new THREE.Vector3()).sub(p0);
    const n = pu.cross(pv).normalize();
    const radial = this.tmp2.set(Math.cos(P.phi), 0, Math.sin(P.phi));
    if (n.dot(radial) < 0) n.negate();
    this.drop.position.copy(p0).addScaledVector(n, 0.014);
  }

  updateLeaves(time) {
    const g = this.p.leafGrow;
    const out = this.tmp;
    for (const mesh of this.leaves) {
      const P = mesh.userData.P;
      const pos = mesh.geometry.attributes.position.array;
      for (let i = 0; i <= 24; i++) {
        const u = i / 24;
        for (let j = 0; j <= 8; j++) {
          const v = (j / 8) * 2 - 1;
          leafPoint(P, u, v, g, time, out);
          const k = (i * 9 + j) * 3;
          pos[k] = out.x;
          pos[k + 1] = out.y;
          pos[k + 2] = out.z;
        }
      }
      mesh.geometry.attributes.position.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
    }
  }

  update(dt, time, visible = true) {
    const p = this.p;
    const sg = clamp01(p.stemGrow);
    this.stem.visible = sg > 0.002;
    this.stem.geometry.setDrawRange(0, Math.ceil(sg * STEM_SEG) * STEM_RAD * 6);

    const at = Math.max(sg, 0.0005);
    const tip = this.curve.getPointAt(at, this.tmp);
    this.head.position.copy(tip);
    const tan = this.curve.getTangentAt(at, this.tmp2);
    this.head.quaternion.setFromUnitVectors(UP, tan);
    const sway = this.reduced ? 0 : Math.sin(time * 0.7) * 0.022 + Math.sin(time * 1.3 + 1) * 0.008;
    this.head.rotateZ(sway * smooth(p.budGrow));
    this.group.rotation.z = sway * 0.35;
    this.group.rotation.x = this.reduced ? 0 : Math.sin(time * 0.55) * 0.01;

    const bud = clamp01(p.budGrow);
    this.head.visible = bud > 0.002;
    this.head.scale.setScalar(Math.max(bud, 0.002));
    if (this.head.visible && visible) this.updatePetals(time);

    const lg = clamp01(p.leafGrow);
    for (const leaf of this.leaves) leaf.visible = lg > 0.002;
    if (lg > 0.002 && visible && (lg !== this.lastLeaf || !this.reduced)) {
      this.updateLeaves(time);
      this.lastLeaf = lg;
    }

    const open = smooth(p.bloom);
    this.heart.scale.setScalar(0.4 + 0.6 * open);
    this.heart.visible = open > 0.15;
    this.dropMat.uniforms.uAmt.value = smooth((p.ripen - 0.3) / 0.7);
    this.drop.visible = p.ripen > 0.3;

    // The seed of light rides up the growing stem, then sinks into the bud.
    const breathe = this.reduced ? 1 : 1 + Math.sin(time * 2.2) * 0.1;
    this.seed.position.copy(this.curve.getPointAt(at, this.tmp)).y += 0.04;
    this.seed.material.opacity = p.seed * (1 - smooth(bud * 1.3)) * 0.95;
    this.seed.scale.setScalar(0.36 * breathe * (1 + sg * 0.4));
    this.seed.visible = this.seed.material.opacity > 0.01;

    this.heartGlow.material.opacity = open * 0.22 + p.glow * 0.75;
    this.heartGlow.visible = this.heartGlow.material.opacity > 0.01;

    this.petalMat.uniforms.uRipen.value = p.ripen;
    this.petalMat.uniforms.uGlow.value = p.glow * 0.55;
    this.head.getWorldPosition(this.petalMat.uniforms.uAxis.value);

    this.beamMat.uniforms.uAmt.value = p.beam;
    this.moteMat.uniforms.uAmt.value = p.beam;
  }
}

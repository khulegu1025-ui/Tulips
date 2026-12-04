import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { NOISE, SKY, POOLS, GLOW_POINT_FRAG } from './gl/chunks.js';
import { GROUND, TULIP_DIST, RING, STEP, angleDiff, TAU } from './layout.js';

// How much the meadow has grown in each direction (128 slices around the circle).
class Growth {
  constructor(n = 128) {
    this.n = n;
    this.values = new Float32Array(n);
    this.data = new Uint8Array(n);
    this.tex = new THREE.DataTexture(this.data, n, 1, THREE.RedFormat, THREE.UnsignedByteType);
    this.tex.wrapS = THREE.RepeatWrapping;
    this.tex.magFilter = THREE.LinearFilter;
    this.tex.minFilter = THREE.LinearFilter;
    this.tex.needsUpdate = true;
  }
  grow(angle, half, rate, dt) {
    let changed = false;
    for (let i = 0; i < this.n; i++) {
      const a = ((i + 0.5) / this.n) * TAU;
      if (Math.abs(angleDiff(a, angle)) > half || this.values[i] >= 1) continue;
      this.values[i] = Math.min(1, this.values[i] + dt * rate);
      changed = true;
    }
    if (changed) this.flush();
  }
  growAll(rate, dt) {
    let changed = false;
    for (let i = 0; i < this.n; i++) {
      if (this.values[i] >= 1) continue;
      this.values[i] = Math.min(1, this.values[i] + dt * rate);
      changed = true;
    }
    if (changed) this.flush();
  }
  flush() {
    for (let i = 0; i < this.n; i++) this.data[i] = Math.round(this.values[i] * 255);
    this.tex.needsUpdate = true;
  }
  reset() {
    this.values.fill(0);
    this.flush();
  }
}

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const SKY_FRAG = /* glsl */ `
uniform float uTime, uWorld;
varying vec3 vDir;
${NOISE}
${SKY}
void main() {
  vec3 d = normalize(vDir);
  vec3 c = skyColor(d);
  float day = skyDay(d);
  float nightMask = 1.0 - smoothstep(0.25, 0.85, day);
  vec3 sp = d * 95.0;
  vec3 cell = floor(sp);
  vec3 rnd = hash33(cell);
  if (rnd.x > 0.972) {
    vec3 centre = cell + 0.5 + (hash33(cell + 7.1) - 0.5) * 0.6;
    float dist = length(sp - centre);
    float tw = 0.6 + 0.4 * sin(uTime * (1.0 + rnd.y * 3.0) + rnd.z * 40.0);
    float star = smoothstep(0.17, 0.0, dist) * tw * (0.45 + 1.6 * step(0.996, rnd.x));
    c += vec3(0.85, 0.85, 1.0) * star * nightMask * smoothstep(-0.02, 0.15, d.y);
  }
  float az = atan(d.x, -d.z);
  float neb = fbm(vec2(az * 2.2, d.y * 5.0) + vec2(0.0, uTime * 0.004));
  c += vec3(0.05, 0.022, 0.09) * smoothstep(0.45, 0.85, neb) * nightMask
     * smoothstep(0.0, 0.3, d.y) * (1.0 - smoothstep(0.4, 0.9, d.y));
  gl_FragColor = vec4(c * uWorld, 1.0);
}
`;

const GROUND_VERT = /* glsl */ `
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;
const GROUND_FRAG = /* glsl */ `
uniform float uWorld;
varying vec3 vW;
${NOISE}
${SKY}
${POOLS}
void main() {
  vec3 toC = vW - cameraPosition;
  float dist = length(toC.xz);
  vec3 hd = normalize(vec3(toC.x, 0.0, toC.z));
  vec3 hor = skyColor(vec3(hd.x, 0.0, hd.z));
  float n = fbm(vW.xz * 0.7);
  vec3 base = vec3(0.006, 0.010, 0.012) * (0.6 + 0.8 * n);
  vec3 c = base * uWorld + hor * 0.05 * uWorld;
  c += poolLight(vW) * (0.16 + 0.12 * n);
  float fog = smoothstep(4.0, 40.0, dist);
  c = mix(c, hor * uWorld, pow(fog, 1.3));
  gl_FragColor = vec4(c, 1.0);
}
`;

const GRASS_VERT = /* glsl */ `
uniform float uTime, uGround;
uniform sampler2D uGrowth;
attribute vec4 aOff;
attribute float aRot;
varying float vH;
varying vec3 vW;
void main() {
  float az = atan(aOff.x, -aOff.y);
  float g = texture2D(uGrowth, vec2(fract(az / 6.2831853), 0.5)).r;
  float lg = smoothstep(aOff.w * 0.55, aOff.w * 0.55 + 0.45, g);
  vec3 p = position;
  float h = aOff.z * lg;
  float y = p.y;
  p.x *= 0.034 * (0.7 + 0.6 * aOff.w) * (0.4 + 0.6 * lg);
  p.y = y * h;
  float wind = sin(uTime * 1.1 + aOff.x * 0.45 + aOff.y * 0.3) * 0.5 + sin(uTime * 2.3 + aOff.w * 20.0) * 0.15;
  float bend = (0.2 + 0.14 * wind) * y * y * h;
  float c = cos(aRot);
  float s = sin(aRot);
  vec3 q = vec3(p.x * c, p.y, p.x * s) + vec3(-s, 0.0, c) * bend;
  vec3 w = vec3(aOff.x, uGround, aOff.y) + q;
  vW = w;
  vH = y;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}
`;
const GRASS_FRAG = /* glsl */ `
uniform float uWorld;
varying float vH;
varying vec3 vW;
${SKY}
${POOLS}
void main() {
  vec3 toC = vW - cameraPosition;
  float dist = length(toC.xz);
  vec3 hd = normalize(vec3(toC.x, 0.0, toC.z));
  vec3 hor = skyColor(vec3(hd.x, 0.02, hd.z));
  vec3 base = mix(vec3(0.003, 0.010, 0.010), vec3(0.028, 0.07, 0.062), vH);
  vec3 c = base * uWorld + hor * vH * vH * 0.2 * uWorld;
  c += poolLight(vW) * (0.2 + 0.8 * vH) * 0.5;
  c = mix(c, hor * uWorld, smoothstep(5.0, 26.0, dist));
  gl_FragColor = vec4(c, 1.0);
}
`;

const BLOOM_VERT = /* glsl */ `
uniform float uTime, uGround;
uniform sampler2D uGrowth;
attribute vec4 aOff;
attribute vec3 aCol;
attribute float aPart;
varying vec3 vN;
varying vec3 vW;
varying vec3 vCol;
varying float vPart;
varying float vH;
varying float vCupY;
void main() {
  vCupY = aPart > 0.5 ? (position.y - 1.0) / 0.215 : 0.0;
  float az = atan(aOff.x, -aOff.y);
  float g = texture2D(uGrowth, vec2(fract(az / 6.2831853), 0.5)).r;
  float lg = smoothstep(aOff.w * 0.55 + 0.1, aOff.w * 0.55 + 0.45, g);
  float h = aOff.z * lg;
  vec3 p = position;
  float cupS = (0.8 + aOff.w * 0.5) * smoothstep(0.35, 1.0, lg);
  if (aPart > 0.5) {
    p = (p - vec3(0.0, 1.0, 0.0)) * cupS + vec3(0.0, h, 0.0);
  } else {
    p.y *= h;
    p.xz *= max(lg, 0.02);
  }
  float yy = p.y / max(h + 0.2, 0.001);
  float wind = sin(uTime * 0.9 + aOff.x * 0.4 + aOff.y * 0.35) * 0.07 + sin(uTime * 1.7 + aOff.w * 12.0) * 0.02;
  p.x += wind * yy * yy * h;
  vec3 w = vec3(aOff.x, uGround, aOff.y) + p;
  vW = w;
  vN = normal;
  vCol = aCol;
  vPart = aPart;
  vH = yy;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}
`;
const BLOOM_FRAG = /* glsl */ `
uniform float uWorld;
varying vec3 vN;
varying vec3 vW;
varying vec3 vCol;
varying float vPart;
varying float vH;
varying float vCupY;
${SKY}
${POOLS}
void main() {
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 toC = vW - cameraPosition;
  float dist = length(toC.xz);
  vec3 hd = normalize(vec3(toC.x, 0.0, toC.z));
  vec3 hor = skyColor(vec3(hd.x, 0.05, hd.z));
  vec3 albedo = vPart > 0.5 ? vCol * mix(0.35, 1.1, vCupY) : vec3(0.025, 0.07, 0.05);
  float fres = pow(1.0 - abs(dot(N, normalize(cameraPosition - vW))), 2.0);
  vec3 L = normalize(vec3(0.0, 0.5, 1.0));
  float diff = max(dot(N, L), 0.0);
  float back = pow(max(dot(normalize(cameraPosition - vW), -L), 0.0), 2.0);
  vec3 c = albedo * (0.05 + hor * 0.55 + vec3(1.0, 0.6, 0.45) * diff * 0.3 * uDawn) * uWorld;
  c += albedo * (hor * back * 0.6 + fres * 0.35) * vPart * uWorld;
  c += albedo * poolLight(vW) * 0.8;
  c = mix(c, hor * uWorld, smoothstep(6.0, 28.0, dist));
  gl_FragColor = vec4(c, 1.0);
}
`;

const FIREFLY_VERT = /* glsl */ `
uniform float uTime, uWorld, uProj, uPR, uGround;
attribute vec4 aR;
varying float vA;
varying vec3 vC;
void main() {
  float ang = aR.x * 6.2831 + uTime * 0.02 * (aR.y - 0.5);
  float r = 2.5 + aR.y * 14.0;
  vec3 p = vec3(sin(ang) * r, uGround + 0.3 + aR.z * 2.6, -cos(ang) * r);
  p += vec3(sin(uTime * 0.31 + aR.w * 20.0), sin(uTime * 0.47 + aR.x * 30.0) * 0.5, cos(uTime * 0.27 + aR.z * 25.0)) * 0.45;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float tw = pow(0.5 + 0.5 * sin(uTime * (0.8 + aR.w * 1.6) + aR.x * 50.0), 2.5);
  vA = tw * uWorld;
  vC = mix(vec3(1.0, 0.78, 0.45), vec3(0.75, 0.6, 1.0), step(0.6, aR.w)) * 2.2;
  gl_PointSize = clamp((0.03 + aR.z * 0.02) * uProj / -mv.z, 1.0, 22.0 * uPR);
}
`;

function bladeGeometry() {
  const segs = 4;
  const pos = [];
  for (let i = 0; i <= segs; i++) {
    const y = i / segs;
    const w = Math.pow(1 - y, 0.9);
    pos.push(-w, y, 0, w, y, 0);
  }
  const idx = [];
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

function meadowTulipGeometry() {
  const stem = new THREE.CylinderGeometry(0.011, 0.014, 1, 5, 1, true);
  stem.translate(0, 0.5, 0);
  const profile = [
    [0.0, 0.0],
    [0.034, 0.006],
    [0.06, 0.035],
    [0.071, 0.09],
    [0.067, 0.15],
    [0.056, 0.2],
    [0.048, 0.215],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const cup = new THREE.LatheGeometry(profile, 9);
  cup.translate(0, 1.0, 0);
  const tag = (g, v) => {
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(new Array(g.attributes.position.count).fill(v), 1));
    if (!g.index) return g;
    return g.toNonIndexed();
  };
  const merged = mergeGeometries([tag(stem, 0), tag(cup, 1)]);
  merged.deleteAttribute('uv');
  return merged;
}

export class World {
  constructor(shared, Q) {
    this.shared = shared;
    this.group = new THREE.Group();
    this.growth = new Growth(128);
    const common = {
      uTime: shared.uTime,
      uWorld: shared.uWorld,
      uDawn: shared.uDawn,
      uGround: shared.uGround,
      uPools: shared.uPools,
      uPoolCol: shared.uPoolCol,
      uGrowth: { value: this.growth.tex },
      uProj: shared.uProj,
      uPR: shared.uPR,
    };

    // Sky dome
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(95, 64, 32),
      new THREE.ShaderMaterial({
        uniforms: common,
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        side: THREE.BackSide,
        depthWrite: false,
      }),
    );
    sky.renderOrder = -10;
    sky.frustumCulled = false;
    this.group.add(sky);

    // Ground
    const groundGeo = new THREE.CircleGeometry(75, 96);
    groundGeo.rotateX(-Math.PI / 2);
    const ground = new THREE.Mesh(
      groundGeo,
      new THREE.ShaderMaterial({ uniforms: common, vertexShader: GROUND_VERT, fragmentShader: GROUND_FRAG }),
    );
    ground.position.y = GROUND;
    this.group.add(ground);

    // Grass
    const blade = bladeGeometry();
    const grassGeo = new THREE.InstancedBufferGeometry();
    grassGeo.index = blade.index;
    grassGeo.setAttribute('position', blade.getAttribute('position'));
    const off = new Float32Array(Q.grass * 4);
    const rot = new Float32Array(Q.grass);
    for (let i = 0; i < Q.grass; i++) {
      const r = 1.8 + Math.pow(Math.random(), 0.7) * 22;
      const a = Math.random() * TAU;
      off[i * 4] = Math.sin(a) * r;
      off[i * 4 + 1] = -Math.cos(a) * r;
      off[i * 4 + 2] = 0.16 + Math.random() * 0.42 + (r > 8 ? 0.15 : 0);
      off[i * 4 + 3] = Math.random();
      rot[i] = Math.random() * TAU;
    }
    grassGeo.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 4));
    grassGeo.setAttribute('aRot', new THREE.InstancedBufferAttribute(rot, 1));
    grassGeo.instanceCount = Q.grass;
    const grass = new THREE.Mesh(
      grassGeo,
      new THREE.ShaderMaterial({
        uniforms: common,
        vertexShader: GRASS_VERT,
        fragmentShader: GRASS_FRAG,
        side: THREE.DoubleSide,
      }),
    );
    grass.frustumCulled = false;
    this.group.add(grass);

    // A meadow of small tulips that sprout wherever the visitor looks
    const base = meadowTulipGeometry();
    const fGeo = new THREE.InstancedBufferGeometry();
    for (const name of ['position', 'normal', 'aPart']) fGeo.setAttribute(name, base.getAttribute(name));
    const palette = ['#5b2bb8', '#2c0f63', '#a68ae6', '#c85a88', '#d6c8ee', '#7d45d6', '#e08fb3'].map((h) =>
      new THREE.Color(h),
    );
    const fOff = [];
    const fCol = [];
    let placed = 0;
    let tries = 0;
    while (placed < Q.tulips && tries < Q.tulips * 20) {
      tries++;
      const r = 4 + Math.pow(Math.random(), 0.85) * 17;
      const a = Math.random() * TAU;
      const x = Math.sin(a) * r;
      const z = -Math.cos(a) * r;
      // keep the view of the hero tulip clear
      if (Math.abs(angleDiff(a, 0)) < 0.28 && r < TULIP_DIST + 0.8) continue;
      if (Math.hypot(x, z + TULIP_DIST) < 1.4) continue;
      // and leave a clear path to every photo
      if (r < RING + 0.6 && Math.abs(angleDiff(a, Math.round(a / STEP) * STEP)) < 0.3) continue;
      const hgt = Math.min(0.85, 0.42 + Math.random() * 0.45 + (r > 9 ? 0.1 : 0));
      fOff.push(x, z, hgt, Math.random());
      const c = palette[Math.floor(Math.pow(Math.random(), 1.3) * palette.length)];
      fCol.push(c.r, c.g, c.b);
      placed++;
    }
    fGeo.setAttribute('aOff', new THREE.InstancedBufferAttribute(new Float32Array(fOff), 4));
    fGeo.setAttribute('aCol', new THREE.InstancedBufferAttribute(new Float32Array(fCol), 3));
    fGeo.instanceCount = placed;
    const flowers = new THREE.Mesh(
      fGeo,
      new THREE.ShaderMaterial({
        uniforms: common,
        vertexShader: BLOOM_VERT,
        fragmentShader: BLOOM_FRAG,
        side: THREE.DoubleSide,
      }),
    );
    flowers.frustumCulled = false;
    this.group.add(flowers);

    // Fireflies
    const ffGeo = new THREE.BufferGeometry();
    ffGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(Q.fireflies * 3), 3));
    const ffR = new Float32Array(Q.fireflies * 4);
    for (let i = 0; i < ffR.length; i++) ffR[i] = Math.random();
    ffGeo.setAttribute('aR', new THREE.BufferAttribute(ffR, 4));
    const fireflies = new THREE.Points(
      ffGeo,
      new THREE.ShaderMaterial({
        uniforms: common,
        vertexShader: FIREFLY_VERT,
        fragmentShader: GLOW_POINT_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    fireflies.frustumCulled = false;
    this.group.add(fireflies);
  }

  reset() {
    this.growth.reset();
  }
}

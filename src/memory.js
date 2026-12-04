import * as THREE from 'three';
import gsap from 'gsap';
import { NOISE } from './gl/chunks.js';
import { RING, PHOTO_Y, DOLLY_PHOTO, angleDiff, pointAt } from './layout.js';

export const MODES = ['petals', 'code', 'scan', 'focus', 'ink'];
const DURATION = { petals: 4.4, code: 4.6, scan: 4.6, focus: 4.2, ink: 4.6 };
// Each reveal starts showing something at once, then takes its time to settle.
const EASE = { petals: 'power1.out', code: 'none', scan: 'none', focus: 'power1.out', ink: 'sine.out' };

// How much of the screen a memory fills once the camera leans in to it.
const FILL_H = 0.76;
const FILL_W = 0.86;
const VEIL = 0.8; // how dark the silhouette behind the glyphs gets
const EDGE = 0.1; // where someone runs off the photo's edge, they dissolve over this distance

// The glyph atlas: 16 characters from empty to dense (the brightness ramp), then 16 symbols for
// the code rain, flickers and scrambles. The ramp is measured in this device's own font.
const CANDIDATES = '.\'`,-_:;~^"!=+*/\\|()<>?ilrcvxzsoae%#&8$@';
const CODE = '01<>/*+={}[];:$%';
const FONT = (px) => `bold ${px}px "Courier New", ui-monospace, Menlo, Consolas, monospace`;

function measureRamp() {
  const s = 40;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.font = FONT(34);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#fff';
  const ink = [...CANDIDATES].map((ch) => {
    g.clearRect(0, 0, s, s);
    g.fillText(ch, s / 2, s / 2 + 1);
    const d = g.getImageData(0, 0, s, s).data;
    let sum = 0;
    for (let i = 3; i < d.length; i += 4) sum += d[i];
    return { ch, sum };
  });
  const max = Math.max(...ink.map((k) => k.sum));
  const ramp = [{ ch: ' ', sum: 0 }];
  for (let i = 1; i < 16; i++) {
    const want = (max * i) / 15;
    let best = null;
    for (const k of ink) {
      if (ramp.includes(k)) continue;
      if (!best || Math.abs(k.sum - want) < Math.abs(best.sum - want)) best = k;
    }
    ramp.push(best);
  }
  return ramp.sort((a, b) => a.sum - b.sum).map((k) => k.ch);
}

// cellPx: roughly how many device pixels one glyph covers on screen.
export function makeGlyphAtlas(cellPx) {
  const px = THREE.MathUtils.clamp(Math.round(cellPx), 8, 40);
  const c = document.createElement('canvas');
  c.width = px * 8;
  c.height = px * 4;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = FONT(Math.round(px * 0.92));
  [...measureRamp(), ...CODE].forEach((ch, i) => {
    g.fillText(ch, ((i % 8) + 0.5) * px, (Math.floor(i / 8) + 0.5) * px + px * 0.04);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  return t;
}

// Read a cut-out photo as a grid of cells: how much of the cell the person covers, its colour,
// and its brightness, stretched to full contrast with a little local contrast so eyes and
// smiles still read once everything is drawn in characters.
function readCells(image, cols, rows) {
  const c = document.createElement('canvas');
  c.width = cols;
  c.height = rows;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, 0, 0, cols, rows);
  const d = g.getImageData(0, 0, cols, rows).data;
  const n = cols * rows;
  const raw = new Float32Array(n);
  const cov = new Float32Array(n);
  const col = new Float32Array(n * 3);
  const solid = [];
  for (let i = 0; i < n; i++) {
    const r = d[i * 4] / 255;
    const gr = d[i * 4 + 1] / 255;
    const b = d[i * 4 + 2] / 255;
    cov[i] = d[i * 4 + 3] / 255;
    raw[i] = 0.2126 * r + 0.7152 * gr + 0.0722 * b;
    col[i * 3] = r ** 2.2;
    col[i * 3 + 1] = gr ** 2.2;
    col[i * 3 + 2] = b ** 2.2;
  }
  // Where the person runs off the edge of the photo, let them dissolve instead of ending in a straight line.
  const fade = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = ((i % cols) + 0.5) / cols;
    const v = (Math.floor(i / cols) + 0.5) / rows;
    const e = Math.min(Math.min(u, 1 - u) * (cols / rows), Math.min(v, 1 - v));
    fade[i] = THREE.MathUtils.smoothstep(e, 0, EDGE);
    cov[i] *= fade[i];
    if (cov[i] > 0.5) solid.push(raw[i]);
  }
  solid.sort((a, b) => a - b);
  const lo = solid.length ? solid[Math.floor(solid.length * 0.03)] : 0;
  const hi = solid.length ? solid[Math.floor(solid.length * 0.985)] : 1;
  for (let i = 0; i < n; i++) raw[i] = THREE.MathUtils.clamp((raw[i] - lo) / Math.max(hi - lo, 0.05), 0, 1);

  const lum = new Float32Array(n);
  const R = 3;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      let s = 0;
      let w = 0;
      for (let yy = Math.max(0, y - R); yy <= Math.min(rows - 1, y + R); yy++) {
        for (let xx = Math.max(0, x - R); xx <= Math.min(cols - 1, x + R); xx++) {
          const j = yy * cols + xx;
          s += raw[j] * cov[j];
          w += cov[j];
        }
      }
      const i = y * cols + x;
      const local = w > 0 ? s / w : raw[i];
      // a gentle S-curve on top, for the deep shadows and bright highlights of the reference look
      lum[i] = THREE.MathUtils.smoothstep(raw[i] + (raw[i] - local) * 0.9, 0, 1);
    }
  }
  return { lum, base: raw, cov, fade, col, lo, hi };
}

const PARTICLE_VERT = /* glsl */ `
uniform float uTime, uProgress, uSolid, uCell, uScale, uProj, uMode, uFrom, uTint, uCalm;
uniform float uPointerAmt, uCols, uRows;
uniform vec2 uSize, uSeed;
uniform vec3 uPointer;
attribute vec2 aCell;   // column, and row counted from the bottom
attribute vec4 aRand;
attribute vec3 aLum;    // brightness 0..1 (with local contrast), coverage by the person, plain brightness
attribute vec3 aCol;    // the photo's own colour in this cell
varying vec3 vColor;
varying vec2 vUv0;
varying float vBase;
varying float vDetail;
varying float vAlpha;
varying float vMorph;
varying float vAdd;
varying float vRot;
varying float vGlyph;
${NOISE}
float ease3(float t) { return 1.0 - pow(1.0 - t, 3.0); }
vec3 bez(vec3 a, vec3 b, vec3 c, float t) {
  float s = 1.0 - t;
  return s * s * a + 2.0 * s * t * b + t * t * c;
}
// Moonlight: violet in the shadows, warm white in the highlights, with a touch of the photo's colour.
vec3 moon(float l, vec3 c) {
  vec3 m = mix(vec3(0.42, 0.34, 0.86), vec3(1.0, 0.95, 0.9), smoothstep(0.12, 0.92, l));
  vec3 hue = c / max(max(c.r, max(c.g, c.b)), 0.03);
  return mix(m, hue, uTint) * (0.07 + 0.97 * pow(l, 1.15));
}
void main() {
  vec2 uv = (aCell + 0.5) / vec2(uCols, uRows);
  float lum = aLum.x;
  float mask = aLum.y;
  vec3 target = vec3((uv - 0.5) * uSize, 0.0);
  vec3 fin = moon(lum, aCol);
  float ramp = floor(clamp(lum, 0.0, 0.999) * 16.0);
  vec3 pos = target;
  vec3 col = fin;
  float size = 1.0;
  float alpha = mask;
  float morph = 1.0;
  float add = 0.0;
  float rot = 0.0;
  float glyph = ramp;
  float detail = -1.0; // how much of the photo's fine detail shows inside the glyph (-1: follow morph)
  float p = uProgress;
  int mode = int(uMode + 0.5);
  float seedDist = distance(vec2(uv.x * uSize.x, uv.y), vec2(uSeed.x * uSize.x, uSeed.y));

  if (p < 0.9999) {
    if (mode == 0) {
      // PETALS: a stream of petals and pollen flows over from the tulip; each one lands as a glyph.
      float carrier = step(0.86, aRand.w);
      float order = clamp(seedDist, 0.0, 1.0) * 0.7 + aRand.x * 0.3;
      float t = clamp((p - order * 0.55) / 0.45, 0.0, 1.0);
      float e = ease3(t);
      // start in front of the photo but well short of the camera (5.9 units away, ~1.9 local)
      vec3 start = vec3(uFrom * (uSize.x * 1.2 + 1.2 + aRand.y * 2.8), (aRand.z - 0.5) * 2.2 + 0.2, 0.3 + aRand.x * 0.9);
      vec3 ctrl = mix(start, target, 0.5) + vec3(0.0, 0.8 * sin(aRand.x * 6.2831), 0.45 + aRand.y * 0.5);
      pos = bez(start, ctrl, target, e);
      pos += vec3(sin(uTime * 2.7 + aRand.x * 40.0), cos(uTime * 2.1 + aRand.y * 30.0), 0.0) * 0.05 * (1.0 - e);
      vec3 pink = mix(vec3(1.0, 0.45, 0.65), vec3(0.95, 0.78, 1.0), aRand.z);
      float land = smoothstep(0.6, 1.0, t);
      col = mix(pink * (carrier > 0.5 ? 1.1 : 0.9), fin, land);
      size = mix(carrier > 0.5 ? 2.6 + aRand.y * 2.4 : 0.7, 1.0, land);
      // dust only shows once the stream has spread out, so it never piles up into a hot core
      float dust = 0.3 * smoothstep(0.3, 0.8, t);
      alpha = mask * smoothstep(0.0, 0.06, t) * mix(carrier > 0.5 ? 0.62 : dust, 1.0, land * land);
      morph = carrier > 0.5 ? smoothstep(0.85, 1.0, t) : smoothstep(0.6, 1.0, t);
      add = (1.0 - land) * (carrier > 0.5 ? 0.6 : 0.85);
      rot = aRand.x * 6.2831 + uTime * (aRand.y - 0.5) * 3.0 * (1.0 - e);
    } else if (mode == 1) {
      // CODE: columns of glowing symbols rain down and lock, one by one, into the portrait.
      float colR = hash12(vec2(aCell.x, 3.7));
      float order = (1.0 - uv.y) * 0.45 + colR * 0.3 + aRand.x * 0.1;
      float t = clamp((p - order * 0.55) / 0.45, 0.0, 1.0);
      float fall = 1.0 - ease3(clamp(t / 0.35, 0.0, 1.0));
      pos.y += fall * (0.3 + colR * 0.45);
      float lock = smoothstep(0.45, 0.75, t);
      glyph = lock < 0.5 ? 16.0 + floor(mod(uTime * 13.0 + aRand.z * 97.0, 16.0)) : ramp;
      vec3 code = vec3(0.5, 1.0, 0.88);
      col = mix(code * (0.8 + 0.6 * (1.0 - fall)), fin, lock);
      detail = lock;
      alpha = mask * smoothstep(0.0, 0.12, t);
      add = (1.0 - lock) * 0.7;
    } else if (mode == 2) {
      // SCAN: a line of light sweeps down, leaving a 3D point cloud in true colour that settles into glyphs.
      float scanY = mix(1.08, -0.08, clamp(p / 0.6, 0.0, 1.0));
      float seen = smoothstep(scanY, scanY + 0.025, uv.y);
      float glow = exp(-abs(uv.y - scanY) * 70.0) * step(p, 0.62);
      float settle = smoothstep(0.62, 0.92, p);
      pos.z += (lum - 0.35) * 0.32 * seen * (1.0 - settle);
      col = mix(aCol * 1.7 + 0.06, fin, settle) + vec3(0.55, 0.85, 1.0) * glow * 0.9;
      size = mix(0.6, 1.0, settle);
      alpha = mask * seen * (1.0 - glow * 0.5);
      morph = smoothstep(0.7, 1.0, p);
      add = (1.0 - settle) * 0.4 + glow * 0.3;
    } else if (mode == 3) {
      // FOCUS: soft out-of-focus lights in the photo's colours rack into focus; the smile sharpens first.
      float order = clamp(seedDist / 0.85, 0.0, 1.0);
      float f = smoothstep(order * 0.45, order * 0.45 + 0.55, p);
      float carrier = step(0.95, aRand.w);
      col = mix(aCol * (carrier > 0.5 ? 1.3 : 1.0) + 0.02, fin, f);
      pos.xy += (aRand.yz - 0.5) * 0.3 * (1.0 - f);
      pos.z += (aRand.x - 0.5) * 0.4 * (1.0 - f);
      size = mix(carrier > 0.5 ? 6.0 + aRand.y * 6.0 : 1.8, 1.0, f);
      alpha = mask * (carrier > 0.5 ? mix(0.13, 1.0, f * f) * smoothstep(0.0, 0.08, p) : smoothstep(0.2, 0.8, f));
      morph = smoothstep(0.65, 1.0, f);
      add = (1.0 - f) * 0.9;
    } else {
      // INK: the figure bleeds in like watercolour along a glowing, uneven edge.
      float n = vnoise(uv * 3.5 + 2.0) * 0.6 + vnoise(uv * 11.0) * 0.3;
      float field = seedDist * 0.6 + n * 0.55;
      float t = clamp((p * 1.45 - field) / 0.2, 0.0, 1.0);
      float edge = t * (1.0 - t) * 4.0;
      vec3 pigment = mix(vec3(0.62, 0.34, 0.55), aCol, 0.35);
      col = mix(pigment, fin, smoothstep(0.25, 1.0, t)) + vec3(1.0, 0.6, 0.78) * edge * 0.22;
      pos.xy += (aRand.yz - 0.5) * 0.02 * edge;
      pos.z += edge * 0.05;
      size = mix(1.7, 1.0, t);
      alpha = mask * smoothstep(0.0, 0.3, t);
      morph = smoothstep(0.45, 1.0, t);
      add = edge * 0.35;
    }
  }

  // Alive: brightness shimmers a hair, a soft refresh line drifts down now and then, a few rows
  // tear sideways for a beat, and the odd glyph flickers to a symbol and back.
  float live = uSolid * (1.0 - uCalm);
  if (live > 0.001) {
    float sh = (vnoise(uv * vec2(9.0, 14.0) + vec2(0.0, uTime * 0.35)) - 0.5) * 0.1 * live;
    glyph = floor(clamp(lum + sh, 0.0, 0.999) * 16.0);
    float sweepY = 1.25 - fract(uTime * 0.06 + uSeed.x) * 1.7;
    float sweep = exp(-abs(uv.y - sweepY) * 26.0) * live;
    float tick = floor(uTime * 6.0);
    float band = floor(aCell.y / 3.0);
    float tear = step(0.988, hash12(vec2(band, tick))) * live;
    pos.x += tear * (hash12(vec2(band, tick + 5.3)) - 0.5) * 7.0 * uCell;
    float flick = step(0.995, hash12(aCell * 0.731 + vec2(floor(uTime * 9.0 + aRand.x * 3.0), 0.0))) * live;
    if (flick + tear * step(0.5, aRand.y) > 0.5 && lum > 0.08) glyph = 16.0 + floor(aRand.z * 16.0);
    col *= 1.0 + sweep * 0.8 + tear * 0.5;
  }
  alpha *= mix(1.0, uSolid, uCalm); // reduced motion: simply fade in

  // Touch: glyphs near the finger scramble, break away and drift, then flow home.
  vec2 dp = target.xy - uPointer.xy;
  float pd = length(dp);
  float push = uPointerAmt * smoothstep(0.22, 0.0, pd);
  vec2 away = dp / (pd + 1e-4);
  float sw = aRand.x * 6.2831 + uTime * 0.9;
  pos.xy += away * push * (0.06 + 0.14 * aRand.y) + vec2(cos(sw), sin(sw)) * push * 0.035;
  pos.z += push * (0.08 + 0.3 * aRand.z);
  if (push > 0.15 && lum > 0.06) glyph = 16.0 + floor(mod(uTime * 12.0 + aRand.z * 97.0, 16.0));
  col = mix(col, vec3(0.78, 0.66, 1.0), push * 0.5);
  add = max(add, push * 0.4);

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  alpha *= smoothstep(0.9, 2.2, -mv.z); // nothing drifts into the lens as a giant sprite
  if (morph > 0.999 && glyph < 0.5) alpha = 0.0; // an empty glyph needs no pixels
  gl_Position = projectionMatrix * mv;
  gl_PointSize = alpha < 0.002 ? 0.0 : clamp(size * uCell * uScale * uProj / -mv.z, 0.0, 96.0);
  vColor = col;
  vUv0 = uv;
  vBase = aLum.z;
  vDetail = (detail < 0.0 ? morph : detail) * (1.0 - clamp(push * 2.0, 0.0, 1.0));
  vAlpha = alpha;
  vMorph = morph;
  vAdd = add;
  vRot = rot;
  vGlyph = glyph;
}
`;

const PARTICLE_FRAG = /* glsl */ `
uniform sampler2D uGlyphs, uCut;
uniform float uMode, uLo, uHi;
uniform vec2 uCellUv;
varying vec3 vColor;
varying vec2 vUv0;
varying float vBase;
varying float vDetail;
varying float vAlpha;
varying float vMorph;
varying float vAdd;
varying float vRot;
varying float vGlyph;
void main() {
  vec2 pc = gl_PointCoord - 0.5;
  int mode = int(uMode + 0.5);
  float other;
  if (mode == 0) {
    float c = cos(vRot);
    float s = sin(vRot);
    vec2 q = mat2(c, -s, s, c) * pc;
    q.x *= 1.9;
    float d = length(q) * 2.0;
    other = smoothstep(1.0, 0.72, d) * (0.7 + 0.3 * smoothstep(-0.5, 0.5, q.y));
  } else if (mode == 3) {
    float d = length(pc) * 2.0;
    other = smoothstep(1.0, 0.9, d) * (0.45 + 0.55 * smoothstep(0.55, 0.95, d));
  } else {
    float d = length(pc) * 2.0;
    other = smoothstep(1.0, 0.4, d);
  }
  float glyph = 0.0;
  if (vMorph > 0.001) {
    vec2 cell = vec2(mod(vGlyph, 8.0), floor(vGlyph / 8.0));
    vec2 guv = vec2((cell.x + gl_PointCoord.x) / 8.0, 1.0 - (cell.y + gl_PointCoord.y) / 4.0);
    glyph = texture2D(uGlyphs, guv).a;
  }
  float a = mix(other, glyph, vMorph) * vAlpha;
  if (a < 0.003) discard;
  vec3 col = vColor;
  if (vDetail > 0.001) {
    // Inside its strokes, each glyph shows the photo's own light and shade, so eyes and smiles survive.
    vec2 puv = vUv0 + (gl_PointCoord - 0.5) * vec2(1.0, -1.0) * uCellUv;
    float pl = dot(texture2D(uCut, puv).rgb, vec3(0.2126, 0.7152, 0.0722));
    pl = clamp((pl - uLo) / max(uHi - uLo, 0.05), 0.0, 1.0);
    col *= mix(1.0, clamp((pl + 0.06) / (vBase + 0.06), 0.3, 2.2), vDetail);
  }
  gl_FragColor = vec4(col * a, a * (1.0 - vAdd));
}
`;

// A dark silhouette of the person behind the glyphs, so the meadow doesn't show through them.
const VEIL_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const VEIL_FRAG = /* glsl */ `
uniform sampler2D uCut;
uniform float uVeil, uMode, uProgress;
uniform vec2 uSize;
varying vec2 vUv;
void main() {
  vec2 e2 = min(vUv, 1.0 - vUv) * vec2(uSize.x, 1.0);
  float a = smoothstep(0.04, 0.55, texture2D(uCut, vUv, 1.5).a) * uVeil * smoothstep(0.0, ${(EDGE * 1.3).toFixed(3)}, min(e2.x, e2.y));
  // the scan reveal uncovers the silhouette from the top, just behind its line of light
  if (int(uMode + 0.5) == 2) a *= smoothstep(0.0, 0.05, vUv.y - mix(1.08, -0.08, clamp(uProgress / 0.6, 0.0, 1.0)));
  if (a < 0.002) discard;
  gl_FragColor = vec4(vec3(0.012, 0.01, 0.026) * a, a);
}
`;

const BUD_VERT = /* glsl */ `
uniform float uTime, uBud, uOpen, uScale, uProj, uPR;
attribute vec4 aR;
varying float vA;
varying vec3 vC;
void main() {
  float h = aR.y;
  float a = aR.x * 6.2831 + uTime * 0.35 + h * 1.5;
  float r = pow(sin(h * 3.14159), 0.9) * 0.16 * (1.0 + 0.12 * sin(a * 3.0)) + 0.01;
  vec3 p = vec3(cos(a) * r, (h - 0.5) * 0.48 - 0.22, sin(a) * r);
  p += (aR.zwx - 0.5) * 0.025;
  p *= 1.0 + 0.04 * sin(uTime * 1.3);
  vec3 dir = normalize(p + vec3(0.0, 0.2, 0.0) + 1e-4);
  p += dir * uOpen * (0.6 + aR.z * 1.4);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float tw = 0.55 + 0.45 * sin(uTime * 2.0 + aR.w * 30.0);
  vA = uBud * (1.0 - uOpen) * tw;
  vC = mix(vec3(0.75, 0.55, 1.0), vec3(1.0, 0.8, 0.55), aR.z) * 1.8;
  gl_PointSize = clamp((0.012 + aR.w * 0.012) * uScale * uProj / -mv.z, 1.0, 20.0 * uPR);
}
`;

const BUD_FRAG = /* glsl */ `
varying float vA;
varying vec3 vC;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = pow(max(1.0 - d, 0.0), 1.6) * vA;
  if (a < 0.002) discard;
  gl_FragColor = vec4(vC * a, 1.0);
}
`;

const premultiplied = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
};

// One photo in the panorama: a sleeping bud of light, then a reveal, then a living portrait
// drawn in characters, cut out of its background so only the people are left.
export class Memory {
  constructor({ index, photo, cfg, Q, shared, glyphs, reduced, tint }) {
    this.index = index;
    this.cfg = cfg;
    this.reduced = reduced;
    this.modeName = cfg.mode;
    this.aspect = photo.width / photo.height;
    this.state = 'dormant';
    this.angle = 0;
    this.pointerAmt = 0;
    this.energy = 0;
    this.lastHit = null;
    this.budLevel = 0.7;
    this.budTarget = 0.7;
    this.tilt = new THREE.Vector2();
    this.scanTurn = 0;
    this.tmp = new THREE.Vector3();

    // One glyph is about Q.cellPx screen pixels once the camera leans in.
    const pxH = Math.min(innerHeight * FILL_H, (innerWidth * FILL_W) / this.aspect);
    const rows = THREE.MathUtils.clamp(Math.round(pxH / Q.cellPx), 60, 170);
    const cols = Math.max(8, Math.round(rows * this.aspect));
    const cells = readCells(photo.image, cols, rows);

    this.group = new THREE.Group();
    this.inner = new THREE.Group();
    this.group.add(this.inner);

    this.u = {
      uTime: shared.uTime,
      uProj: shared.uProj,
      uPR: shared.uPR,
      uProgress: { value: 0 },
      uSolid: { value: 0 },
      uCell: { value: 1 / rows },
      uScale: { value: 1 },
      uMode: { value: MODES.indexOf(cfg.mode) },
      uFrom: { value: -1 },
      uPointer: { value: new THREE.Vector3(9, 9, 0) },
      uPointerAmt: { value: 0 },
      uCols: { value: cols },
      uRows: { value: rows },
      uTint: { value: tint },
      uCalm: { value: reduced ? 1 : 0 },
      uSize: { value: new THREE.Vector2(this.aspect, 1) },
      uSeed: { value: new THREE.Vector2(cfg.seed[0], cfg.seed[1]) },
      uGlyphs: { value: glyphs },
      uCut: { value: null },
      uVeil: { value: 0 },
      uCellUv: { value: new THREE.Vector2(1 / cols, 1 / rows) },
      uLo: { value: cells.lo },
      uHi: { value: cells.hi },
    };
    const cut = new THREE.Texture(photo.image);
    cut.needsUpdate = true;
    this.u.uCut.value = cut;

    // One glyph per cell the person covers; the background simply isn't there.
    const keep = [];
    for (let i = 0; i < cols * rows; i++) {
      // near a cut edge the glyphs thin out as well as fade, like the figure dissolving into the night
      if (cells.cov[i] > 0.04 && Math.random() < Math.sqrt(cells.fade[i])) keep.push(i);
    }
    const n = keep.length;
    const pos = new Float32Array(n * 3);
    const cell = new Float32Array(n * 2);
    const rnd = new Float32Array(n * 4);
    const lum = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const avg = [0, 0, 0];
    let w = 0;
    keep.forEach((i, k) => {
      const cx = i % cols;
      const cy = rows - 1 - Math.floor(i / cols);
      cell[k * 2] = cx;
      cell[k * 2 + 1] = cy;
      pos[k * 3] = ((cx + 0.5) / cols - 0.5) * this.aspect;
      pos[k * 3 + 1] = (cy + 0.5) / rows - 0.5;
      for (let j = 0; j < 4; j++) rnd[k * 4 + j] = Math.random();
      lum[k * 3] = cells.lum[i];
      lum[k * 3 + 1] = Math.min(1, cells.cov[i] * 1.15);
      lum[k * 3 + 2] = cells.base[i];
      for (let j = 0; j < 3; j++) {
        col[k * 3 + j] = cells.col[i * 3 + j];
        avg[j] += cells.col[i * 3 + j] * cells.cov[i];
      }
      w += cells.cov[i];
    });
    this.cellPos = pos;
    // The person's average colour, washed in moonlight, tints their pool of light and returning pollen.
    w = Math.max(w, 1e-3);
    this.avg = new THREE.Color(avg[0] / w, avg[1] / w, avg[2] / w).lerp(new THREE.Color(0.55, 0.5, 0.95), 0.5);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aCell', new THREE.BufferAttribute(cell, 2));
    geo.setAttribute('aRand', new THREE.BufferAttribute(rnd, 4));
    geo.setAttribute('aLum', new THREE.BufferAttribute(lum, 3));
    geo.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
    this.points = new THREE.Points(
      geo,
      new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: PARTICLE_VERT, fragmentShader: PARTICLE_FRAG, ...premultiplied }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    this.inner.add(this.points);

    // The dark silhouette behind the glyphs; the pointer is tested against it too.
    this.plane = new THREE.Mesh(
      new THREE.PlaneGeometry(this.aspect, 1),
      new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VEIL_VERT, fragmentShader: VEIL_FRAG, ...premultiplied }),
    );
    this.plane.position.z = -0.01;
    this.plane.renderOrder = 2;
    this.inner.add(this.plane);

    if (cfg.mode === 'scan') {
      this.scanLine = new THREE.Mesh(
        new THREE.PlaneGeometry(this.aspect * 1.1, 0.006),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(0.6, 1.1, 1.3),
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      this.scanLine.renderOrder = 4;
      this.scanLine.visible = false;
      this.inner.add(this.scanLine);
    }

    // The sleeping bud of light that waits in this spot
    const budCount = 520;
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(budCount * 3), 3));
    const br = new Float32Array(budCount * 4);
    for (let i = 0; i < br.length; i++) br[i] = Math.random();
    bg.setAttribute('aR', new THREE.BufferAttribute(br, 4));
    this.budU = {
      uTime: shared.uTime,
      uBud: { value: 0.7 },
      uOpen: { value: 0 },
      uScale: this.u.uScale,
      uProj: shared.uProj,
      uPR: shared.uPR,
    };
    this.bud = new THREE.Points(
      bg,
      new THREE.ShaderMaterial({
        uniforms: this.budU,
        vertexShader: BUD_VERT,
        fragmentShader: BUD_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.bud.frustumCulled = false;
    this.bud.renderOrder = 5;
    this.bud.position.z = 0.05;
    this.inner.add(this.bud);
  }

  setAngle(angle, from) {
    this.angle = angle;
    this.u.uFrom.value = from;
    pointAt(angle, RING, PHOTO_Y, this.group.position);
    this.group.lookAt(0, PHOTO_Y, 0);
  }

  // Fit the portrait to the screen as seen from where the camera leans in.
  layout(camera) {
    const d = RING - DOLLY_PHOTO;
    const visH = 2 * d * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const visW = visH * camera.aspect;
    const s = Math.min(visH * FILL_H, (visW * FILL_W) / this.aspect);
    this.group.scale.setScalar(s);
    this.u.uScale.value = s;
  }

  // A random spot on the person, in world space, for the closing pollen streams.
  sampleWorld(out) {
    const k = Math.floor(Math.random() * (this.cellPos.length / 3)) * 3;
    out.set(this.cellPos[k], this.cellPos[k + 1], 0);
    return this.inner.localToWorld(out);
  }

  reveal() {
    if (this.state !== 'dormant') return;
    this.state = 'revealing';
    const dur = this.reduced ? 1.2 : DURATION[this.modeName];
    const tl = gsap.timeline();
    tl.to(this.budU.uOpen, { value: 1, duration: 1.3, ease: 'power2.out' }, 0);
    if (this.reduced) {
      this.u.uProgress.value = 1;
      tl.to(this.u.uSolid, { value: 1, duration: 1.2, ease: 'sine.inOut' }, 0.2);
      tl.to(this.u.uVeil, { value: VEIL, duration: 1.2, ease: 'sine.inOut' }, 0.2);
    } else {
      tl.to(this.u.uProgress, { value: 1, duration: dur, ease: EASE[this.modeName] }, 0.2);
      const scan = this.modeName === 'scan';
      tl.to(this.u.uVeil, { value: VEIL, duration: scan ? 0.6 : dur * 0.6, ease: 'sine.inOut' }, scan ? 0.2 : 0.2 + dur * 0.35);
      if (this.modeName === 'scan') tl.to(this, { scanTurn: 1, duration: dur * 0.8, ease: 'sine.inOut' }, 0.25);
      tl.to(this.u.uSolid, { value: 1, duration: 1.5, ease: 'power2.inOut' }, dur - 0.1);
    }
    tl.call(() => {
      this.state = 'revealed';
    });
    this.tl = tl;
  }

  reset() {
    this.tl?.kill();
    this.state = 'dormant';
    this.u.uProgress.value = 0;
    this.u.uSolid.value = 0;
    this.u.uVeil.value = 0;
    this.u.uPointerAmt.value = 0;
    this.budU.uOpen.value = 0;
    this.pointerAmt = 0;
    this.energy = 0;
    this.lastHit = null;
    this.scanTurn = 0;
    this.budLevel = this.budTarget = 0.7;
    this.inner.rotation.set(0, 0, 0);
    if (this.scanLine) this.scanLine.visible = false;
  }

  update(dt, ctx) {
    this.budLevel += (this.budTarget - this.budLevel) * (1 - Math.exp(-dt * 2.5));
    this.budU.uBud.value = this.budLevel;
    const visible = Math.abs(angleDiff(ctx.yaw, this.angle)) < ctx.hFov * 0.5 + 0.85;
    this.group.visible = visible;
    this.points.visible = this.state !== 'dormant';
    this.plane.visible = this.u.uVeil.value > 0.001;
    this.bud.visible = this.budU.uOpen.value < 0.999;
    if (!visible) return;

    let hit = null;
    if (this.state === 'revealed' && ctx.pointerActive) {
      const hits = ctx.raycaster.intersectObject(this.plane, false);
      if (hits.length) hit = this.inner.worldToLocal(this.tmp.copy(hits[0].point));
    }
    this.energy *= Math.exp(-dt * 1.1);
    if (hit) {
      if (this.lastHit) this.energy = Math.min(1, this.energy + hit.distanceTo(this.lastHit) * 7);
      this.lastHit = (this.lastHit || new THREE.Vector3()).copy(hit);
    } else {
      this.lastHit = null;
    }
    const want = hit ? (ctx.touch ? 1 : this.energy) : 0;
    if (hit) {
      if (this.pointerAmt < 0.02) this.u.uPointer.value.copy(hit);
      else this.u.uPointer.value.lerp(hit, 1 - Math.exp(-dt * 12));
    }
    const rate = want > this.pointerAmt ? 6 : 1.6;
    this.pointerAmt += (want - this.pointerAmt) * (1 - Math.exp(-dt * rate));
    this.u.uPointerAmt.value = this.reduced ? 0 : this.pointerAmt;

    const tx = hit ? hit.x / this.aspect : 0;
    const ty = hit ? hit.y : 0;
    const f = 1 - Math.exp(-dt * 3);
    this.tilt.x += (tx - this.tilt.x) * f;
    this.tilt.y += (ty - this.tilt.y) * f;
    const turn = Math.sin(Math.PI * this.scanTurn) * 0.38 * -this.u.uFrom.value;
    this.inner.rotation.y = this.reduced ? 0 : this.tilt.x * 0.16 + turn;
    this.inner.rotation.x = this.reduced ? 0 : -this.tilt.y * 0.12;

    if (this.scanLine) {
      const p = this.u.uProgress.value;
      this.scanLine.visible = this.state === 'revealing' && p > 0.001 && p < 0.62;
      this.scanLine.position.y = THREE.MathUtils.lerp(1.08, -0.08, Math.min(p / 0.6, 1)) - 0.5;
    }
  }
}

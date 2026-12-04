import * as THREE from 'three';
import { GLOW_POINT_FRAG } from './gl/chunks.js';

const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };

function randomAttr(count, size = 4) {
  const a = new Float32Array(count * size);
  for (let i = 0; i < a.length; i++) a[i] = Math.random();
  return new THREE.BufferAttribute(a, size);
}

function pointsGeometry(count) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('aR', randomAttr(count));
  return g;
}

// The puff of pollen the tulip releases when it has fully opened.
export class Burst {
  constructor(shared, count = 600) {
    this.shared = shared;
    this.u = {
      uTime: shared.uTime,
      uStart: { value: -100 },
      uAmt: { value: 0 },
      uOrigin: { value: new THREE.Vector3() },
      uProj: shared.uProj,
      uPR: shared.uPR,
    };
    this.points = new THREE.Points(
      pointsGeometry(count),
      new THREE.ShaderMaterial({
        uniforms: this.u,
        vertexShader: /* glsl */ `
          uniform float uTime, uStart, uAmt, uProj, uPR;
          uniform vec3 uOrigin;
          attribute vec4 aR;
          varying float vA;
          varying vec3 vC;
          void main() {
            float t = max(uTime - uStart, 0.0);
            float life = 4.0 + aR.x * 4.5;
            float k = clamp(t / life, 0.0, 1.0);
            vec3 dir = normalize(vec3(aR.y - 0.5, 0.35 + aR.z, aR.w - 0.5) * vec3(1.4, 1.0, 1.4));
            float sp = 0.5 + aR.x * 1.3;
            vec3 p = uOrigin + dir * sp * (1.0 - exp(-t * 1.1)) * 1.8;
            p += vec3(sin(t * 0.6 + aR.x * 20.0), 0.0, cos(t * 0.5 + aR.y * 20.0)) * 0.25 * k + vec3(0.0, t * 0.1, 0.0);
            vec4 mv = viewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * mv;
            vA = uAmt * step(0.0, uTime - uStart) * smoothstep(0.0, 0.03, k) * (1.0 - smoothstep(0.55, 1.0, k))
               * (0.6 + 0.4 * sin(t * 6.0 + aR.w * 30.0));
            vC = mix(vec3(1.0, 0.8, 0.45), vec3(0.8, 0.6, 1.0), aR.w) * 2.5;
            gl_PointSize = clamp((0.012 + aR.z * 0.016) * uProj / -mv.z, 1.0, 18.0 * uPR);
          }
        `,
        fragmentShader: GLOW_POINT_FRAG,
        ...additive,
      }),
    );
    this.points.frustumCulled = false;
  }
  fire(origin) {
    this.u.uOrigin.value.copy(origin);
    this.u.uStart.value = this.shared.uTime.value;
    this.u.uAmt.value = 1;
  }
  reset() {
    this.u.uAmt.value = 0;
  }
}

// At the end, light from every photo streams back into the tulip.
export class Gather {
  constructor(shared, perPhoto = 320, photos = 5) {
    this.perPhoto = perPhoto;
    const count = perPhoto * photos;
    this.u = {
      uTime: shared.uTime,
      uProg: { value: 0 },
      uTo: { value: new THREE.Vector3() },
      uProj: shared.uProj,
      uPR: shared.uPR,
    };
    const g = pointsGeometry(count);
    g.setAttribute('aFrom', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute('aCol', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: this.u,
        vertexShader: /* glsl */ `
          uniform float uProg, uProj, uPR, uTime;
          uniform vec3 uTo;
          attribute vec3 aFrom;
          attribute vec3 aCol;
          attribute vec4 aR;
          varying float vA;
          varying vec3 vC;
          void main() {
            float t = clamp((uProg - aR.x * 0.4) / 0.6, 0.0, 1.0);
            float e = t * t * (3.0 - 2.0 * t);
            vec3 ctrl = mix(aFrom, uTo, 0.5) + vec3((aR.y - 0.5) * 2.0, 1.6 + aR.z * 1.8, (aR.w - 0.5) * 2.0);
            float s = 1.0 - e;
            vec3 p = s * s * aFrom + 2.0 * s * e * ctrl + e * e * uTo;
            p += vec3(sin(uTime * 2.0 + aR.x * 30.0), cos(uTime * 1.7 + aR.y * 30.0), 0.0) * 0.04 * (1.0 - e);
            vec4 mv = viewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * mv;
            vA = sin(3.14159 * t) * step(0.001, t);
            vC = aCol * 2.2 + vec3(0.25, 0.2, 0.3);
            gl_PointSize = clamp((0.02 + aR.z * 0.02) * uProj / -mv.z, 1.0, 20.0 * uPR);
          }
        `,
        fragmentShader: GLOW_POINT_FRAG,
        ...additive,
      }),
    );
    this.points.frustumCulled = false;
    this.points.visible = false;
  }
  fire(memories, to) {
    const from = this.points.geometry.attributes.aFrom;
    const col = this.points.geometry.attributes.aCol;
    const v = new THREE.Vector3();
    memories.forEach((m, i) => {
      for (let j = 0; j < this.perPhoto; j++) {
        const k = i * this.perPhoto + j;
        m.sampleWorld(v);
        from.setXYZ(k, v.x, v.y, v.z);
        col.setXYZ(k, m.avg.r, m.avg.g, m.avg.b);
      }
    });
    from.needsUpdate = true;
    col.needsUpdate = true;
    this.u.uTo.value.copy(to);
    this.u.uProg.value = 0;
    this.points.visible = true;
  }
  reset() {
    this.points.visible = false;
    this.u.uProg.value = 0;
  }
}

// Cherry petals drifting down all around, from the last photo onward.
export class Blossoms {
  constructor(shared, count = 260) {
    const plane = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = plane.index;
    g.setAttribute('position', plane.getAttribute('position'));
    g.setAttribute('uv', plane.getAttribute('uv'));
    const r = new Float32Array(count * 4);
    for (let i = 0; i < r.length; i++) r[i] = Math.random();
    g.setAttribute('aR', new THREE.InstancedBufferAttribute(r, 4));
    g.instanceCount = count;
    this.u = { uTime: shared.uTime, uAmt: { value: 0 } };
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: this.u,
        vertexShader: /* glsl */ `
          uniform float uTime, uAmt;
          attribute vec4 aR;
          varying vec2 vUv;
          varying float vA;
          varying float vShade;
          mat3 rotAxis(vec3 a, float r) {
            float s = sin(r);
            float c = cos(r);
            float oc = 1.0 - c;
            return mat3(
              oc * a.x * a.x + c, oc * a.x * a.y + a.z * s, oc * a.z * a.x - a.y * s,
              oc * a.x * a.y - a.z * s, oc * a.y * a.y + c, oc * a.y * a.z + a.x * s,
              oc * a.z * a.x + a.y * s, oc * a.y * a.z - a.x * s, oc * a.z * a.z + c
            );
          }
          void main() {
            float H = 7.0;
            float r = 1.6 + aR.x * 11.0;
            float ang = aR.y * 6.2831;
            float fall = mod(aR.w * H + uTime * (0.22 + aR.z * 0.3), H);
            vec3 c = vec3(sin(ang) * r, 3.8 - fall, -cos(ang) * r);
            c.x += sin(uTime * 0.6 + aR.w * 30.0) * 0.4;
            c.z += cos(uTime * 0.5 + aR.z * 30.0) * 0.4;
            vec3 axis = normalize(vec3(aR.z - 0.5, aR.w - 0.2, aR.x - 0.5) + 0.001);
            mat3 R = rotAxis(axis, uTime * (1.0 + aR.z * 2.0) + aR.y * 10.0);
            vec3 p = R * vec3(position.xy * vec2(0.055, 0.045), 0.0);
            vShade = 0.55 + 0.45 * abs((R * vec3(0.0, 0.0, 1.0)).y);
            vUv = uv;
            vA = uAmt * smoothstep(0.0, 0.6, fall) * (1.0 - smoothstep(H - 1.4, H - 0.9, fall));
            gl_Position = projectionMatrix * viewMatrix * vec4(c + p, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec2 vUv;
          varying float vA;
          varying float vShade;
          void main() {
            vec2 q = vUv - 0.5;
            float d = length(q * vec2(1.0, 0.82) + vec2(0.0, 0.06));
            float notch = smoothstep(0.02, 0.1, length(q - vec2(0.0, 0.5)));
            float a = smoothstep(0.5, 0.4, d) * notch * vA;
            if (a < 0.01) discard;
            vec3 c = mix(vec3(0.95, 0.5, 0.65), vec3(1.0, 0.86, 0.9), vUv.y) * vShade * 0.6;
            gl_FragColor = vec4(c * a, a);
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }
  reset() {
    this.u.uAmt.value = 0;
  }
}

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// Last pass: gentle highlight roll-off, colour space, lens fringe, vignette, film grain, fades.
const FinalShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uFade: { value: 1 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uGrain: { value: 0.035 },
    uAberration: { value: 1 },
    uVignette: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uFade, uGrain, uAberration, uVignette;
    uniform vec2 uRes;
    varying vec2 vUv;
    float h(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }
    vec3 shoulder(vec3 c) {
      vec3 k = vec3(0.8);
      vec3 t = max(c - k, 0.0);
      return min(c, k) + (1.0 - k) * (1.0 - exp(-t / (1.0 - k)));
    }
    vec3 toSRGB(vec3 c) {
      c = max(c, 0.0);
      return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    }
    void main() {
      vec2 d = vUv - 0.5;
      float r2 = dot(d, d);
      vec2 off = d * uAberration * (0.0012 + r2 * 0.011);
      vec3 c = vec3(
        texture2D(tDiffuse, vUv + off).r,
        texture2D(tDiffuse, vUv).g,
        texture2D(tDiffuse, vUv - off).b
      );
      c = toSRGB(shoulder(c));
      float vig = smoothstep(0.9, 0.16, r2 * 1.9);
      c *= mix(1.0, 0.28 + 0.72 * vig, uVignette);
      c += (h(vUv * uRes + fract(uTime * 7.31) * 113.0) - 0.5) * uGrain;
      c *= uFade;
      gl_FragColor = vec4(c, 1.0);
    }
  `,
};

export class Stage {
  constructor(canvas, Q) {
    this.Q = Q;
    this.pr = Q.pr;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setClearColor(0x000000, 1);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 220);
    this.camera.rotation.order = 'YXZ';

    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: Q.msaa });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.62, 0.55, 0.84);
    this.composer.addPass(this.bloom);
    this.final = new ShaderPass(FinalShader);
    this.composer.addPass(this.final);

    this.hFov = 1;
    this.listeners = [];
    this.acc = 0;
    this.frames = 0;
    this.watching = false;

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  onResize(fn) {
    this.listeners.push(fn);
    fn();
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const aspect = w / h;
    this.camera.fov = aspect < 0.8 ? 64 : aspect < 1.25 ? 56 : 48;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.hFov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) * aspect);
    this.renderer.setPixelRatio(this.pr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.pr);
    this.composer.setSize(w, h);
    this.final.uniforms.uRes.value.set(w * this.pr, h * this.pr);
    // Device pixels covered by one world unit at distance 1 (used to size points).
    this.projScale = (h * this.pr) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2));
    for (const fn of this.listeners) fn();
  }

  render(dt, rawDt) {
    this.final.uniforms.uTime.value += dt;
    this.composer.render(dt);
    this.watch(rawDt);
  }

  // If frames run slow for a while, step the resolution down, then drop the glow pass.
  watch(rawDt) {
    if (!this.watching || rawDt > 0.25) return;
    this.acc += rawDt;
    this.frames++;
    if (this.acc < 2.5) return;
    const avg = this.acc / this.frames;
    this.acc = 0;
    this.frames = 0;
    if (avg <= 1 / 40) return;
    if (this.pr > 1.01) {
      this.pr = Math.max(1, this.pr - 0.35);
      this.resize();
    } else if (this.bloom.enabled) {
      this.bloom.enabled = false;
    }
  }
}

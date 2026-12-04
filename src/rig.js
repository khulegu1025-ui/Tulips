import * as THREE from 'three';
import { STEP } from './layout.js';

const NUDGE = 0.09; // a swipe that turns more than this (~5 degrees) carries on to the next station
const DEG = Math.PI / 180;

// Turns the viewer around the circle: drag / swipe with momentum, wheel, arrow keys, phone tilt.
export class Rig {
  constructor(camera, dom, stage, { reduced }) {
    this.camera = camera;
    this.dom = dom;
    this.stage = stage;
    this.reduced = reduced;
    this.enabled = false;
    this.yaw = 0;
    this.target = 0;
    this.pitch = 0;
    this.pitchTarget = 0;
    this.dolly = 0;
    this.dollyTarget = 0;
    this.vel = 0;
    this.dragging = false;
    this.mouse = new THREE.Vector2(0, 0);   // -1..1, for parallax
    this.parallax = new THREE.Vector2(0, 0);
    this.ndc = new THREE.Vector2(9, 9);     // pointer in clip space, for touching photos
    this.pointerActive = false;
    this.gyroOn = false;
    this.moved = 0;
    this.pointerType = 'mouse';

    dom.addEventListener('pointerdown', (e) => this.down(e));
    dom.addEventListener('pointermove', (e) => this.move(e));
    dom.addEventListener('pointerup', (e) => this.up(e));
    dom.addEventListener('pointercancel', (e) => this.up(e));
    dom.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse') this.pointerActive = false;
    });
    dom.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    window.addEventListener('keydown', (e) => this.key(e));
    this.onOrient = this.onOrient.bind(this);
  }

  get sensitivity() {
    return Math.max(this.stage.hFov, 1.25) / window.innerWidth;
  }

  setPointer(e) {
    this.pointerType = e.pointerType;
    this.ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    if (e.pointerType === 'mouse') this.mouse.copy(this.ndc);
  }

  down(e) {
    this.setPointer(e);
    this.pointerActive = true;
    if (!this.enabled) return;
    this.dragging = true;
    this.moved = 0;
    this.vel = 0;
    this.from = this.target;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.lastT = performance.now();
    this.dom.setPointerCapture?.(e.pointerId);
    this.dom.classList.add('is-dragging');
  }

  move(e) {
    this.setPointer(e);
    if (e.pointerType === 'mouse') this.pointerActive = true;
    if (!this.dragging) return;
    const now = performance.now();
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    const dt = Math.max((now - this.lastT) / 1000, 0.008);
    const turn = -dx * this.sensitivity;
    this.target += turn;
    this.pitchTarget = THREE.MathUtils.clamp(this.pitchTarget + dy * this.sensitivity * 0.4, -0.16, 0.16);
    this.vel = this.vel * 0.7 + (turn / dt) * 0.3;
    this.moved += Math.abs(dx);
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.lastT = now;
  }

  up(e) {
    if (e.pointerType !== 'mouse') this.pointerActive = false;
    if (!this.dragging) return;
    this.dragging = false;
    this.dom.classList.remove('is-dragging');
    if (performance.now() - this.lastT > 90) this.vel = 0;
    const projected = this.target + THREE.MathUtils.clamp(this.vel, -6, 6) * 0.3;
    this.settle(projected, this.from);
    this.pitchTarget = 0;
  }

  wheel(e) {
    if (!this.enabled) return;
    e.preventDefault();
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (this.wheelFrom == null) this.wheelFrom = this.target;
    this.target += THREE.MathUtils.clamp(d, -120, 120) * 0.0016;
    clearTimeout(this.wheelTimer);
    this.wheelTimer = setTimeout(() => {
      this.settle(this.target, this.wheelFrom);
      this.wheelFrom = null;
    }, 140);
  }

  key(e) {
    if (!this.enabled) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const base = Math.round(this.target / STEP) * STEP;
      this.target = base + (e.key === 'ArrowRight' ? STEP : -STEP);
    }
  }

  // Glide to the station the gesture was heading for. Dragging itself stays free, but every
  // release comes to rest facing something, and even a small flick turns a whole page.
  settle(angle, from = angle) {
    const base = Math.round(from / STEP);
    let i = Math.round(angle / STEP);
    const push = angle - from;
    if (i === base && Math.abs(push) > NUDGE) i = base + Math.sign(push);
    this.target = i * STEP;
  }

  async enableGyro() {
    try {
      const DOE = window.DeviceOrientationEvent;
      if (!DOE) return false;
      if (typeof DOE.requestPermission === 'function') {
        const answer = await DOE.requestPermission();
        if (answer !== 'granted') return false;
      }
      this.alpha0 = null;
      this.gyroYaw = 0;
      this.gyroPitch = 0;
      window.addEventListener('deviceorientation', this.onOrient);
      this.gyroOn = true;
      return true;
    } catch {
      return false;
    }
  }

  disableGyro() {
    window.removeEventListener('deviceorientation', this.onOrient);
    this.gyroOn = false;
    this.gyroPitch = 0;
  }

  onOrient(e) {
    if (e.alpha == null) return;
    if (this.alpha0 == null) {
      this.alpha0 = e.alpha;
      this.beta0 = e.beta;
      this.lastGyro = 0;
      return;
    }
    let da = e.alpha - this.alpha0;
    da = ((da + 540) % 360) - 180;
    const yaw = -da * DEG;
    // Feed only the change since the last reading, so dragging still works alongside it.
    let step = yaw - this.lastGyro;
    if (step > Math.PI) step -= Math.PI * 2;
    if (step < -Math.PI) step += Math.PI * 2;
    this.lastGyro = yaw;
    if (this.enabled && !this.dragging) {
      this.target += step;
      this.yaw += step;
    }
    this.gyroPitch = THREE.MathUtils.clamp((e.beta - this.beta0) * DEG, -0.5, 0.5) * 0.5;
  }

  enable(yaw = 0) {
    this.enabled = true;
    this.yaw = this.target = yaw;
  }

  disable() {
    this.enabled = false;
    this.dragging = false;
    this.dom.classList.remove('is-dragging');
  }

  reset() {
    this.disable();
    this.yaw = this.target = 0;
    this.pitch = this.pitchTarget = 0;
    this.dolly = this.dollyTarget = 0;
    this.vel = 0;
  }

  update(dt, time) {
    const k = this.dragging ? 18 : this.reduced ? 7 : 4.2;
    this.yaw += (this.target - this.yaw) * (1 - Math.exp(-dt * k));
    this.pitch += (this.pitchTarget - this.pitch) * (1 - Math.exp(-dt * 5));
    this.dolly += (this.dollyTarget - this.dolly) * (1 - Math.exp(-dt * 1.6));
    const follow = this.reduced ? 0 : 1 - Math.exp(-dt * 2.5);
    this.parallax.x += (this.mouse.x - this.parallax.x) * follow;
    this.parallax.y += (this.mouse.y - this.parallax.y) * follow;

    const bob = this.reduced ? 0 : Math.sin(time * 0.6) * 0.012;
    const yawOut = this.yaw + this.parallax.x * 0.022;
    const pitchOut = this.pitch + this.parallax.y * 0.016 + (this.gyroOn ? this.gyroPitch : 0);
    this.camera.position.set(Math.sin(this.yaw) * this.dolly, bob, -Math.cos(this.yaw) * this.dolly);
    this.camera.rotation.set(pitchOut, -yawOut, 0);
  }
}

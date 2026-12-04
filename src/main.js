import * as THREE from 'three';
import gsap from 'gsap';
import './styles.css';
import { CONFIG } from './config.js';
import { Stage } from './stage.js';
import { Rig } from './rig.js';
import { Tulip, TULIP_BASE, KEY_DIR, BACK_DIR } from './tulip.js';
import { World } from './world.js';
import { Memory, makeGlyphAtlas } from './memory.js';
import { Burst, Gather, Blossoms } from './fx.js';
import { Sound } from './sound.js';
import { UI } from './ui.js';
import { STEP, GROUND, TULIP_DIST, DOLLY_PHOTO, angleDiff } from './layout.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(pointer: coarse)').matches;
const lightweight = coarse || Math.min(innerWidth, innerHeight) < 720;
const dpr = window.devicePixelRatio || 1;
const Q = lightweight
  ? { pr: Math.min(dpr, 1.75), msaa: 0, grass: 4200, tulips: 240, fireflies: 200, blossoms: 160 }
  : { pr: Math.min(dpr, 2), msaa: 4, grass: 9000, tulips: 520, fireflies: 360, blossoms: 280 };

// One glyph is ~7 device pixels where the screen is sharp enough, never bigger than 5 CSS pixels.
Q.cellPx = Math.min(5, Math.max(4, 7 / Q.pr));

const ui = new UI(CONFIG, { coarse });
const canvas = document.getElementById('scene');

let stage;
try {
  stage = new Stage(canvas, Q);
} catch (err) {
  document.body.classList.add('no-webgl');
  throw err;
}
const { scene, camera } = stage;

const shared = {
  uTime: { value: 0 },
  uWorld: { value: 0 },
  uDawn: { value: 0 },
  uGround: { value: GROUND },
  uPools: { value: Array.from({ length: 6 }, () => new THREE.Vector3(0, 0, 1)) },
  uPoolCol: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) },
  uProj: { value: 800 },
  uPR: { value: Q.pr },
};

const memories = [];
const slotToMemory = new Map();
stage.onResize(() => {
  shared.uProj.value = stage.projScale;
  shared.uPR.value = stage.pr;
  for (const m of memories) m.layout(camera);
});

// ---------- the world ----------
const world = new World(shared, Q);
scene.add(world.group);
const tulip = new Tulip(shared, { reduced });
scene.add(tulip.group);

const key = new THREE.DirectionalLight(0xffe2c8, 2.6);
key.position.copy(TULIP_BASE).addScaledVector(KEY_DIR, 6);
key.target = tulip.group;
const back = new THREE.DirectionalLight(0x9c8cff, 1.8);
back.position.copy(TULIP_BASE).addScaledVector(BACK_DIR, 6);
back.target = tulip.group;
scene.add(key, back, new THREE.HemisphereLight(0x2a2058, 0x050608, 0.6));

const burst = new Burst(shared, lightweight ? 380 : 650);
const gather = new Gather(shared, lightweight ? 200 : 320, CONFIG.photos.length);
const blossoms = new Blossoms(shared, Q.blossoms);
scene.add(burst.points, gather.points, blossoms.mesh);

const sound = new Sound();
const rig = new Rig(camera, canvas, stage, { reduced });

// ---------- camera shots for the opening ----------
const TZ = -TULIP_DIST;
function shots() {
  // Portrait screens are narrow, so stand further back to keep the open flower in frame.
  const f = camera.aspect < 0.8 ? 1.5 : camera.aspect < 1.2 ? 1.2 : 1;
  return {
    K0: { px: 0.25 * f, py: GROUND + 0.65, pz: TZ + 2.1 * f, tx: 0, ty: GROUND + 0.06, tz: TZ },
    K1: { px: 0.42 * f, py: 0.05, pz: TZ + 2.3 * f, tx: 0, ty: -0.1, tz: TZ },
    K2: { px: 0.3 * f, py: 0.38, pz: TZ + 2.05 * f, tx: 0, ty: -0.08, tz: TZ },
    K3: { px: 0, py: 0, pz: 0, tx: 0, ty: 0, tz: TZ },
  };
}
const cam = { ...shots().K0, drift: 1 };

function applyCinematic(time) {
  const d = reduced ? 0 : cam.drift;
  camera.position.set(cam.px + Math.sin(time * 0.35) * 0.04 * d, cam.py + Math.sin(time * 0.5) * 0.015 * d, cam.pz);
  camera.lookAt(cam.tx, cam.ty, cam.tz);
}

// ---------- story state ----------
let phase = 'loading'; // loading -> ready -> intro -> explore (-> resetting -> intro ...)
let dir = 0; // +1 or -1: the way the visitor first turns; the photos follow in that direction
let revealed = 0;
let ended = false;
let introTl = null;
let endingCall = null;

function placeMemories() {
  const d = dir || 1;
  slotToMemory.clear();
  memories.forEach((m, i) => {
    m.setAngle(d * (i + 1) * STEP, -d);
    slotToMemory.set((((d * (i + 1)) % 6) + 6) % 6, m);
  });
}

function startIntro() {
  if (phase !== 'ready' && phase !== 'replay') return;
  phase = 'intro';
  ui.hideStart();
  sound.swell();
  const S = shots();
  Object.assign(cam, S.K0, { drift: 1 });
  const T = reduced ? 0.5 : 1;
  const tl = gsap.timeline();
  tl.to(tulip.p, { beam: 1, duration: 2.5 * T, ease: 'sine.inOut' }, 0);
  tl.to(cam, { ...S.K1, duration: 4 * T, ease: 'power2.inOut' }, 0);
  tl.to(tulip.p, { stemGrow: 1, duration: 3 * T, ease: 'power2.inOut' }, 0.3 * T);
  tl.to(tulip.p, { leafGrow: 1, duration: 2.8 * T, ease: 'power2.out' }, 1.3 * T);
  tl.to(tulip.p, { budGrow: 1, duration: 1.6 * T, ease: 'back.out(1.6)' }, 2.7 * T);
  tl.to(tulip.p, { ripen: 1, duration: 4 * T, ease: 'sine.inOut' }, 3.2 * T);
  tl.to(tulip.p, { bloom: 1, duration: 6.5 * T, ease: 'power1.inOut' }, 4 * T);
  tl.to(cam, { ...S.K2, duration: 6.5 * T, ease: 'sine.inOut' }, 4 * T);
  tl.call(() => ui.showIntroText(), null, 7.2 * T);
  tl.call(
    () => {
      burst.fire(tulip.getHeart(new THREE.Vector3()));
      sound.chime(1.2);
    },
    null,
    10.2 * T,
  );
  tl.to(cam, { ...S.K3, drift: 0, duration: 5 * T, ease: 'power2.inOut' }, 11 * T);
  tl.to(shared.uWorld, { value: 1, duration: 5 * T, ease: 'sine.inOut' }, 11.2 * T);
  tl.to(tulip.p, { beam: 0.4, duration: 4 * T }, 11.5 * T);
  tl.call(() => ui.hideIntroText(), null, 11.6 * T);
  tl.call(beginExplore, null, 16.1 * T);
  introTl = tl;
}

function beginExplore() {
  phase = 'explore';
  rig.enable(0);
  ui.showHint();
  ui.showProgress();
  ui.setProgress(0, 0);
  if (coarse) ui.showGyro();
}

function revealMemory(m) {
  revealed++;
  m.reveal();
  if (revealed === 1) ui.hideHint();
  ui.announce(`Memory ${m.index + 1} of ${memories.length}. ${m.cfg.alt}`);
  sound.chime(1);
  if (revealed === memories.length) gsap.to(blossoms.u.uAmt, { value: 1, duration: 4, delay: 1.5 });
}

function startEnding() {
  ended = true;
  const heart = tulip.getHeart(new THREE.Vector3());
  gather.fire(memories, heart);
  gsap.to(gather.u.uProg, {
    value: 1,
    duration: reduced ? 2 : 4.5,
    ease: 'sine.inOut',
    onComplete: () => gather.reset(),
  });
  gsap.to(shared.uDawn, { value: 1, duration: 7, ease: 'sine.inOut' });
  gsap.to(tulip.p, { glow: 1, duration: 2.4, delay: 2.8, ease: 'sine.out' });
  gsap.to(tulip.p, { beam: 0.85, duration: 3, delay: 2.5 });
  sound.ending();
  endingCall = gsap.delayedCall(3.6, () => {
    burst.fire(heart);
    ui.showEnding();
    ui.announce(`${CONFIG.ending.line} ${CONFIG.ending.em} ${CONFIG.ending.note}`);
  });
}

function exploreUpdate() {
  const yaw = rig.yaw;
  if (!dir && Math.abs(yaw) > 0.16) {
    dir = Math.sign(yaw);
    placeMemories();
  }
  // The next bud glows brighter; the others wait their turn.
  memories.forEach((m, i) => {
    if (m.state === 'dormant') m.budTarget = !dir ? 0.7 : i === revealed ? 1.15 : 0.3;
  });
  const next = memories[revealed];
  if (dir && next && next.state === 'dormant' && Math.abs(angleDiff(yaw, next.angle)) < 0.33) revealMemory(next);

  let locked = false;
  if (dir) {
    memories.forEach((m, i) => {
      if (m.state === 'dormant' && i !== revealed && Math.abs(angleDiff(yaw, m.angle)) < 0.3) locked = true;
    });
  }
  ui.setLocked(locked);

  const station = Math.round(yaw / STEP) * STEP;
  const slot = ((Math.round(yaw / STEP) % 6) + 6) % 6;
  const near = Math.abs(yaw - station) < 0.3;
  const m = slotToMemory.get(slot);
  rig.dollyTarget = !near ? 0 : slot === 0 ? 0.45 : m && m.state !== 'dormant' ? DOLLY_PHOTO : 0.2;
  ui.setProgress(revealed, near ? (slot === 0 ? 0 : m.index + 1) : -1);

  const facingTulip = near && slot === 0;
  if (!ended && facingTulip && revealed === memories.length && memories.every((mm) => mm.state === 'revealed')) {
    startEnding();
  }
  if (ended) ui.setEndingNear(Math.abs(angleDiff(yaw, 0)) < 0.6);
}

function replay() {
  if (phase !== 'explore') return;
  phase = 'resetting';
  rig.disable();
  ui.hideEnding();
  gsap.to(stage.final.uniforms.uFade, {
    value: 0,
    duration: 1.3,
    ease: 'power2.in',
    onComplete: () => {
      resetAll();
      gsap.to(stage.final.uniforms.uFade, { value: 1, duration: 1.8, ease: 'sine.out' });
      phase = 'replay';
      startIntro();
    },
  });
}

function resetAll() {
  introTl?.kill();
  endingCall?.kill();
  gsap.killTweensOf([shared.uDawn, shared.uWorld, tulip.p, cam, gather.u.uProg, blossoms.u.uAmt]);
  dir = 0;
  revealed = 0;
  ended = false;
  for (const m of memories) m.reset();
  placeMemories();
  tulip.reset();
  world.reset();
  burst.reset();
  gather.reset();
  blossoms.reset();
  shared.uWorld.value = 0;
  shared.uDawn.value = 0;
  rig.reset();
  ui.resetForReplay();
  Object.assign(cam, shots().K0, { drift: 1 });
}

// ---------- light pools on the ground ----------
const violet = new THREE.Vector3(0.5, 0.36, 0.95);
const budTint = new THREE.Vector3(0.5, 0.4, 0.9);
const tmpV = new THREE.Vector3();
function updatePools() {
  const P = shared.uPools.value;
  const C = shared.uPoolCol.value;
  const p = tulip.p;
  const seedGlow = p.seed * (1 - Math.min(p.budGrow * 1.3, 1)) * 0.35;
  P[0].set(TULIP_BASE.x, TULIP_BASE.z, 0.18 + 1.3 * Math.min(p.stemGrow, 1));
  C[0].copy(violet).multiplyScalar(p.beam * 0.8 + p.glow * 1.2 + seedGlow);
  memories.forEach((m, i) => {
    const g = m.group.position;
    P[i + 1].set(g.x * 0.94, g.z * 0.94, 3.2);
    C[i + 1]
      .set(m.avg.r, m.avg.g, m.avg.b)
      .multiplyScalar(m.u.uSolid.value * 0.7)
      .add(tmpV.copy(budTint).multiplyScalar((1 - m.budU.uOpen.value) * m.budLevel * 0.12 * shared.uWorld.value));
  });
}

// ---------- loading ----------
async function loadPhoto(src) {
  const img = new Image();
  img.decoding = 'async';
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = reject;
    img.src = src;
  });
  return { image: img, width: img.naturalWidth, height: img.naturalHeight };
}

async function boot() {
  const photos = [];
  for (let i = 0; i < CONFIG.photos.length; i++) {
    photos.push(await loadPhoto(CONFIG.photos[i].src));
    ui.setLoading((i + 1) / (CONFIG.photos.length + 1));
  }
  const glyphs = makeGlyphAtlas(Q.cellPx * stage.pr * 1.25);
  CONFIG.photos.forEach((cfg, i) => {
    const m = new Memory({ index: i, photo: photos[i], cfg, Q, shared, glyphs, reduced, tint: CONFIG.colour });
    m.layout(camera);
    memories.push(m);
    scene.add(m.group);
  });
  placeMemories();
  // Compile every shader now so the first reveal doesn't stutter.
  for (const m of memories) m.points.visible = m.plane.visible = true;
  await stage.renderer.compileAsync(scene, camera);
  ui.setLoading(1);
  phase = 'ready';
  stage.watching = true;
  setTimeout(() => {
    ui.hideLoader();
    ui.showStart(startIntro);
  }, 450);
}

// ---------- controls ----------
ui.sound.addEventListener('click', async () => ui.setSound(await sound.toggle()));
ui.gyro.addEventListener('click', async () => {
  if (rig.gyroOn) {
    rig.disableGyro();
    ui.setGyro(false);
  } else {
    ui.setGyro(await rig.enableGyro());
  }
});
document.getElementById('replay').addEventListener('click', replay);
canvas.addEventListener('click', () => {
  if (phase === 'ready') startIntro();
});

// ---------- frame loop ----------
const timer = new THREE.Timer();
const raycaster = new THREE.Raycaster();
const ctx = { yaw: 0, hFov: 1, raycaster, pointerActive: false };
let time = 0;

stage.renderer.setAnimationLoop(() => {
  timer.update();
  const raw = timer.getDelta();
  const dt = Math.min(raw, 0.05);
  time += dt;
  shared.uTime.value = time;

  const free = phase === 'explore' || phase === 'resetting';
  if (free) rig.update(dt, time);
  else applyCinematic(time);
  camera.updateMatrixWorld();

  if (phase === 'explore') exploreUpdate();
  if (phase === 'intro' && introTl) {
    const t = introTl.time();
    if (t > 2) world.growth.grow(0, 0.22, 0.22, dt);
    if (t > 11) world.growth.grow(0, stage.hFov * 0.5 + 0.35, 0.4, dt);
  }
  if (phase === 'explore') world.growth.grow(rig.yaw, stage.hFov * 0.5 + 0.25, 0.55, dt);
  if (ended) world.growth.growAll(0.12, dt);

  const yaw = free ? rig.yaw : 0;
  tulip.update(dt, time, Math.abs(angleDiff(yaw, 0)) < stage.hFov * 0.5 + 0.6);

  ctx.yaw = yaw;
  ctx.hFov = stage.hFov;
  ctx.pointerActive = rig.pointerActive && phase === 'explore';
  ctx.touch = rig.pointerType !== 'mouse';
  raycaster.setFromCamera(rig.ndc, camera);
  for (const m of memories) m.update(dt, ctx);
  updatePools();

  stage.render(dt, raw);
});

boot().catch((err) => {
  console.error(err);
  document.body.classList.add('load-failed');
});

// Dev-only handle for poking at the scene from the browser console.
if (import.meta.env.DEV) {
  window.__bloom = {
    stage, rig, tulip, cam, shared, memories, gsap,
    state: () => ({ phase, dir, revealed, ended }),
    intro: () => introTl,
    start: () => startIntro(),
  };
}

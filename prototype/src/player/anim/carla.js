// Carla animation controller — Tier 1 quick wins, keeping the AnimationMixer.
//
// The container's single Walk clip (59 channels, 2.2667 s, authored ground
// speed 1.28 m/s) still carries locomotion; everything around it that the
// original does procedurally is approximated here:
//
//   • STRIDE PHASE CLOCK — pose advances on the game's own 1/60 convention
//     (POSE_DT, the same quantum the multiplayer ghost stepping uses), never
//     on render dt. The walk phase rate is stride-calibrated:
//     timeScale = speed / naturalSpeed, so planted feet track the world
//     instead of skating. naturalSpeed comes from the clip's own
//     extras.metersPerSecond and is cross-checked against a live measurement
//     of the planted-foot backward speed at load (walkCalibration.js).
//   • IDLE SETTLE — below IDLE_SPEED the walk fades out and the phase is
//     pulled toward the clip's passing pose (feet together), so stopping
//     reads as stopping, not moonwalking at a floor timeScale.
//   • ROOT-MOTION COMPENSATION — the clip animates the hip's translation
//     (that is what "metersPerSecond" means), which would drift the rig
//     ±1.45 m around its pinned root every cycle. An inner group cancels the
//     hip's local XZ each pose tick; feet then move backward at exactly the
//     natural speed in world space and the calibrated clock cancels it.
//   • PROCEDURAL POSE LAYER — a post-mixer bone pass, weight-blended, that
//     adds the vocabulary the clip doesn't have: two-bone arm reach to the
//     rope on swing (the gripping arm is the shoulder nearer the rope line),
//     dive pitch toward the velocity vector, an air leg tuck, a landing
//     hip-sink with knee compensation driven by the measured impact speed,
//     lean into acceleration, and a small breathing overlay while idle.
//     Every bone it touches is reset by the mixer each tick, so the layer is
//     stateless and additive by construction.
//
// Debug/validation hooks: ?pose=swing|air|dive|land|idle forces a state in
// freeze mode; ?calibrate=stride runs the scripted stride harness and prints
// one CALIBRATE-JSON line (parsed by tools/validate_proto.py); ANIM-REACH is
// printed whenever a swing pose is engaged at freeze time.
import * as THREE from "three";
import {
  BONE_NAMES,
  WALK_CLIP_DURATION,
  WALK_NATURAL_SPEED,
  IDLE_SPEED,
  MAX_STRIDE_SPEED,
} from "./walkCalibration.js";

export const POSE_DT = 1 / 60; // the game's own pose clock (mp's ACTOR_DT)

const EYE_Y = 1.4875; // rope end height = PLAYER_H * 0.85 (player.js)
const IDLE_FADE_RATE = 5.0; // 1/s — walk fade-out on stops
const AIR_FADE_RATE = 7.0; // 1/s — walk fade in air/swing (the pose layer owns those)
const SETTLE_RATE = 2.6; // 1/s — phase pull toward the passing pose while idle
const SETTLE_WINDOW = 0.35; // only glide to passing from within this fraction of a cycle
const LAND_MIN_IMPACT = 2.5; // m/s — below this a landing is just a step
const LAND_SPRING_K = 170;
const LAND_SPRING_C = 24; // ≈ critically damped, small overshoot
const LAND_KICK = 0.42; // spring velocity per m/s of impact → ~11 cm dip at dive speed
const LAND_SINK_MAX = 0.115; // raw rig units — deep-but-readable landing crouch
const LEAN_ACCEL_SCALE = 1 / 42; // m/s² of forward accel -> lean radians
const LEAN_MAX = 0.09;
const LEAN_RATE = 7.0; // 1/s
const DIVE_RATE = 10.0; // 1/s
const DIVE_MAX_PITCH = 1.05; // rad — near-horizontal body at full dive
const STRIDE_SANITY = [0.5, 3.5]; // measured natural speed must land in here

const UP = new THREE.Vector3(0, 1, 0);

const approach = (cur, target, rate, dt) =>
  cur + (target - cur) * Math.min(1, rate * dt); // exponential — quick response, soft landing

function distPointSegment(p, a, b) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const apx = p.x - a.x, apy = p.y - a.y, apz = p.z - a.z;
  const len2 = abx * abx + aby * aby + abz * abz;
  const t = len2 > 1e-9 ? THREE.MathUtils.clamp((apx * abx + apy * aby + apz * abz) / len2, 0, 1) : 0;
  const dx = apx - abx * t, dy = apy - aby * t, dz = apz - abz * t;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

// scratch — single-threaded, one character
const _v = Array.from({ length: 12 }, () => new THREE.Vector3());
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _qc = new THREE.Quaternion();
const _qd = new THREE.Quaternion();
const _aimCur = new THREE.Vector3();
const _aimB = new THREE.Vector3();
const _aimDes = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _perp = new THREE.Vector3();
const _jointGoal = new THREE.Vector3();

// Rotate `bone` by `angle` (scaled by w) about a world-space axis. Composes on
// the left in parent-local space, so it stacks cleanly on whatever the mixer
// sampled this tick.
function rotateBoneWorldAxis(bone, axisWorld, angle, w = 1) {
  if (Math.abs(angle * w) < 1e-4) return;
  bone.parent.getWorldQuaternion(_qa);
  _axis.copy(axisWorld).applyQuaternion(_qa.invert()).normalize();
  _qb.setFromAxisAngle(_axis, angle * w);
  bone.quaternion.premultiply(_qb);
}

// Aim the bone's own segment (bone -> childBone) at a world-space point,
// folding the world-space correction back into the bone's local quaternion.
function aimBone(bone, childBone, target, w) {
  if (w <= 0.001) return;
  bone.getWorldPosition(_aimCur);
  childBone.getWorldPosition(_aimB);
  _aimB.sub(_aimCur);
  const len = _aimB.length();
  if (len < 1e-6) return;
  _aimB.multiplyScalar(1 / len);
  _aimDes.copy(target).sub(_aimCur);
  if (_aimDes.lengthSq() < 1e-9) return;
  _aimDes.normalize();
  if (_aimB.dot(_aimDes) > 0.99999) return;
  _qa.setFromUnitVectors(_aimB, _aimDes); // world delta
  bone.getWorldQuaternion(_qb); // current world orientation
  _qc.copy(_qb).premultiply(_qa); // target world orientation
  bone.parent.getWorldQuaternion(_qd).invert().multiply(_qc); // target local
  bone.quaternion.slerp(_qd, Math.min(1, w));
}

export class CarlaAnim {
  /** @param {object} opts root: carlaRoot (pinned, scaled), mixer, action, clip, player */
  constructor({ root, mixer, action, clip, player }) {
    this.root = root;
    this.mixer = mixer;
    this.action = action;
    this.clip = clip;
    this.player = player;

    this.poseDt = POSE_DT;
    this.phase = 0;
    this.timeScale = 0;
    this.acc = 0;
    this.t = 0;
    this.natural = WALK_NATURAL_SPEED;
    this.naturalMeasured = 0;
    this.passing = [0];
    this.forced = null; // ?pose= override
    this.forcedPivot = null;
    this.debug = { slideCmS: 0 };

    // root-motion compensation: rig moves under an inner group whose XZ
    // cancels the hip's animated local translation (see header comment)
    this.rig = new THREE.Group();
    for (const child of [...root.children]) this.rig.add(child);
    root.add(this.rig);
    root.rotation.order = "YXZ"; // .y = facing (main.js), .x/.z = pose layer
    root.rotation.x = 0;
    root.rotation.z = 0;

    this.bones = this._resolveBones();
    const s = root.scale.x || 1;
    this.scale = s;
    // segment lengths from the bind pose (bone local translations are the
    // authored segment offsets — the clip never animates arm/leg translations)
    this.armLen = 0.55;
    this.legLen = 0.9;
    this.thighLen = 0.5;
    this.shinLen = 0.4;
    if (this.bones.lowerarm && this.bones.hand && this.bones.lowerarm[0] && this.bones.hand[0] && this.bones.upperarm[0]) {
      this.armLen = Math.max(0.2, (this.bones.lowerarm[0].position.length() + this.bones.hand[0].position.length()) * s);
    }
    if (this.bones.lowerleg && this.bones.foot && this.bones.lowerleg[0] && this.bones.foot[0] && this.bones.upperleg[0]) {
      this.thighLen = Math.max(0.1, this.bones.lowerleg[0].position.length() * s);
      this.shinLen = Math.max(0.1, this.bones.foot[0].position.length() * s);
      this.legLen = Math.max(0.3, this.thighLen + this.shinLen);
    }

    this.land = { active: false, sink: 0, vel: 0 };
    this.gripSide = null;
    // base-pose snapshots: PropertyMixer.apply only calls setValue when the
    // accumulated value CHANGED since the last frame (accu-buffer compare).
    // With a frozen walk phase the sample is identical every tick, the apply
    // is skipped, and anything the pose layer wrote would accumulate. So the
    // controller owns the reset: setTime when the phase moves, restore our
    // own snapshot when it is exactly frozen.
    this._lastPhase = null;
    this._baseQuats = new Map(); // bone -> Float32Array[4]
    this._baseHipPos = new THREE.Vector3();
    this.leanP = 0;
    this.leanR = 0;
    this.diveP = 0;
    this.wSwing = 0;
    this.wAir = 0;
    this.wDive = 0;
    this.wIdle = 0;
    this.velPrev = new THREE.Vector3();
    this.footPrev = [new THREE.Vector3(), new THREE.Vector3()];
    this._slideAcc = 0;
    this._slideT = 0;
  }

  // ---------- setup ----------
  _resolveBones() {
    const map = new Map();
    this.rig.traverse((o) => {
      if (o.name) map.set(o.name, o);
    });
    const pick = (spec) => {
      if (Array.isArray(spec)) return spec.map((n) => map.get(n) || null);
      return map.get(spec) || null;
    };
    const b = {
      hip: pick(BONE_NAMES.hip),
      spine: pick(BONE_NAMES.spine),
      neck: pick(BONE_NAMES.neck),
      head: pick(BONE_NAMES.head),
      shoulder: pick(BONE_NAMES.shoulder),
      upperarm: pick(BONE_NAMES.upperarm),
      lowerarm: pick(BONE_NAMES.lowerarm),
      hand: pick(BONE_NAMES.hand),
      upperleg: pick(BONE_NAMES.upperleg),
      lowerleg: pick(BONE_NAMES.lowerleg),
      foot: pick(BONE_NAMES.foot),
    };
    const missing = [];
    if (!b.hip) missing.push(BONE_NAMES.hip);
    for (const k of ["spine", "shoulder", "upperarm", "lowerarm", "hand", "upperleg", "lowerleg", "foot"])
      b[k].forEach((x, i) => { if (!x) missing.push(BONE_NAMES[k][i]); });
    if (missing.length) console.warn("carla-anim: missing bones", missing.join(","));
    return b;
  }

  // The bind pose has soft-bent knees, so analytic bend formulas land the
  // feet in the wrong place, and the aim-fold family doesn't contain the
  // bind pose (blends through it have an uncontrolled hip→foot drop).
  // Instead: capture each foot's world position at touchdown and solve the
  // two-bone chain back onto it — the feet stay put by construction while
  // the hips sink.
  _landFootOffsets = null; // [Vector3, Vector3] foot offsets captured at touchdown

  /** Run once after construction (bones resolved, scale applied). */
  init() {
    if (!this.action || !this.clip) return;
    this.action.timeScale = 1;
    this._measureClip();
    this.phase = 0;
    this._lastPhase = null;
    this.mixer.setTime(0);
    this.root.updateMatrixWorld(true);
  }

  // One sweep of the clip with the root pinned: finds the passing poses
  // (feet together) for the idle settle, and measures the planted-foot
  // backward speed — the clip's real natural ground speed — to cross-check
  // the authored extras.metersPerSecond.
  _measureClip() {
    const dur = this.clip.duration;
    const N = 240;
    const dt = dur / N;
    const hip = this.bones.hip;
    const feet = this.bones.foot;
    if (!hip || !feet || !feet[0] || !feet[1]) return;
    const seps = new Float64Array(N);
    const rels = new Float64Array(N);
    const speeds = [];
    let minRel = Infinity, maxRel = -Infinity;
    const prev = [new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < N; i++) {
      this.mixer.setTime((i * dt) % dur);
      this.rig.position.set(-hip.position.x, 0, -hip.position.z); // pin the hips
      this.root.updateMatrixWorld(true);
      const hipW = hip.getWorldPosition(_v[0]);
      const f0 = feet[0].getWorldPosition(_v[1]);
      const f1 = feet[1].getWorldPosition(_v[2]);
      seps[i] = Math.hypot(f0.x - f1.x, f0.z - f1.z);
      const rel = Math.min(f0.y, f1.y) - hipW.y;
      rels[i] = rel;
      if (rel < minRel) minRel = rel;
      if (rel > maxRel) maxRel = rel;
      for (let k = 0; k < 2; k++) {
        const f = k === 0 ? f0 : f1;
        const relK = f.y - hipW.y;
        if (i > 0 && prev[k].lengthSq() > 0) {
          const band = minRel + 0.3 * (maxRel - minRel);
          if (relK <= band + 1e-9) {
            const sp = Math.hypot(f.x - prev[k].x, f.z - prev[k].z) / dt;
            if (sp > 0.05 && sp < 3.5) speeds.push(sp);
          }
        }
        prev[k].copy(f);
      }
    }
    // passing poses: wrapped local minima of the foot separation
    const offs = [];
    for (let i = 0; i < N; i++) {
      const a = seps[(i + N - 1) % N], b = seps[i], c = seps[(i + 1) % N];
      if (b <= a && b < c && b < 0.6 * Math.max(...seps)) offs.push(i * dt);
    }
    offs.sort((x, y) => x - y);
    const dedup = [];
    for (const t of offs) if (!dedup.length || t - dedup[dedup.length - 1] > 0.08) dedup.push(t);
    if (dedup.length) this.passing = dedup;
    // measured natural speed: median of planted-band samples
    if (speeds.length >= 8) {
      speeds.sort((x, y) => x - y);
      const med = speeds[Math.floor(speeds.length / 2)];
      if (med >= STRIDE_SANITY[0] && med <= STRIDE_SANITY[1]) {
        this.natural = med;
        this.naturalMeasured = med;
      } else {
        console.warn(`carla-anim: measured natural speed ${med.toFixed(3)} m/s outside sanity band — using authored ${WALK_NATURAL_SPEED}`);
      }
    } else {
      console.warn(`carla-anim: only ${speeds.length} planted samples — using authored natural speed`);
    }
    console.log(`ANIM-CAL natural=${this.natural.toFixed(3)} authored=${WALK_NATURAL_SPEED} cycle=${dur.toFixed(4)} passing=${this.passing.map((t) => t.toFixed(3)).join("/")}`);
    // restore
    this.rig.position.set(0, 0, 0);
  }

  // ---------- stepping ----------
  /** Called from the fixed physics loop (FIXED = 1/120). Poses advance in
   *  1/60 quanta — every other call — so pose state is frame-rate independent. */
  step(dt) {
    if (!this.action) return;
    this.acc += dt;
    while (this.acc >= this.poseDt - 1e-9) {
      this._tick(this.poseDt);
      this.acc -= this.poseDt;
    }
  }

  _tick(dt) {
    const p = this.player;
    const speed = Math.hypot(p.vel.x, p.vel.z);

    // consume the landing impulse captured by player.step (≤1 pose tick late)
    if (p.justLanded) {
      p.justLanded = false;
      if (p.lastImpact >= LAND_MIN_IMPACT && !this.forced) {
        this.land.active = true;
        this.land.vel = -p.lastImpact * LAND_KICK;
        // anchor the feet where the touchdown put them (relative to the body,
        // so run-landings carry the feet along); the knee solve below keeps
        // them there while the hips sink
        this.root.updateMatrixWorld(true);
        this._landFootOffsets = [0, 1].map((k) => this.bones.foot[k].getWorldPosition(new THREE.Vector3()).sub(p.pos));
      }
    }

    // land spring (hip sink + knee compensation envelope)
    if (this.land.active) {
      const a = -LAND_SPRING_K * this.land.sink - LAND_SPRING_C * this.land.vel;
      this.land.vel += a * dt;
      this.land.sink += this.land.vel * dt;
      if (this.land.sink < -LAND_SINK_MAX) this.land.sink = -LAND_SINK_MAX; // crouch floor
      if (Math.abs(this.land.sink) < 5e-4 && Math.abs(this.land.vel) < 0.02) {
        this.land.active = false;
        this.land.sink = 0;
        this.land.vel = 0;
      }
    }

    // --- pose weights ---
    let fSwing = 0, fAir = 0, fDive = 0;
    if (this.forced === "swing") fSwing = 1;
    else if (this.forced === "air") fAir = 1;
    else if (this.forced === "dive") { fAir = 1; fDive = 1; }
    else if (this.forced === "land") { fAir = 0; }
    else {
      if (p.swing.active) fSwing = 1;
      else {
        if (!p.onGround) fAir = 1;
        if (fAir && p.vel.y < -0.5 && p.keys.has("Space")) fDive = 1;
      }
    }
    this.wSwing = approach(this.wSwing, fSwing, fSwing ? 9 : 6, dt);
    // latch the gripping arm for the whole swing: the rope line passes near
    // both shoulders, and re-deciding every tick flip-flops the full-weight
    // aim between arms so neither converges
    if (fSwing > 0.5 && this.gripSide === null) this.gripSide = this._gripSideFromGeometry();
    if (!fSwing && this.wSwing < 0.05) this.gripSide = null;
    this.wAir = approach(this.wAir, fAir, fAir ? 7 : 5, dt);
    this.wDive = approach(this.wDive, fDive, fDive ? 10 : 6, dt);
    const idleNow =
      this.forced === "idle" ||
      (p.onGround && !p.swing.active && speed < IDLE_SPEED && this.forced !== "swing" && this.forced !== "air" && this.forced !== "dive");
    this.wIdle = approach(this.wIdle, idleNow ? 1 : 0, 5, dt);

    // --- stride phase clock ---
    let target = 0;
    if (!this.forced && p.onGround && !p.swing.active && speed >= IDLE_SPEED) {
      target = Math.min(speed, MAX_STRIDE_SPEED) / this.natural;
    }
    const fadeRate = !p.onGround || p.swing.active ? AIR_FADE_RATE : IDLE_FADE_RATE;
    this.timeScale = approach(this.timeScale, target, fadeRate, dt);
    if (this.timeScale < 2e-3) this.timeScale = 0;
    const dur = this.clip ? this.clip.duration : WALK_CLIP_DURATION;
    this.phase = (this.phase + dt * this.timeScale) % dur;
    // idle (or swing): pull the phase toward the nearest passing pose instead
    // of freezing mid-stride
    if (this.timeScale === 0 && (idleNow || this.wSwing > 0.05)) {
      const tp = this._nearestPassing(this.phase, dur);
      let dp = tp - this.phase;
      if (dp > dur / 2) dp -= dur;
      if (dp < -dur / 2) dp += dur;
      if (Math.abs(dp) < SETTLE_WINDOW * dur) {
        this.phase = (this.phase + dp * Math.min(1, SETTLE_RATE * dt) + dur) % dur;
      }
    }

    // --- sample the clip at the phase, then compensate root motion ---
    // PropertyMixer.apply only calls setValue when the accumulated value
    // CHANGED since last frame (accu-buffer compare) — with a frozen phase
    // the write is skipped and pose-layer edits would accumulate. So:
    // phase moved  -> mixer.setTime(phase) (full apply path, nonzero delta);
    // phase frozen -> restore our own base-pose snapshot (equivalent).
    if (this._lastPhase === this.phase) {
      this._restoreBasePose();
    } else {
      this.mixer.setTime(this.phase);
      this._lastPhase = this.phase;
    }
    this._captureBasePose();
    this.rig.position.set(-this.bones.hip.position.x, 0, -this.bones.hip.position.z);
    // landing hip sink: applied on top of the sampled value; the base-pose
    // snapshot above restores it next tick, so this stays stateless
    const sink = Math.max(0, -this.land.sink);
    if (sink > 0 && this.bones.hip) this.bones.hip.position.y -= sink;
    this.root.updateMatrixWorld(true);

    this._applyPoses(dt, speed);
    this._telemetry(dt);
    this.t += dt;
  }

  // ---- base-pose snapshot (the pose layer's reset path) ----
  // Bones the pose layer touches: spine breathing, arm grip aims, leg
  // tuck/land aims, plus the hip position for the landing sink.
  _captureBasePose() {
    const b = this.bones;
    for (const bone of this._touchedBones()) {
      let a = this._baseQuats.get(bone);
      if (!a) { a = new Float32Array(4); this._baseQuats.set(bone, a); }
      a[0] = bone.quaternion.x; a[1] = bone.quaternion.y; a[2] = bone.quaternion.z; a[3] = bone.quaternion.w;
    }
    if (b.hip) this._baseHipPos.copy(b.hip.position);
  }

  _restoreBasePose() {
    const b = this.bones;
    for (const bone of this._touchedBones()) {
      const a = this._baseQuats.get(bone);
      if (a) bone.quaternion.set(a[0], a[1], a[2], a[3]);
    }
    if (b.hip) b.hip.position.copy(this._baseHipPos);
  }

  _touchedBones() {
    const b = this.bones;
    if (!this._touched) {
      this._touched = [b.spine[1], b.spine[2], b.upperarm[0], b.upperarm[1], b.lowerarm[0], b.lowerarm[1], b.upperleg[0], b.upperleg[1], b.lowerleg[0], b.lowerleg[1]].filter(Boolean);
    }
    return this._touched;
  }

  _nearestPassing(phase, dur) {
    let best = this.passing[0] ?? 0;
    let bestD = Infinity;
    for (const off of this.passing) {
      let d = off - (phase % dur);
      if (d > dur / 2) d -= dur;
      if (d < -dur / 2) d += dur;
      if (Math.abs(d) < bestD) { bestD = Math.abs(d); best = (phase % dur) + d; }
    }
    return (best + dur) % dur;
  }

  passingErr() {
    const dur = this.clip.duration;
    let d = this._nearestPassing(this.phase, dur) - this.phase;
    if (d > dur / 2) d -= dur;
    if (d < -dur / 2) d += dur;
    return Math.abs(d) / dur;
  }

  // ---------- procedural pose layer ----------
  _applyPoses(dt, speed) {
    const p = this.player;
    const root = this.root;
    const yaw = p.yaw;
    const fwd = _v[0].set(Math.sin(yaw), 0, Math.cos(yaw));

    // dive pitch + acceleration lean live on the root (order YXZ; main.js owns .y)
    let diveTarget = 0;
    if (this.wDive > 0.01) {
      const horiz = Math.hypot(p.vel.x, p.vel.z);
      diveTarget = THREE.MathUtils.clamp(Math.atan2(horiz, Math.max(0.5, -p.vel.y)), 0, DIVE_MAX_PITCH);
    }
    this.diveP = approach(this.diveP, diveTarget, DIVE_RATE, dt);
    const acc = _v[1].copy(p.vel).sub(this.velPrev).multiplyScalar(1 / dt);
    this.velPrev.copy(p.vel);
    const right = _v[2].set(fwd.z, 0, -fwd.x);
    let leanT = 0, rollT = 0;
    if (this.forced !== "air" && this.forced !== "dive" && p.onGround && !p.swing.active && speed > 0.8) {
      leanT = THREE.MathUtils.clamp(acc.dot(fwd) * LEAN_ACCEL_SCALE, -LEAN_MAX, LEAN_MAX);
      rollT = THREE.MathUtils.clamp(acc.dot(right) * LEAN_ACCEL_SCALE, -LEAN_MAX * 0.8, LEAN_MAX * 0.8);
    }
    this.leanP = approach(this.leanP, leanT, LEAN_RATE, dt);
    this.leanR = approach(this.leanR, rollT, LEAN_RATE, dt);
    root.rotation.x = -this.diveP * this.wDive - this.leanP;
    root.rotation.z = this.leanR;

    // breathing + weight-shift while idle (fades out with locomotion)
    if (this.wIdle > 0.01) {
      const rightW = _v[3].set(Math.cos(yaw), 0, -Math.sin(yaw));
      rotateBoneWorldAxis(this.bones.spine[1], rightW, Math.sin(this.t * 1.85) * 0.012 * this.wIdle);
      rotateBoneWorldAxis(this.bones.spine[2], rightW, Math.sin(this.t * 1.85 + 0.6) * 0.008 * this.wIdle);
    }

    // swing: reach for the rope (two-bone aim on the gripping arm)
    if (this.wSwing > 0.01) {
      const pivot = this.forcedPivot || (p.swing.active ? p.swing.pivot : null);
      if (pivot) {
        const eye = _v[4].set(p.pos.x, p.pos.y + EYE_Y, p.pos.z);
        const ropeDir = _v[5].copy(pivot).sub(eye);
        const ropeLen = ropeDir.length();
        ropeDir.normalize();
        // torso leans toward the rope FIRST, then the arms aim relative to the
        // settled shoulders (aiming arms before the tilt rotates the placed
        // arm off the rope line). The grip point sits ON the rope at ~95% of
        // full arm reach from the gripping shoulder — a two-bone chain needs
        // the target at arm's length; anything closer and the elbow lands on
        // the target and the aim degenerates. g solves
        // |eye - shoulder + g·ropeDir| = R.
        if (this.bones.neck) {
          const neckP = this.bones.neck.getWorldPosition(_v[7]);
          aimBone(this.bones.spine[2], this.bones.neck, _v[8].copy(neckP).addScaledVector(ropeDir, 0.8), this.wSwing * 0.3);
        }
        const side = this.gripSide ?? this._gripSideFromGeometry();
        const g = side === 0 ? 0 : 1;
        const o = side === 0 ? 1 : 0;
        const shoulderW = this.bones.shoulder[g].getWorldPosition(_v[9]);
        const M = _v[10].copy(eye).sub(shoulderW);
        const Md = M.dot(ropeDir);
        const R = this.armLen * 0.95;
        const gDist = -Md + Math.sqrt(Math.max(0, Md * Md + R * R - M.lengthSq()));
        const gripT = _v[6].copy(eye).addScaledVector(ropeDir, THREE.MathUtils.clamp(gDist, 0.3, Math.max(0.3, ropeLen - 0.5)));
        aimBone(this.bones.upperarm[g], this.bones.lowerarm[g], gripT, this.wSwing);
        aimBone(this.bones.lowerarm[g], this.bones.hand[g], gripT, this.wSwing);
        aimBone(this.bones.upperarm[o], this.bones.lowerarm[o], gripT, this.wSwing * 0.35);
        aimBone(this.bones.lowerarm[o], this.bones.hand[o], gripT, this.wSwing * 0.35);
      }
    }

    // air: mild leg tuck (fades under the swing pose)
    const wTuck = this.wAir * (1 - this.wSwing);
    if (wTuck > 0.01) {
      for (let k = 0; k < 2; k++) {
        const hipW = this.bones.upperleg[k].getWorldPosition(_v[7]);
        const tgt = _v[8].copy(hipW).addScaledVector(fwd, 0.3).add(_v[9].set(0, -0.42, 0));
        aimBone(this.bones.upperleg[k], this.bones.lowerleg[k], tgt, wTuck * 0.55);
      }
    }

    // landing: two-bone knee solve anchored at the touchdown foot offsets —
    // the hips sink, the knees fold forward, the feet stay put. The solve is
    // exact at weight 1; the fade-out blends the TARGET toward the current
    // foot instead of the weight, because a partial-weight slerp dips the
    // foot below both endpoints of its arc.
    if (this._landFootOffsets && this.land.active && this.legLen > 0) {
      const wLand = Math.min(1, Math.abs(this.land.sink) / 0.01);
      for (let k = 0; k < 2; k++) {
        const curFoot = this.bones.foot[k].getWorldPosition(_v[5]);
        const footTarget = _v[6].copy(p.pos).add(this._landFootOffsets[k]).lerp(curFoot, 1 - wLand);
        this._solveTwoBone(this.bones.upperleg[k], this.bones.lowerleg[k], this.bones.foot[k], footTarget, fwd, 1);
      }
    } else if (!this.land.active) {
      this._landFootOffsets = null;
    }
  }

  // Two-bone IK (hip→knee→foot / shoulder→elbow→hand): place the chain end at
  // `target`, with the middle joint folding toward `pole`. Exact at weight 1.
  _solveTwoBone(boneA, boneB, boneEnd, target, pole, w) {
    if (w <= 0.001) return;
    const aW = boneA.getWorldPosition(_v[7]); // hip
    const bW = boneB.getWorldPosition(_v[8]); // knee
    const eW = boneEnd.getWorldPosition(_v[9]); // chain end
    const l1 = bW.distanceTo(aW);
    const l2 = eW.distanceTo(bW);
    if (l1 < 1e-6 || l2 < 1e-6) return;
    const dir = _v[10].copy(target).sub(aW);
    let d = dir.length();
    if (d < 1e-6) return;
    dir.multiplyScalar(1 / d);
    const max = l1 + l2 - 0.02;
    const min = Math.abs(l1 - l2) + 0.02;
    d = THREE.MathUtils.clamp(d, Math.min(min, max), max);
    // middle-joint goal: law of cosines, folded toward the pole (forward)
    const cosA = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
    const sinA = Math.sqrt(1 - cosA * cosA);
    _perp.copy(pole).addScaledVector(dir, -pole.dot(dir));
    if (_perp.lengthSq() < 1e-8) {
      _perp.crossVectors(dir, UP);
      if (_perp.lengthSq() < 1e-8) _perp.set(1, 0, 0);
    }
    _perp.normalize();
    _jointGoal.copy(aW).addScaledVector(dir, l1 * cosA).addScaledVector(_perp, l1 * sinA);
    aimBone(boneA, boneB, _jointGoal, w);
    aimBone(boneB, boneEnd, target, w);
  }

  // the gripping arm is the one whose shoulder sits nearer the rope line
  _gripSideFromGeometry() {
    const p = this.player;
    const pivot = this.forcedPivot || (p.swing.active ? p.swing.pivot : null);
    if (!pivot) return 0;
    const eye = _v[4].set(p.pos.x, p.pos.y + EYE_Y, p.pos.z);
    const d0 = distPointSegment(this.bones.shoulder[0].getWorldPosition(_v[9]), eye, pivot);
    const d1 = distPointSegment(this.bones.shoulder[1].getWorldPosition(_v[10]), eye, pivot);
    return d0 <= d1 ? 0 : 1;
  }

  // ---------- telemetry ----------
  _telemetry(dt) {
    const p = this.player;
    const feet = this.bones.foot;
    if (!feet || !feet[0] || !feet[1]) return;
    let plantedSlide = 0;
    for (let k = 0; k < 2; k++) {
      const f = feet[k].getWorldPosition(k === 0 ? _v[9] : _v[10]);
      const prev = this.footPrev[k];
      if (p.onGround && prev.lengthSq() > 0) {
        const relY = f.y - p.pos.y;
        const dxz = Math.hypot(f.x - prev.x, f.z - prev.z);
        const dy = Math.abs(f.y - prev.y) / dt;
        const sp = dxz / dt;
        // planted band: ankle low and not lifting
        if (relY < 0.33 && dy < 0.15 && sp < 0.8) plantedSlide += dxz;
      }
      prev.copy(f);
    }
    this._slideAcc += plantedSlide;
    this._slideT += dt;
    if (this._slideT >= 0.45) {
      this.debug.slideCmS = (this._slideAcc / this._slideT) * 100;
      this._slideAcc = 0;
      this._slideT = 0;
    }
  }

  // ---------- debug / validation ----------
  /** Force a pose state (freeze mode only): swing|air|dive|land|idle */
  debugPose(name) {
    if (!["swing", "air", "dive", "land", "idle"].includes(name)) return;
    this.forced = name;
    this.forcedPivot = null;
    if (name === "swing") {
      const p = this.player;
      p.swing.active = false; // the pose layer carries the state, physics-free
      this.forcedPivot = p.pos.clone().add(new THREE.Vector3(1.6, 4.2, -2.2));
    }
    if (name === "land") {
      this.land.active = true;
      this.land.sink = -0.02;
      this.land.vel = -0.5;
    }
    if (name === "idle") this.timeScale = 0;
  }

  /** Scripted stride harness (?calibrate=stride, freeze mode). Deterministic:
   *  every phase runs on the fixed 1/120 step, with the rig pinned to the
   *  body each step (the same alignment the live fixed loop uses) and — for
   *  the locomotion phases — the body pinned to its rooftop, so a long run
   *  can't fall off an edge mid-measurement. Returns the metrics object. */
  runStrideCalibration() {
    const p = this.player;
    const FIX = 1 / 120;
    const pin = () => {
      this.root.position.set(p.pos.x, p.pos.y, p.pos.z);
      this.root.rotation.y = p.yaw + Math.PI;
    };
    const settle = (s, groundPin = false) => {
      const n = Math.round(s / FIX);
      for (let i = 0; i < n; i++) {
        p.step(FIX, p.camYaw);
        if (groundPin) {
          // unconditional snap: the measurement must stay grounded even when
          // the run crosses roof gaps
          const g = p._groundHeightAt(p.pos.x, p.pos.z, p.pos.y + 0.6);
          p.pos.y = g;
          if (p.vel.y < 0) p.vel.y = 0;
          p.onGround = true;
        }
        pin();
        this.step(FIX);
      }
      pin();
    };
    const out = {};
    this.forced = null;
    this.forcedPivot = null;
    // A — idle baseline
    p.keys.clear();
    p.vel.set(0, 0, 0);
    settle(0.6, true);
    // B — walk: calibrated stride, planted feet must track the world
    p.keys.add("KeyW");
    settle(1.4, true);
    out.walk = {
      speed: +Math.hypot(p.vel.x, p.vel.z).toFixed(3),
      timeScale: +this.timeScale.toFixed(3),
      slideCmS: 0,
    };
    this._slideAcc = 0;
    this._slideT = 0;
    this.debug.slideCmS = 0;
    settle(0.6, true); // fill the rolling window with steady-state samples
    out.walk.slideCmS = +this.debug.slideCmS.toFixed(2);
    // C — sprint
    p.keys.add("ShiftLeft");
    settle(0.8, true);
    out.sprint = { speed: +Math.hypot(p.vel.x, p.vel.z).toFixed(3), timeScale: +this.timeScale.toFixed(3), slideCmS: 0 };
    this._slideAcc = 0;
    this._slideT = 0;
    this.debug.slideCmS = 0;
    settle(0.6, true);
    out.sprint.slideCmS = +this.debug.slideCmS.toFixed(2);
    // D — idle settle after motion
    p.keys.clear();
    settle(1.4, true);
    out.idle = { timeScale: +this.timeScale.toFixed(4), phaseErr: +this.passingErr().toFixed(4) };
    // E — swing grip against a synthetic pivot
    p.keys.clear();
    p.vel.set(0, 0, -4);
    p.swing.active = true;
    p.swing.pivot.copy(p.pos).add(_v[11].set(1.6, 4.2, -2.2));
    p.swing.ropeLen = 12;
    p.swing.ms = 0;
    settle(0.5);
    out.swing = this._swingMetrics();
    p.swing.active = false;
    if (p.rope) p.rope.visible = false;
    // F — pose hash (determinism across runs)
    out.hash = this.hashPose();
    return out;
  }

  _swingMetrics() {
    const p = this.player;
    const pivot = this.forcedPivot || p.swing.pivot;
    const eye = _v[4].set(p.pos.x, p.pos.y + EYE_Y, p.pos.z);
    const side = this.gripSide ?? this._gripSideFromGeometry();
    const hand = this.bones.hand[side].getWorldPosition(_v[7]);
    const shoulder = this.bones.shoulder[side].getWorldPosition(_v[8]);
    const toHand = _v[9].copy(hand).sub(shoulder).normalize();
    const toPivot = _v[10].copy(pivot).sub(shoulder).normalize();
    const angleDeg = (Math.acos(THREE.MathUtils.clamp(toHand.dot(toPivot), -1, 1)) * 180) / Math.PI;
    return {
      hand: side === 0 ? "l" : "r",
      armLen: +hand.distanceTo(shoulder).toFixed(3),
      angleDeg: +angleDeg.toFixed(1),
      wristToRope: +distPointSegment(hand, eye, pivot).toFixed(3),
    };
  }

  /** One ANIM-REACH line whenever a swing pose is engaged (validator input). */
  reportReach() {
    const p = this.player;
    const pivot = this.forcedPivot || (p.swing.active ? p.swing.pivot : null);
    if (!pivot || this.wSwing < 0.5) return;
    console.log(`ANIM-REACH ${JSON.stringify(this._swingMetrics())}`);
  }

  /** FNV-1a over the quantized world positions of a fixed bone subset. */
  hashPose() {
    const bones = [
      this.bones.hip,
      this.bones.spine[1],
      this.bones.head,
      this.bones.hand[0],
      this.bones.hand[1],
      this.bones.foot[0],
      this.bones.foot[1],
    ].filter(Boolean);
    let h = 2166136261;
    for (const b of bones) {
      const v = b.getWorldPosition(_v[11]);
      for (const c of [v.x, v.y, v.z]) {
        h = Math.imul(h ^ (Math.round(c * 1000) | 0), 16777619) >>> 0;
      }
    }
    return h.toString(16);
  }
}

// Player controller + rope-swing physics — ORIGINAL implementation (from-first-principles
// pendulum constraint), mirroring the control scheme documented in the RE report:
// WASD move · Shift sprint · Space jump/dive · hold E to swing · drag to aim · Esc controls.
import * as THREE from "three";

const WALK = 4.2;
const SPRINT = 7.6;
const ACCEL_GROUND = 40;
const ACCEL_AIR = 14;
const JUMP_V = 7.2;
const DIVE_V = 9.5; // Space while airborne → dive
const GRAV = 18.5;
const PLAYER_R = 0.45;
const PLAYER_H = 1.75;
const ROPE_MIN = 9;
const ROPE_MAX = 30;
const REEL_IN = 2.2; // m/s — rope shortens while swinging (pump)
const SWING_BOOST = 1.06; // tangential boost per second while held (rope pump energy)
const ATTACH_RANGE = 42;
const RESPAWN_Y = -24;
const TURN_RATE_GROUND = 9.5; // rad/s cap — a full about-face takes ~0.33 s
const TURN_RATE_SWING = 6.5; // rad/s cap while swinging (heavy body)
const TURN_DAMP = 11; // 1/s — wrap-aware yaw approach speed toward the velocity dir

export class Player {
  /**
   * @param {object} opts
   * @param {Array<{x0:number,z0:number,x1:number,z1:number,top:number}>} opts.colliders
   * @param {THREE.Vector3[]} opts.attachPoints
   * @param {THREE.Vector3} opts.spawn
   * @param {HTMLElement} opts.domHud
   */
  constructor({ colliders, attachPoints, spawn, domHud, camera, rope }) {
    this.spawn = spawn.clone();
    this.pos = spawn.clone();
    this.vel = new THREE.Vector3();
    this.yaw = Math.PI; // facing -z at spawn (adjust after load)
    this.onGround = false;
    this.keys = new Set();
    // landing impulse for the animation layer (captured once per touchdown)
    this.lastImpact = 0;
    this.justLanded = false;
    this.hud = domHud;
    this.camera = camera;
    this.colliders = colliders;

    // swing state
    this.swing = {
      active: false,
      pivot: new THREE.Vector3(),
      ropeLen: 0,
      ms: 0,
      totalMs: 0,
      justReleased: false,
    };
    this.attachPoints = attachPoints;

    // camera orbit (drag to aim)
    this.camYaw = Math.PI;
    this.camPitch = 0.32;
    this.camDist = 6.5;
    this._drag = null;

    this._attachRopeVisual(rope);

    addEventListener("keydown", (e) => {
      if (e.code === "Escape") return; // reserved for the controls sheet
      if (!this.keys.has(e.code) && e.code === "KeyE") this._tryAttach();
      this.keys.add(e.code);
      if (["Space", "KeyE", "ShiftLeft", "ShiftRight", "KeyW", "KeyA", "KeyS", "KeyD"].includes(e.code)) e.preventDefault();
    });
    addEventListener("keyup", (e) => {
      this.keys.delete(e.code);
      if (e.code === "KeyE" && this.swing.active) this._release();
    });
    addEventListener("blur", () => this.keys.clear());

    // drag to aim (mirrors the reference scheme "Drag to aim")
    addEventListener("mousedown", (e) => (this._drag = { x: e.clientX, y: e.clientY }));
    addEventListener("mouseup", () => (this._drag = null));
    addEventListener("mousemove", (e) => {
      if (!this._drag) return;
      const dx = e.clientX - this._drag.x;
      const dy = e.clientY - this._drag.y;
      this._drag = { x: e.clientX, y: e.clientY };
      this.camYaw -= dx * 0.0042;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.0034, -0.25, 1.2);
    });
    addEventListener(
      "wheel",
      (e) => {
        this.camDist = THREE.MathUtils.clamp(this.camDist + Math.sign(e.deltaY) * 0.6, 3.2, 12);
      },
      { passive: true }
    );
  }

  _attachRopeVisual(rope) {
    this.rope = rope; // THREE.Line with 2-point buffer
  }

  // ---------- swing ----------
  _tryAttach() {
    const fwd = new THREE.Vector3(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
    const eye = this.pos.clone().add(new THREE.Vector3(0, PLAYER_H * 0.85, 0));
    let best = null;
    let bestScore = -Infinity;
    for (const p of this.attachPoints) {
      const d = p.distanceTo(eye);
      if (d < 6 || d > ATTACH_RANGE) continue;
      const to = p.clone().sub(eye).normalize();
      const aheadness = to.dot(fwd);
      if (aheadness < 0.1) continue; // must be roughly ahead
      const above = p.y - eye.y;
      if (above < 2) continue; // must be above the player
      const score = aheadness * 2.2 - d / ATTACH_RANGE + above / ATTACH_RANGE * 0.8;
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    if (!best) return;
    this.swing.active = true;
    this.swing.pivot.copy(best);
    this.swing.ropeLen = THREE.MathUtils.clamp(eye.distanceTo(best) * 0.92, ROPE_MIN, ROPE_MAX);
    this.swing.ms = 0;
    // small initial pull toward the pivot keeps the attach from feeling dead
    this.vel.addScaledVector(best.clone().sub(eye).normalize(), 2.2);
  }

  _release() {
    if (!this.swing.active) return;
    this.swing.active = false;
    this.swing.justReleased = true;
    // launch: keep tangential velocity (already in this.vel), add a slight upward pop
    this.vel.y += 1.6;
    if (this.rope) this.rope.visible = false;
  }

  _ropeStep(dt) {
    const s = this.swing;
    if (!s.active) return;
    s.ms += dt * 1000;
    s.totalMs += dt * 1000;

    // integrate gravity first (caller did velocity integration), then enforce rope:
    const eye = this.pos.clone().add(new THREE.Vector3(0, PLAYER_H * 0.85, 0));
    const delta = eye.clone().sub(s.pivot);
    const dist = delta.length();

    // reel in
    s.ropeLen = Math.max(ROPE_MIN, s.ropeLen - REEL_IN * dt);

    if (dist > s.ropeLen) {
      const n = delta.multiplyScalar(1 / dist); // radial unit (pivot → player)
      // position correction onto the rope sphere
      const corr = n.clone().multiplyScalar(dist - s.ropeLen);
      this.pos.sub(corr);
      // remove radial velocity (keep tangential) → pendulum
      const radial = n.dot(this.vel);
      if (radial > 0) this.vel.addScaledVector(n, -radial);
      // gentle tangential boost = pumping the swing
      const tangent = new THREE.Vector3().crossVectors(n, new THREE.Vector3(0, 1, 0)).normalize();
      if (tangent.lengthSq() < 0.5) tangent.set(1, 0, 0);
      const dirSign = Math.sign(tangent.dot(this.vel)) || Math.sign(this.vel.x + this.vel.z) || 1;
      this.vel.addScaledVector(tangent.multiplyScalar(dirSign), SWING_BOOST * dt * this.vel.length() * 0.8);
    }

    if (this.rope) {
      this.rope.visible = true;
      const arr = this.rope.geometry.attributes.position.array;
      arr[0] = s.pivot.x; arr[1] = s.pivot.y; arr[2] = s.pivot.z;
      arr[3] = eye.x; arr[4] = eye.y; arr[5] = eye.z;
      this.rope.geometry.attributes.position.needsUpdate = true;
      this.rope.geometry.setDrawRange(0, 2);
    }
  }

  // ---------- collision ----------
  _groundHeightAt(x, z, footY) {
    // highest rooftop below footY + street level
    let best = 0;
    for (const c of this.colliders) {
      if (x > c.x0 - PLAYER_R && x < c.x1 + PLAYER_R && z > c.z0 - PLAYER_R && z < c.z1 + PLAYER_R) {
        if (c.top <= footY + 0.55 && c.top > best) best = c.top;
      }
    }
    return best;
  }

  _resolveWalls() {
    for (const c of this.colliders) {
      const inX = this.pos.x > c.x0 - PLAYER_R && this.pos.x < c.x1 + PLAYER_R;
      const inZ = this.pos.z > c.z0 - PLAYER_R && this.pos.z < c.z1 + PLAYER_R;
      if (!inX || !inZ) continue;
      const feet = this.pos.y;
      const head = this.pos.y + PLAYER_H;
      if (feet >= c.top - 0.02) continue; // standing on it
      if (head <= 0) continue;
      // push out along the least-penetration axis
      const px0 = this.pos.x - (c.x0 - PLAYER_R);
      const px1 = (c.x1 + PLAYER_R) - this.pos.x;
      const pz0 = this.pos.z - (c.z0 - PLAYER_R);
      const pz1 = (c.z1 + PLAYER_R) - this.pos.z;
      const m = Math.min(px0, px1, pz0, pz1);
      if (m === px0) { this.pos.x = c.x0 - PLAYER_R; this.vel.x = Math.min(0, this.vel.x); }
      else if (m === px1) { this.pos.x = c.x1 + PLAYER_R; this.vel.x = Math.max(0, this.vel.x); }
      else if (m === pz0) { this.pos.z = c.z0 - PLAYER_R; this.vel.z = Math.min(0, this.vel.z); }
      else { this.pos.z = c.z1 + PLAYER_R; this.vel.z = Math.max(0, this.vel.z); }
    }
  }

  // keep the camera out of buildings: shorten the boom if a sample point falls
  // inside a collider volume
  camGoalBlocked(goal, from) {
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = from.x + (goal.x - from.x) * t;
      const y = from.y + (goal.y - from.y) * t;
      const z = from.z + (goal.z - from.z) * t;
      for (const c of this.colliders) {
        if (x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1 && y < c.top) {
          // pull back to just before the hit
          const tt = Math.max(0.12, t - 0.08);
          return new THREE.Vector3(from.x + (goal.x - from.x) * tt, from.y + (goal.y - from.y) * tt, from.z + (goal.z - from.z) * tt);
        }
      }
    }
    return null;
  }

  // ---------- main step ----------
  step(dt, camYaw) {
    // input direction relative to camera
    const fwd = new THREE.Vector3(Math.sin(camYaw), 0, Math.cos(camYaw));
    const left = new THREE.Vector3(fwd.z, 0, -fwd.x);
    const dir = new THREE.Vector3();
    if (this.keys.has("KeyW")) dir.add(fwd);
    if (this.keys.has("KeyS")) dir.sub(fwd);
    if (this.keys.has("KeyA")) dir.add(left);
    if (this.keys.has("KeyD")) dir.sub(left);
    if (dir.lengthSq() > 0) dir.normalize();

    const sprint = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight");
    const target = dir.multiplyScalar(sprint ? SPRINT : WALK);
    const accel = (this.onGround || this.swing.active) ? ACCEL_GROUND : ACCEL_AIR;
    this.vel.x += THREE.MathUtils.clamp(target.x - this.vel.x, -accel * dt, accel * dt);
    this.vel.z += THREE.MathUtils.clamp(target.z - this.vel.z, -accel * dt, accel * dt);

    if (!this.onGround && this.keys.has("Space") && this.vel.y < DIVE_V && !this.swing.active) {
      this.vel.y -= DIVE_V * 1.8 * dt; // dive accelerates downward fast
    }

    // gravity
    if (!this.onGround || this.swing.active) this.vel.y -= GRAV * dt;
    if (this.swing.active && this.vel.y < -28) this.vel.y = -28; // terminal-ish

    // integrate
    this.pos.addScaledVector(this.vel, dt);
    this._ropeStep(dt);
    this._resolveWalls();

    // ground / rooftop landing
    const gh = this._groundHeightAt(this.pos.x, this.pos.z, this.pos.y);
    if (this.pos.y <= gh) {
      const wasAir = !this.onGround;
      const impactV = wasAir ? Math.max(0, -this.vel.y) : 0; // captured before the zeroing
      this.pos.y = gh;
      if (this.vel.y < 0) this.vel.y = 0;
      this.onGround = true;
      if (wasAir) {
        if (this.swing.active) this._release();
        if (impactV > 0) {
          this.lastImpact = impactV;
          this.justLanded = true; // consumed by the pose layer on its next tick
        }
      }
      // stepping onto slightly higher roofs when running (parkour flow)
    } else if (this.pos.y > gh + 0.05) {
      this.onGround = false;
    }

    // jump (buffered against coyote time)
    if (this.keys.has("Space") && this.onGround) {
      this.vel.y = JUMP_V;
      this.onGround = false;
    }

    // face movement direction — wrap-aware damped turn with a rate cap, so
    // the body reads as a body: it accelerates into the turn and can trail
    // behind sharp direction changes instead of snapping.
    const horiz = Math.hypot(this.vel.x, this.vel.z);
    if (horiz > (this.swing.active ? 1.2 : 0.6)) {
      const target = Math.atan2(this.vel.x, this.vel.z);
      let dy = target - this.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy)); // shortest way around
      const cap = (this.swing.active ? TURN_RATE_SWING : TURN_RATE_GROUND) * dt;
      this.yaw += THREE.MathUtils.clamp(dy * (1 - Math.exp(-TURN_DAMP * dt)), -cap, cap);
    }

    // fell into the void
    if (this.pos.y < RESPAWN_Y) this.respawn();

    // hud
    if (this.hud) this._hud(horiz);
  }

  respawn() {
    this.pos.copy(this.spawn);
    this.vel.set(0, 0, 0);
    if (this.swing.active) this._release();
    this.swing.active = false;
  }

  _hud(horiz) {
    const s = this.swing;
    this.hud.textContent =
      `SPEED  ${horiz.toFixed(1)} m/s\n` +
      `Y      ${this.pos.y.toFixed(1)} m\n` +
      `SWING  ${s.active ? (s.ms / 1000).toFixed(2) + " s" : "—"}   total ${(s.totalMs / 1000).toFixed(1)} s\n` +
      `${this.onGround ? "ground" : s.active ? "SWINGING — release E to launch" : "air"}`;
  }
}

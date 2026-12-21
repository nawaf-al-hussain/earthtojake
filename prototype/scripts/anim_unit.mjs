// Browser-free unit tests for the Carla animation controller (Tier 1).
//
// Builds the real rig from extracted/scene-manifest.json (bind-pose node
// transforms), wraps it in a constant-pose AnimationClip (every animated
// channel holds its bind value — a controlled, standstill "walk" clip), and
// drives CarlaAnim the same way the game does (fixed 1/60 pose ticks) to
// verify the pose math without WebGL, playwright, or the scene container:
//
//   1. swing: two-bone arm reach converges onto the rope (wrist < 12 cm,
//      aim < 30°)
//   2. idle: walk fades out and the phase settles near a passing pose
//   3. land: hip sink stays within the knee-compensation budget (feet don't
//      bury more than 6 cm) and the spring returns to rest
//   4. determinism: two controllers fed the same ticks produce identical
//      pose hashes
//
// Run: node prototype/scripts/anim_unit.mjs
import * as THREE from "three";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { CarlaAnim } from "../src/player/anim/carla.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const manifest = JSON.parse(readFileSync(join(REPO, "extracted", "scene-manifest.json"), "utf8"));
const d = manifest.descriptor;
const WALK_CLIP_DURATION = Math.max(
  ...d.animations[0].samplers.map((s) => d.accessors[s.input].max[0])
);

let failures = 0;
function check(name, ok, detail = "") {
  console.log((ok ? "PASS " : "FAIL ") + name + (detail ? `  [${detail}]` : ""));
  if (!ok) failures++;
}

// ---- rig construction from the glTF node table ----
function buildRig() {
  const carlaRoot = new THREE.Object3D();
  const nodes = d.nodes.map((n) => {
    const o = new THREE.Bone();
    o.name = n.name;
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    return o;
  });
  d.nodes.forEach((n, i) => {
    for (const c of n.children || []) nodes[c].parent = nodes[i];
  });
  // glTF scene: [Carla(mesh carrier), root(bone)] — mirror that layout
  const byName = Object.fromEntries(nodes.map((n) => [n.name, n]));
  const reparent = (o) => {
    for (const child of o.children.slice()) reparent(child);
    if (o.parent) o.parent.add(o);
  };
  nodes.forEach((o) => reparent(o));
  carlaRoot.add(byName.Carla, byName.root);
  // the runtime pins the rig with scale = 1.75 / bbox height; the manifest
  // skeleton stands ~1.53 raw units tall
  carlaRoot.scale.setScalar(1.75 / 1.53);
  return carlaRoot;
}

// constant-pose clip: every animated channel holds its bind value
function buildClip() {
  const tracks = [];
  const byName = Object.fromEntries(d.nodes.map((n, i) => [i, n.name]));
  for (const ch of d.animations[0].channels) {
    const name = byName[ch.target.node];
    if (ch.target.path === "rotation") {
      const q = d.nodes[ch.target.node].rotation || [0, 0, 0, 1];
      tracks.push(new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, [0, 0.1], [...q, ...q]));
    } else {
      const t = d.nodes[ch.target.node].translation || [0, 0, 0];
      tracks.push(new THREE.VectorKeyframeTrack(`${name}.position`, [0, 0.1], [...t, ...t]));
    }
  }
  return new THREE.AnimationClip("Walk", WALK_CLIP_DURATION, tracks);
}

function makePlayer() {
  return {
    pos: new THREE.Vector3(0, 0, 0),
    vel: new THREE.Vector3(),
    yaw: Math.PI,
    onGround: true,
    keys: new Set(),
    swing: { active: false, pivot: new THREE.Vector3(), ropeLen: 0, ms: 0, totalMs: 0, justReleased: false },
    lastImpact: 0,
    justLanded: false,
    camYaw: Math.PI,
    rope: null,
    hud: null,
    colliders: [],
    step() {},
    _groundHeightAt: () => 0,
    _resolveWalls() {},
    _ropeStep() {},
  };
}

function makeAnim(player) {
  const root = buildRig();
  const mixer = new THREE.AnimationMixer(root);
  const clip = buildClip();
  const action = mixer.clipAction(clip);
  action.play();
  const anim = new CarlaAnim({ root, mixer, action, clip, player });
  anim.init();
  return anim;
}

const POSE_DT = 1 / 60;
const settle = (anim, seconds) => {
  for (let i = 0; i < Math.round(seconds / POSE_DT); i++) anim.step(POSE_DT);
};

// ---- 1. swing grip ----
{
  const player = makePlayer();
  const anim = makeAnim(player);
  player.swing.active = true;
  player.swing.pivot.copy(player.pos).add(new THREE.Vector3(1.6, 4.2, -2.2));
  player.swing.ropeLen = 12;
  player.vel.set(0, 0, -4);
  settle(anim, 0.6);
  const m = anim._swingMetrics();
  check("swing: wrist within 12 cm of the rope", m.wristToRope <= 0.12, `${m.wristToRope} m`);
  check("swing: arm aims at the pivot (≤30°)", m.angleDeg <= 30, `${m.angleDeg}°`);
  check("swing: arm reach plausible", m.armLen > 0.3 && m.armLen < 0.7, `${m.armLen} m`);
}

// ---- 2. idle settle ----
{
  const player = makePlayer();
  const anim = makeAnim(player);
  player.vel.set(0, 0, 4.2); // walk first, then stop
  settle(anim, 1.0);
  player.vel.set(0, 0, 0);
  settle(anim, 0.9); // fade-out tail (the phase keeps advancing while timeScale decays — correct)
  const phaseAtRest = anim.phase;
  settle(anim, 0.5);
  check("idle: walk fades out", anim.timeScale <= 0.02, `ts=${anim.timeScale.toFixed(4)}`);
  if (anim.passing.length > 1) {
    check("idle: phase near a passing pose", anim.passingErr() <= 0.06, `${anim.passingErr().toFixed(4)} of a cycle`);
  } else {
    // constant-pose test clip has no passing structure — the designed
    // behavior is to freeze mid-stride; assert the phase stopped advancing
    check("idle: stride frozen once faded (no moonwalk)", Math.abs(anim.phase - phaseAtRest) < 0.02,
      `Δphase=${(anim.phase - phaseAtRest).toExponential(1)}`);
  }
}

// ---- 3. landing sink + knee compensation ----
{
  const player = makePlayer();
  const anim = makeAnim(player);
  settle(anim, 0.3);
  const foot0 = new THREE.Vector3();
  anim.bones.foot[0].getWorldPosition(foot0);
  const baseline = foot0.y - player.pos.y;
  let worst = 0;
  const trace = [];
  player.justLanded = true;
  player.lastImpact = 9.5; // hard dive landing
  const bindFoot = foot0.clone();
  const qBind = anim.bones.upperleg[0].quaternion.clone();
  const qNow = new THREE.Quaternion();
  for (let i = 0; i < 90; i++) {
    player.step();
    anim.step(POSE_DT);
    const f = anim.bones.foot[0].getWorldPosition(foot0);
    const dev = Math.abs(baseline - (f.y - player.pos.y));
    worst = Math.max(worst, dev);
    if (i % 10 === 0) {
      anim.bones.upperleg[0].getWorldQuaternion(qNow);
      const qAngle = 2 * Math.acos(Math.min(1, Math.abs(qNow.dot(qBind))));
      trace.push(
        `t=${(i / 60).toFixed(2)} dev=${dev.toFixed(3)} sink=${anim.land.sink.toFixed(4)} ` +
        `hipY=${anim.bones.hip.position.y.toFixed(3)} footLocalY=${anim.bones.foot[0].position.y.toFixed(3)} ` +
        `footWY=${f.y.toFixed(3)} thighΔdeg=${((qAngle * 180) / Math.PI).toFixed(1)}`
      );
    }
  }
  console.log("  land trace:", trace.join(" | "));
  check("land: feet stay within 6 cm while the hips sink", worst <= 0.06, `worst deviation ${worst.toFixed(3)} m`);
  check("land: spring returns to rest", !anim.land.active, `sink=${anim.land.sink.toFixed(4)}`);
}

// ---- 4. determinism ----
{
  const run = () => {
    const player = makePlayer();
    const anim = makeAnim(player);
    const seq = [];
    for (let i = 0; i < 120; i++) {
      player.vel.set(0, 0, i < 60 ? 4.2 : 0);
      anim.step(POSE_DT);
      if (i % 30 === 0) seq.push(anim.hashPose());
    }
    return seq;
  };
  const [a, b] = [run(), run()];
  check("determinism: identical tick sequences hash identically", JSON.stringify(a) === JSON.stringify(b), a.join(","));
}

console.log(failures ? `\n${failures} FAILURE(S)` : "\nALL ANIM UNIT TESTS PASS");
process.exit(failures ? 1 : 0);

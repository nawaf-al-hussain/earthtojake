// 2.5D study replica — full original rendering pipeline.
// City walls: verbatim "Windows above the avenue" shader + roomPlate atlas.
// Murals: verbatim atlas painters on wide facades (muralRect suppression).
// Post: verbatim bloom pyramid + solar light shafts + filmic composite.
// Gameplay is our own.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { generateCity } from "./world/city.js";
import { makeSky, loadSkyTextures, SUN_DIR } from "./systems/sky.js";
import { createEngine } from "./original/engine.js";
import { createSolar } from "./original/solar.js";
import { createPost } from "./original/post.js";
import { Coins } from "./systems/coins.js";
import { Player } from "./player/player.js";
import { CarlaAnim } from "./player/anim/carla.js";

const canvas = document.getElementById("scene");
const loaderEl = document.getElementById("loader");
const fill = document.getElementById("fill");
const hud = document.getElementById("hud");
const coinHud = document.getElementById("coinhud");

const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NoToneMapping; // the composite carries the filmic curve
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // composite writes final sRGB

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(44, innerWidth / innerHeight, 0.097, 7800);

// ---- shared engine: uniforms, material factory, batch builder ----
const PARAMS = new URLSearchParams(location.search);
const LOW = PARAMS.has("low");
const engine = createEngine({ renderer, low: LOW });
const u = engine.u;

// ---- solar cascades FIRST (the original builds these before the city, so
// every facade material captures the solar_* uniforms at creation) ----
const solar = createSolar(engine, scene);

// ---- city through the original facade pipeline ----
const city = generateCity({ seed: 20251225, engine });
scene.add(city.group);
if (PARAMS.has("basic")) {
  // debug: draw the city walls with a plain material
  city.group.traverse((o) => {
    if (o.isMesh && o.material && o.material.name === "Windows above the avenue") {
      o.material = new THREE.MeshBasicMaterial({ color: 0x8844ff, side: THREE.DoubleSide });
    }
  });
}
if (!PARAMS.has("nosolar")) solar.bake();

// ---- post pipeline: bloom pyramid + shafts + filmic composite ----
const post = createPost({ renderer, scene, camera, u, low: LOW });

// ---- sky (verbatim dome shader on the extracted paintings) ----
let skyMesh = null;
loadSkyTextures()
  .then((tex) => {
    skyMesh = makeSky(tex);
    scene.add(skyMesh);
  })
  .catch((err) => console.warn("sky paintings failed to load", err));

const ropeMat = new THREE.LineBasicMaterial({ color: "#ffe0b0" });
const ropeGeo = new THREE.BufferGeometry();
ropeGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3));
const rope = new THREE.Line(ropeGeo, ropeMat);
rope.frustumCulled = false;
rope.visible = false;
scene.add(rope);

// ---- player + camera + coins ----
const sunLight = new THREE.DirectionalLight(0xffb877, 2.2); // Carla + props only
sunLight.position.copy(SUN_DIR).multiplyScalar(220);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(1024, 1024);
const S = 90;
sunLight.shadow.camera.left = -S;
sunLight.shadow.camera.right = S;
sunLight.shadow.camera.top = S;
sunLight.shadow.camera.bottom = -S;
sunLight.shadow.camera.far = 900;
sunLight.shadow.bias = -0.0004;
scene.add(sunLight);
scene.add(sunLight.target);
scene.add(new THREE.HemisphereLight(0x8a7aa8, 0x3a2e50, 0.85));

const player = new Player({
  colliders: city.colliders,
  attachPoints: city.attachPoints,
  spawn: city.spawn,
  domHud: hud,
  camera,
  rope,
});
const coins = new Coins(city.coinSpots);
scene.add(coins.group);

let coinsTaken = 0;
coins.update(0, player.pos, () => {});

// ---- Carla rig ----
// Animation is owned by CarlaAnim (src/player/anim/carla.js): stride-calibrated
// walk phase on the fixed 1/60 pose clock, idle settle, root-motion
// compensation, and the procedural pose layer. main.js only pins the root.
let mixer = null;
let walkAction = null;
let carlaRoot = null;
let anim = null;

async function loadCarla() {
  const res = await fetch("/scene-container.bin");
  const n = await res.arrayBuffer();
  fill.style.width = "40%";
  const dv = new DataView(n);
  const jsonLen = dv.getUint32(0, true);
  const { paintings, descriptor } = JSON.parse(
    new TextDecoder().decode(new Uint8Array(n, 4, jsonLen))
  );
  let r = 4 + jsonLen;
  for (const [, size] of paintings) r += size;
  const buffer0 = n.slice(r);

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register((parser) => ({
    name: "scene-buffer",
    beforeRoot() {
      parser.cache.add("buffer:0", Promise.resolve(buffer0));
    },
  }));
  return loader.parseAsync(descriptor, "");
}

loadCarla()
  .then((gltf) => {
      carlaRoot = gltf.scene;
      const box = new THREE.Box3().setFromObject(carlaRoot);
      const h = box.max.y - box.min.y;
      const s = 1.75 / h;
      carlaRoot.scale.setScalar(s);
      carlaRoot.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.userData.dynamic = true; // excluded from the static bake, rendered in the actor cascade
          o.frustumCulled = false;
          if (o.material?.map) {
            o.material.map.colorSpace = THREE.SRGBColorSpace;
            o.material.map.flipY = false;
          }
        }
      });
      scene.add(carlaRoot);
      mixer = new THREE.AnimationMixer(carlaRoot);
      const clip = gltf.animations.find((a) => /walk/i.test(a.name)) || gltf.animations[0];
      if (clip) {
        walkAction = mixer.clipAction(clip);
        walkAction.play();
        walkAction.timeScale = 1; // the mixer is only ever advanced by anim.step()
        anim = new CarlaAnim({ root: carlaRoot, mixer, action: walkAction, clip, player });
        anim.init(); // resolve bones, measure passing poses + natural stride speed
      }
      Object.assign(globalThis, {
        __carla: () => ({ carlaRoot, mixer, walkAction, clip, gltf, camera, player, scene, u, post, renderer, city, anim }),
        __THREE: THREE,
        __animHash: () => (anim ? anim.hashPose() : null),
      });
      loaderEl.classList.add("done");
    })
  .catch((err) => {
      document.querySelector("#loader > div").textContent = `model failed: ${err.message}`;
      console.error(err);
  });

// ---- loop ----
const clock = new THREE.Clock();
let acc = 0;
const FIXED = 1 / 120;
let elapsed = 0;
const FREEZE = PARAMS.has("freeze");
const SHOT = PARAMS.get("shot") || "spawn";

function settle(seconds) {
  const steps = Math.round(seconds / FIXED);
  for (let i = 0; i < steps; i++) {
    player.step(FIXED, player.camYaw);
    if (carlaRoot) {
      // the rig tracks the body within the same fixed step — pose-space world
      // metrics (stride slide, rope reach) need this alignment every step
      carlaRoot.position.set(player.pos.x, player.pos.y, player.pos.z);
      carlaRoot.rotation.y = player.yaw + Math.PI;
    }
    anim && anim.step(FIXED); // poses advance on the same fixed clock
  }
}

function renderOnce() {
  if (PARAMS.has("raw")) {
    frameUniforms();
    if (!PARAMS.has("cam") && SHOT !== "city") followCamera();
    renderer.render(scene, camera);
    console.log("FREEZE-DONE-RAW");
    return;
  }
  coins.update(elapsed, player.pos, () => {
    coinsTaken++;
    coinHud.textContent = `COINS ${coinsTaken} / ${coins.count}`;
  });
  frameUniforms();
  if (!PARAMS.has("cam") && SHOT !== "city") followCamera();
  post.expose();
}

function frameUniforms() {
  u.time.value = elapsed;
  sunLight.position.copy(player.pos).addScaledVector(SUN_DIR, 220);
  sunLight.target.position.copy(player.pos);
  engine.tickLights(camera.position);
  solar.update(carlaRoot); // actor silhouette cascade (solar_active 1 -> 2)
  if (skyMesh) skyMesh.material.uniforms.time.value = elapsed;
}

function followCamera() {
  const cy = player.camYaw;
  const cp = player.camPitch;
  const dist = player.camDist * (1 + Math.hypot(player.vel.x, player.vel.z) * 0.02);
  const eye = player.pos.clone().add(new THREE.Vector3(0, 1.4, 0));
  const goal = new THREE.Vector3(
    player.pos.x - Math.sin(cy) * Math.cos(cp) * dist,
    player.pos.y + 1.6 + Math.sin(cp) * dist,
    player.pos.z - Math.cos(cy) * Math.cos(cp) * dist
  );
  const FREE_CAM = SHOT === "swing";
  const blocked = player.camGoalBlocked(goal, eye);
  if (blocked && !FREE_CAM) goal.copy(blocked);
  const camGround = Math.max(0, player._groundHeightAt(goal.x, goal.z, 1e9));
  if (!FREE_CAM) goal.y = Math.max(goal.y, camGround + 0.8);
  camera.position.copy(goal);
  camera.lookAt(player.pos.x, player.pos.y + 1.3, player.pos.z);
}

function tick() {
  const dt = Math.min(clock.getDelta(), 0.1);
  elapsed += dt;
  acc += dt;
  while (acc >= FIXED) {
    player.step(FIXED, player.camYaw);
    if (carlaRoot) {
      carlaRoot.position.set(player.pos.x, player.pos.y, player.pos.z);
      carlaRoot.rotation.y = player.yaw + Math.PI;
    }
    anim && anim.step(FIXED); // sub-steps internally at the 1/60 pose quantum
    acc -= FIXED;
  }

  coins.update(elapsed, player.pos, () => {
    coinsTaken++;
    coinHud.textContent = `COINS ${coinsTaken} / ${coins.count}`;
    coinHud.classList.add("pop");
    setTimeout(() => coinHud.classList.remove("pop"), 220);
  });

  // position/rotation.y are pinned inside the fixed loop above; .x/.z
  // (dive pitch, lean) belong to the pose layer

  frameUniforms();
  if (!PARAMS.has("cam")) followCamera();

  post.expose();
  if (!FREEZE) requestAnimationFrame(tick);
}

if (FREEZE) {
  renderer.setPixelRatio(1);
  post.resize(innerWidth, innerHeight);
  const waitModel = setInterval(() => {
    if (carlaRoot || elapsed > 20) {
      clearInterval(waitModel);
      if (SHOT === "city") {
        camera.position.set(0, 76, 30);
        camera.lookAt(0, 34, -900);
      }
      if (PARAMS.get("cam")) {
        const [cx, cy, cz, tx, ty, tz] = PARAMS.get("cam").split(",").map(Number);
        camera.position.set(cx, cy, cz);
        camera.lookAt(tx ?? 0, ty ?? 40, tz ?? 0);
      } else if (SHOT === "swing") {
        const cands = city.attachPoints
          .filter((p) => p.y > city.spawn.y + 6)
          .sort((a, b) => a.distanceTo(city.spawn) - b.distanceTo(city.spawn));
        for (const pivot of cands.slice(0, 6)) {
          player.pos.set(pivot.x + 7, pivot.y - 8, pivot.z);
          player.vel.set(0, -1.2, -7.5);
          player.camYaw = Math.PI;
          player._tryAttach();
          if (player.swing.active) {
            player.camPitch = 0.26;
            player.camDist = 9;
            settle(0.4);
            break;
          }
        }
        if (!player.swing.active) console.log("SWING-ATTACH-FAILED");
      } else {
        settle(1.0);
      }
      if (anim) {
        const POSE = PARAMS.get("pose"); // swing|air|dive|land|idle — forced state
        if (POSE) anim.debugPose(POSE);
        settle(0.35); // let forced weights / grip ramp reach full strength
        if (PARAMS.get("calibrate") === "stride") {
          const metrics = anim.runStrideCalibration();
          console.log(`CALIBRATE-JSON ${JSON.stringify(metrics)}`);
        }
        anim.reportReach();
      }
      renderOnce();
      console.log("FREEZE-DONE");
    } else {
      clock.getDelta();
    }
  }, 120);
} else {
  tick();
}

addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  post.resize(innerWidth, innerHeight);
});

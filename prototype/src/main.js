// 2.5D study replica — procedural city + swing physics (original code throughout).
// Rendering ports the original's techniques: painted-sky dome, analytical
// aerial perspective in the city shader, filmic post. Gameplay is our own.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { generateCity } from "./world/city.js";
import { makeSky, loadSkyTextures, SUN_DIR } from "./systems/sky.js";
import { makeFilmPass } from "./systems/film.js";
import { Coins } from "./systems/coins.js";
import { Player } from "./player/player.js";

const SUN_COLOR = new THREE.Color("#ffb877");
const HEMI_SKY = new THREE.Color("#8a7aa8");
const HEMI_GROUND = new THREE.Color("#3a2e50");

const canvas = document.getElementById("scene");
const loaderEl = document.getElementById("loader");
const fill = document.getElementById("fill");
const hud = document.getElementById("hud");
const coinHud = document.getElementById("coinhud");

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// the film pass carries the tone curve; keep the chain linear until OutputPass
renderer.toneMapping = THREE.NoToneMapping;

const scene = new THREE.Scene();
// light haze for the few standard-material props (Carla, coins, roof props);
// the city/sky carry the original analytical air model themselves
scene.fog = new THREE.FogExp2(0x352d4e, 0.00045);

const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.3, 4200);

const sun = new THREE.DirectionalLight(SUN_COLOR, 3.0);
sun.position.copy(SUN_DIR).multiplyScalar(220);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
const S = 120;
sun.shadow.camera.left = -S;
sun.shadow.camera.right = S;
sun.shadow.camera.top = S;
sun.shadow.camera.bottom = -S;
sun.shadow.camera.far = 900;
sun.shadow.bias = -0.0004;
scene.add(sun);
scene.add(sun.target);
scene.add(new THREE.HemisphereLight(HEMI_SKY, HEMI_GROUND, 0.95));
// soft fill that keeps the runner readable inside dark canyons (no shadows)
const actorFill = new THREE.DirectionalLight(0xffd9b8, 0.85);
actorFill.position.set(30, 42, 38);
scene.add(actorFill);
scene.add(actorFill.target);

// ---- post: bloom for the lit windows, then the film pass, then sRGB ----
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.22, 0.55, 0.85));
const filmPass = makeFilmPass();
composer.addPass(filmPass);
composer.addPass(new OutputPass());

// ---- city (built immediately; the painted sky joins when its art lands) ----
const city = generateCity();
scene.add(city.group);
scene.add(city.spawnPadLight ?? new THREE.Object3D());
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

// ---- Carla rig (extracted scene container, loaded with the container's own
//      technique: descriptor JSON + buffer 0 injected via a loader plugin) ----
let mixer = null;
let walkAction = null;
let carlaRoot = null;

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
  for (const [, size] of paintings) r += size; // skip the three WebP paintings
  const buffer0 = n.slice(r); // JPEG atlas + meshopt-compressed streams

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
      // normalize to ~1.75 m height
      const box = new THREE.Box3().setFromObject(carlaRoot);
      const h = box.max.y - box.min.y;
      const s = 1.75 / h;
      carlaRoot.scale.setScalar(s);
      carlaRoot.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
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
        walkAction.timeScale = 1;
      }
      // dev/debug hook (harmless in production)
      Object.assign(globalThis, {
        __carla: () => ({ carlaRoot, mixer, walkAction, clip, gltf, composer, camera, player, scene }),
        __THREE: THREE,
      });
      loaderEl.classList.add("done");
    })
  .catch((err) => {
      document.querySelector("#loader > div").textContent = `model failed: ${err.message}`;
      console.error(err);
  });

// ---- loop (fixed-step physics for stable rope constraint) ----
const clock = new THREE.Clock();
let acc = 0;
const FIXED = 1 / 120;
let elapsed = 0;
// ?freeze&shot=spawn|city|swing → validation mode: deterministic single render,
// then stop the loop so headless screenshots can settle (software-GL friendly).
const PARAMS = new URLSearchParams(location.search);
const FREEZE = PARAMS.has("freeze");
const SHOT = PARAMS.get("shot") || "spawn";

function settle(seconds) {
  const steps = Math.round(seconds / FIXED);
  for (let i = 0; i < steps; i++) player.step(FIXED, player.camYaw);
}

function renderOnce() {
  coins.update(elapsed, player.pos, () => {
    coinsTaken++;
    coinHud.textContent = `COINS ${coinsTaken} / ${coins.count}`;
  });
  if (carlaRoot) {
    carlaRoot.position.set(player.pos.x, player.pos.y, player.pos.z);
    carlaRoot.rotation.y = player.yaw + Math.PI;
    if (walkAction) walkAction.timeScale = player.onGround ? 1 : 0.15;
    mixer && mixer.update(FIXED);
  }
  sun.position.copy(player.pos).addScaledVector(SUN_DIR, 220);
  sun.target.position.copy(player.pos);
  actorFill.position.set(player.pos.x + 26, player.pos.y + 38, player.pos.z + 34);
  actorFill.target.position.copy(player.pos);
  if (skyMesh) skyMesh.material.uniforms.time.value = elapsed;
  filmPass.uniforms.time.value = elapsed;
  if (SHOT !== "city") followCamera();
  composer.render();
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
  const FREE_CAM = SHOT === "swing"; // staged swing shot: keep her framed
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
    acc -= FIXED;
  }

  coins.update(elapsed, player.pos, () => {
    coinsTaken++;
    coinHud.textContent = `COINS ${coinsTaken} / ${coins.count}`;
    coinHud.classList.add("pop");
    setTimeout(() => coinHud.classList.remove("pop"), 220);
  });

  if (carlaRoot) {
    carlaRoot.position.set(player.pos.x, player.pos.y, player.pos.z);
    carlaRoot.rotation.y = player.yaw + Math.PI;
    const speed = Math.hypot(player.vel.x, player.vel.z);
    if (walkAction) walkAction.timeScale = player.onGround ? THREE.MathUtils.clamp(speed / 3.4, 0.4, 2.2) : 0.15;
    mixer && mixer.update(dt);
  }

  sun.position.copy(player.pos).addScaledVector(SUN_DIR, 220);
  sun.target.position.copy(player.pos);
  actorFill.position.set(player.pos.x + 26, player.pos.y + 38, player.pos.z + 34);
  actorFill.target.position.copy(player.pos);
  if (skyMesh) skyMesh.material.uniforms.time.value = elapsed;
  filmPass.uniforms.time.value = elapsed;

  followCamera();

  composer.render();
  if (!FREEZE) requestAnimationFrame(tick);
}

if (FREEZE) {
  renderer.setPixelRatio(1);
  composer.setPixelRatio(1);
  composer.setSize(innerWidth, innerHeight);
  const waitModel = setInterval(() => {
    // wait until Carla is loaded (or 20 s cap) before staging the shot
    if (carlaRoot || elapsed > 20) {
      clearInterval(waitModel);
      if (SHOT === "city") {
        // framed like the reference vista: over the compass deck, into the sun haze
        camera.position.set(0, 76, 30);
        camera.lookAt(0, 34, -900);
      } else if (SHOT === "swing") {
        // stage a mid-swing state deterministically: pick a real attach point
        // near the spawn deck, hang below it with forward velocity, attach
        const cands = city.attachPoints
          .filter((p) => p.y > city.spawn.y + 6)
          .sort((a, b) => a.distanceTo(city.spawn) - b.distanceTo(city.spawn));
        for (const pivot of cands.slice(0, 6)) {
          // hang east of the corner over the street, swinging along -Z
          player.pos.set(pivot.x + 7, pivot.y - 8, pivot.z);
          player.vel.set(0, -1.2, -7.5);
          player.camYaw = Math.PI; // look along -Z, chase-cam behind her
          player._tryAttach();
          if (player.swing.active) {
            player.camPitch = 0.26; // keep the arc in frame while she swings up
            player.camDist = 9;
            settle(0.4); // let the pendulum establish an arc + rope visual
            break;
          }
        }
        if (!player.swing.active) console.log("SWING-ATTACH-FAILED");
      } else {
        settle(1.0); // let spawn settle onto the pad
      }
      if (mixer && walkAction) {
        // pose mid-stride so single-frame validation shots show the walk cycle
        mixer.setTime(0.8);
        carlaRoot.updateMatrixWorld(true);
      }
      renderOnce();
      console.log("FREEZE-DONE");
    } else {
      clock.getDelta(); // keep clock sane while waiting
    }
  }, 120);
} else {
  tick();
}

addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

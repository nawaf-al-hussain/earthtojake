// 2.5D study replica — procedural city + swing physics (original code throughout).
// The reference look (palette, control scheme, mechanics list) comes from the RE report;
// every line here is written from scratch for this study scaffold.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { generateCity } from "./world/city.js";
import { makeSky, makeSunSprite } from "./systems/sky.js";
import { Coins } from "./systems/coins.js";
import { Player } from "./player/player.js";

const SKY_TOP = new THREE.Color("#18152f");
const SKY_BOTTOM = new THREE.Color("#ff5367");
const SUN_COLOR = new THREE.Color("#ffe998");
const FOG_COLOR = new THREE.Color("#93466a");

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
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(FOG_COLOR, 70, 400);

const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.1, 1600);

scene.add(makeSky());

const sun = new THREE.DirectionalLight(SUN_COLOR, 3.2);
sun.position.set(-0.62, 0.34, 0.77).multiplyScalar(160);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
const S = 90;
sun.shadow.camera.left = -S;
sun.shadow.camera.right = S;
sun.shadow.camera.top = S;
sun.shadow.camera.bottom = -S;
sun.shadow.camera.far = 500;
sun.shadow.bias = -0.0004;
scene.add(sun);
scene.add(sun.target);
scene.add(new THREE.HemisphereLight(SKY_BOTTOM, SKY_TOP, 0.32));
scene.add(new THREE.AmbientLight(new THREE.Color("#5c4f6e"), 0.42));
scene.add(makeSunSprite());

// ---- city ----
const city = generateCity();
scene.add(city.group);
scene.add(city.spawnPadLight ?? new THREE.Object3D());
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

// ---- Carla rig (extracted from the reference scene container) ----
let mixer = null;
let walkAction = null;
let carlaRoot = null;
new GLTFLoader()
  .setMeshoptDecoder(MeshoptDecoder)
  .load(
    "/scene.glb",
    (gltf) => {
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
      loaderEl.classList.add("done");
    },
    (ev) => ev.total && (fill.style.width = `${(ev.loaded / ev.total) * 100}%`),
    (err) => {
      document.querySelector("#loader > div").textContent = `model failed: ${err.message}`;
      console.error(err);
    }
  );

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
  sun.position.copy(player.pos).add(new THREE.Vector3(-98, 55, 120));
  sun.target.position.copy(player.pos);
  if (SHOT !== "city") followCamera();
  renderer.render(scene, camera);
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
  const blocked = player.camGoalBlocked(goal, eye);
  if (blocked) goal.copy(blocked);
  const camGround = Math.max(0, player._groundHeightAt(goal.x, goal.z, 1e9));
  goal.y = Math.max(goal.y, camGround + 0.8);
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

  sun.position.copy(player.pos).add(new THREE.Vector3(-98, 55, 120));
  sun.target.position.copy(player.pos);

  followCamera();

  renderer.render(scene, camera);
  if (!FREEZE) requestAnimationFrame(tick);
}

if (FREEZE) {
  renderer.setPixelRatio(1);
  const waitModel = setInterval(() => {
    // wait until Carla is loaded (or 20 s cap) before staging the shot
    if (carlaRoot || elapsed > 20) {
      clearInterval(waitModel);
      if (SHOT === "city") {
        camera.position.set(260, 300, 260);
        camera.lookAt(0, 40, 0);
      } else if (SHOT === "swing") {
        // stage a mid-swing state deterministically: over the street gap east
        // of the spawn tower, moving forward, rope to the next tower corner
        const gapX = city.spawn.x + 22;
        player.pos.set(gapX, city.spawn.y + 3, city.spawn.z + 6);
        player.vel.set(7.5, -1.5, 0);
        player.camYaw = Math.PI / 2; // look toward +x
        player._tryAttach();
        if (!player.swing.active) console.log("SWING-ATTACH-FAILED");
        settle(0.55);
      } else {
        settle(1.0); // let spawn settle onto the pad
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
});

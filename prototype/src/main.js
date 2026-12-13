// 2.5D study replica — prototype scaffold (original code)
// Loads the extracted character model (extracted/scene.glb) with the meshopt
// decoder, plays the Walk clip, and drives a stub third-person controller
// mirroring the real game's control scheme: WASD + Shift sprint + Space jump.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

// Sunset palette observed on the live game
const SKY_TOP = new THREE.Color("#18152f");
const SKY_BOTTOM = new THREE.Color("#ff5367");
const SUN_COLOR = new THREE.Color("#ffe998");
const FOG_COLOR = new THREE.Color("#8a536e");

const canvas = document.getElementById("scene");
const fill = document.getElementById("fill");
const loaderEl = document.getElementById("loader");
const hud = document.getElementById("hud");

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY_BOTTOM);
scene.fog = new THREE.Fog(FOG_COLOR, 60, 420);

const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 2000);

// Lighting: one warm sun with shadows + soft hemisphere fill
const sun = new THREE.DirectionalLight(SUN_COLOR, 2.2);
sun.position.set(60, 90, -40);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -40;
sun.shadow.camera.right = 40;
sun.shadow.camera.top = 40;
sun.shadow.camera.bottom = -40;
scene.add(sun);
scene.add(new THREE.HemisphereLight(SKY_BOTTOM, SKY_TOP, 0.7));

// Placeholder rooftop pad (the real city is server-streamed; rebuild it here)
const pad = new THREE.Mesh(
  new THREE.CylinderGeometry(6, 6.5, 2, 8),
  new THREE.MeshStandardMaterial({ color: "#2b2440", roughness: 0.9, metalness: 0.15 })
);
pad.position.y = -1;
pad.receiveShadow = true;
scene.add(pad);

const grid = new THREE.GridHelper(200, 80, "#ff5367", "#3a2f4d");
grid.position.y = -2;
grid.visible = false;
scene.add(grid);

// ---- character ----
let mixer = null;
let carla = null;

new GLTFLoader()
  .setMeshoptDecoder(MeshoptDecoder)
  .load(
    "/scene.glb",
    (gltf) => {
      carla = gltf.scene;
      carla.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.frustumCulled = false;
          const m = o.material;
          if (m && m.map) {
            m.map.colorSpace = THREE.SRGBColorSpace;
            m.map.flipY = false; // glTF images are already flipped
          }
          if (m) {
            m.roughness = 0.71; // matches the original material spec
            m.metalness = 0;
          }
        }
      });
      scene.add(carla);

      mixer = new THREE.AnimationMixer(carla);
      const walk = gltf.animations.find((a) => /walk/i.test(a.name)) || gltf.animations[0];
      if (walk) mixer.clipAction(walk).play();

      loaderEl.classList.add("done");
    },
    (ev) => {
      if (ev.total) fill.style.width = `${(ev.loaded / ev.total) * 100}%`;
    },
    (err) => {
      document.querySelector("#loader div").textContent = `model failed to load: ${err.message}`;
      console.error(err);
    }
  );

// ---- stub controller (full swing physics to be ported from the report) ----
const keys = new Set();
addEventListener("keydown", (e) => keys.add(e.code));
addEventListener("keyup", (e) => keys.delete(e.code));
canvas.addEventListener("click", () => canvas.focus());

const player = {
  pos: new THREE.Vector3(0, 0, 0),
  vel: new THREE.Vector3(),
  yaw: Math.PI,
  onGround: true,
};
const WALK = 4.2; // m/s — tune against the real game
const SPRINT = 7.5;
const JUMP_V = 6.5;
const GRAV = 18;
const clock = new THREE.Clock();

function tick() {
  const dt = Math.min(clock.getDelta(), 0.05);

  const fwd = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw));
  const left = new THREE.Vector3(fwd.z, 0, -fwd.x);
  const dir = new THREE.Vector3();
  if (keys.has("KeyW")) dir.add(fwd);
  if (keys.has("KeyS")) dir.sub(fwd);
  if (keys.has("KeyA")) dir.add(left);
  if (keys.has("KeyD")) dir.sub(left);
  if (dir.lengthSq() > 0) dir.normalize();
  const speed = keys.has("ShiftLeft") || keys.has("ShiftRight") ? SPRINT : WALK;
  player.vel.x = dir.x * speed;
  player.vel.z = dir.z * speed;

  if (player.onGround && keys.has("Space")) {
    player.vel.y = JUMP_V;
    player.onGround = false;
  }
  if (!player.onGround) player.vel.y -= GRAV * dt;

  player.pos.addScaledVector(player.vel, dt);
  if (player.pos.y <= 0) {
    player.pos.y = 0;
    player.vel.y = 0;
    player.onGround = true;
  }
  if (dir.lengthSq() > 0) player.yaw = Math.atan2(dir.x, dir.z);

  if (carla) {
    carla.position.copy(player.pos);
    carla.rotation.y = player.yaw + Math.PI;
    mixer && mixer.update(dt);
  }

  // chase camera
  const camGoal = player.pos.clone().add(new THREE.Vector3(Math.sin(player.yaw) * -5, 3.2, Math.cos(player.yaw) * -5));
  camera.position.lerp(camGoal, 1 - Math.exp(-6 * dt));
  camera.lookAt(player.pos.x, player.pos.y + 1.4, player.pos.z);

  hud.textContent = `pos ${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(1)}, ${player.pos.z.toFixed(1)}  |  ${(dir.lengthSq() > 0 ? speed : 0).toFixed(1)} m/s  |  ${player.onGround ? "ground" : "air"}`;
  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}
tick();

addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

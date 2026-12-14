// Solar cascades — verbatim port of the original's An1/N$1/O$1/Znt:
// sun-space depth maps (core / city / roofs / actor) rendered with a skewed
// orthographic projection, consumed by the shader chunks as
// sampler2DShadow (sunlit()) and ray-marched for the light shafts.
// The actor cascade follows Carla each frame (solar_active = 2); before the
// rig exists it aliases the roofs depth texture (solar_active = 1), exactly
// like the original's menu state.
import * as THREE from "three";
import { E61, Ig, G, pe, se1, ie, fr, Jv1 } from "./three-shim.js";
import { B4, Gv1, S61, LN, b$ } from "./three-shim.js";

// An1 — one cascade: depth texture + skewed ortho camera + frame/draw
function makeCascade(engine, name, width, height, type = b$) {
  const { renderer, u } = engine;
  const maxTex = renderer.capabilities.maxTextureSize || 4096;
  const scale = Math.min(engine.low ? 0.5 : 1, maxTex / width, maxTex / height);
  width = Math.floor(width * scale);
  const height0 = Math.floor(height * scale);
  const depth = new E61(width, height0, type);
  depth.name = name;
  // Nearest keeps sampler2DShadow valid on software GL (SwiftShader rejects
  // linear-filtered depth textures); real GPUs behave identically here.
  depth.minFilter = depth.magFilter = B4;
  depth.compareFunction = Gv1;
  const target = new Ig(width, height0, { depthTexture: depth, format: S61 });
  const camera = new se1();
  const skew = u.solar_skew.value;
  const eye = new pe();
  const scaleV = new G();
  u[name] = { value: depth };
  u[name + "Eye"] = { value: eye };
  u[name + "Scale"] = { value: scaleV };

  // x(M, v, y, L): frame ortho frustum M x V meters, depth y; L = pixel height override
  function frame(widthM, heightM, depthM, sizePx) {
    const h = sizePx ? Math.floor(sizePx * scale) : height0;
    if (target.height !== h) {
      target.setSize(width, h);
      depth.dispose();
      depth.image.height = h;
    }
    Object.assign(camera, { left: -widthM / 2, right: widthM / 2, top: heightM / 2, bottom: -heightM / 2, near: 0, far: depthM });
    camera.updateProjectionMatrix();
    camera.projectionMatrix.elements[1] = skew * camera.projectionMatrix.elements[5];
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    scaleV.set(1 / widthM, 1 / heightM, -1 / depthM);
    eye.w = Math.max(widthM / width, heightM / h);
  }

  function draw(scene, center, lift) {
    camera.position.copy(center).addScaledVector(u.sun.value, lift);
    camera.lookAt(center);
    camera.updateMatrixWorld();
    const inv = camera.matrixWorldInverse.elements;
    eye.set(-inv[12], -inv[13] - skew * inv[12], -inv[14], eye.w);
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    try {
      renderer.autoClear = false;
      if (!target.depthTexture) target.depthTexture = depth;
      renderer.setRenderTarget(target);
      renderer.clearDepth();
      renderer.render(scene, camera);
    } finally {
      renderer.setRenderTarget(prevTarget, 0, 0);
      renderer.autoClear = prevAutoClear;
    }
  }

  function release() {
    target.depthTexture = null;
    target.dispose();
  }
  return { camera, depthTexture: depth, frame, draw, releaseTarget: release };
}

// O$1 — bounds of every solid() box tagged building/ground
export function solarBounds(engine, { expanded = false } = {}) {
  const shapes = engine.shapes;
  const min = expanded ? new G(-931, -22.2, -1272) : new G(-357, -22.2, -135);
  const max = expanded ? new G(955, 460, 1219) : new G(381, 460, 553);
  for (const { tag, x, y, z, w, h, d, yaw = 0 } of shapes) {
    if (tag !== "building" && tag !== "ground") continue;
    const a = 0.5 * Math.abs(Math.cos(yaw));
    const b = 0.5 * Math.abs(Math.sin(yaw));
    const kx = a * w + b * d;
    const kz = a * d + b * w;
    min.x = Math.min(min.x, x - kx);
    min.y = Math.min(min.y, y - h * 0.5);
    min.z = Math.min(min.z, z - kz);
    max.x = Math.max(max.x, x + kx);
    max.y = Math.max(max.y, y + h * 0.5);
    max.z = Math.max(max.z, z + kz);
  }
  const sun = engine.u.sun.value;
  const right = new THREE.Vector3(0, 1, 0).cross(sun).normalize();
  const up = new THREE.Vector3().crossVectors(sun, right).addScaledVector(right, engine.u.solar_skew.value);
  const span = max.clone().sub(min);
  const extent = (v) => Math.abs(v.x) * span.x + Math.abs(v.y) * span.y + Math.abs(v.z) * span.z;
  const ceil32 = (v) => 32 * Math.ceil(extent(v) / (0.94 * 32));
  return {
    center: max.clone().add(min).multiplyScalar(0.5),
    width: ceil32(right),
    height: ceil32(up),
    depth: Math.max(1536, extent(sun) + 320),
  };
}

// N$1 — clone the scene's shadow casters under a depth material.
// bake=true skips userData.dynamic movers; skinned/instanced meshes share
// bind matrices, skeletons and instance buffers so animation carries over.
function makeShadowScene(engine, root, pickMaterial, { dynamic } = {}) {
  const shadowRoot = new THREE.Scene();
  shadowRoot.matrixWorldAutoUpdate = false;
  root.traverseVisible((node) => {
    if (!node.isMesh || !node.castShadow) return;
    if (dynamic && node.userData.dynamic) return;
    if (!dynamic && node.userData.dynamic) return; // movers live in the actor pass
    const depthMaterial = node.customDepthMaterial ?? (Array.isArray(node.material) ? node.material.map(pickMaterial) : pickMaterial(node.material));
    let ghost;
    if (node.isSkinnedMesh) {
      ghost = new Jv1(node.geometry, depthMaterial);
      ghost.bindMatrix = node.bindMatrix;
      ghost.bindMatrixInverse = node.bindMatrixInverse;
      ghost.skeleton = node.skeleton;
      ghost.frustumCulled = false;
      ghost.boundingSphere = new THREE.Sphere();
    } else if (node.isInstancedMesh) {
      ghost = new fr(node.geometry, depthMaterial, 0);
      ghost.instanceMatrix = node.instanceMatrix;
      ghost.count = node.count;
      ghost.boundingSphere = node.boundingSphere;
    } else {
      ghost = new ie(node.geometry, depthMaterial);
    }
    ghost.matrixWorld = node.matrixWorld;
    shadowRoot.add(ghost);
  });
  return shadowRoot;
}

// Znt — create the cascades and bake the city once per build
export function createSolar(engine, scene) {
  const { u, renderer } = engine;
  const sun = u.sun.value;
  u.solar_skew.value = (sun.y * sun.x) / sun.z;

  const core = makeCascade(engine, "solar_core", 4096, 3072, LN);
  const city = makeCascade(engine, "solar_city", 4096, 1536, LN);
  const roofs = makeCascade(engine, "solar_roofs", 4096, 2816);
  const actor = makeCascade(engine, "solar_actor", 1024, 1024);
  actor.frame(3.2, 3.2, 2560);

  u.solar_active = { value: 0 };
  u.solar_low = { value: !!engine.low };
  u.solar_expanded = { value: false };

  const depthMaterial = () => {
    const m = new THREE.MeshDepthMaterial({
      depthPacking: THREE.BasicDepthPacking,
      polygonOffset: true,
      polygonOffsetFactor: 1.52,
      polygonOffsetUnits: 3,
    });
    m.colorWrite = false;
    return m;
  };
  const cutoutCache = new Map();
  const pickMaterial = (material) => {
    const { cutoutMap, cutoff = 0.42 } = material?.userData ?? {};
    if (!cutoutMap || cutoff <= 0) return engine.depthMaterial();
    if (!cutoutCache.has(material)) {
      const variant = engine.depthMaterial();
      variant.map = cutoutMap;
      variant.alphaTest = cutoff;
      cutoutCache.set(material, variant);
    }
    return cutoutCache.get(material);
  };

  function bake() {
    scene.updateMatrixWorld(true);
    const shadowScene = makeShadowScene(engine, scene, pickMaterial, { dynamic: false });
    const bounds = solarBounds(engine);
    const lift = bounds.depth / 2 + sun.dot(bounds.center);

    function renderCascade(cascade, { center, width, height }, depthM) {
      cascade.frame(width, height, depthM);
      cascade.draw(shadowScene, center, lift - sun.dot(center));
      cascade.releaseTarget();
    }

    renderCascade(core, bounds, bounds.depth);
    renderCascade(roofs, { center: new G(12, -5, 1.5), width: 112, height: 60 }, bounds.depth);
    // non-crossing build: the city map shares the core cascade
    u.solar_city.value = core.depthTexture;
    u.solar_cityEye.value.copy(u.solar_coreEye.value);
    u.solar_cityScale.value.copy(u.solar_coreScale.value);
    u.solar_axes.value.setFromMatrix4(core.camera.matrixWorldInverse);
    u.solar_expanded.value = false;
    u.solar_active.value = 1;
    // the actor cascade starts life aliased to the roofs depth map so the
    // sampler2DShadow uniforms all bind compatible textures
    u.solar_actor.value = roofs.depthTexture;
  }

  // x(g) — per-frame actor silhouette pass (solar_active 1 -> 2)
  let actorRoot = null;
  let actorGhost = null;
  const actorCenter = new G();
  function update(rig) {
    if (!u.solar_active.value) return;
    const root = rig?.root ?? rig;
    if (!root?.visible || u.night.value >= 0.999) {
      u.solar_active.value = 1;
      return;
    }
    if (actorRoot !== root) {
      actorRoot = root;
      actorGhost = makeShadowScene(engine, root, pickMaterial, { dynamic: true });
    }
    root.updateMatrixWorld();
    actorCenter.setFromMatrixPosition(root.matrixWorld);
    actorCenter.y += 0.9;
    actor.draw(actorGhost, actorCenter, 5);
    u.solar_actor.value = actor.depthTexture;
    u.solar_active.value = 2;
  }

  return { bake, update, cascades: { core, city, roofs, actor } };
}

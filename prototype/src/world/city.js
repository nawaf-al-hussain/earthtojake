// Procedural city generator — ORIGINAL code for the study replica.
// Builds a grid of blocks with rooftop-friendly buildings, merged geometry per
// material, instanced roof props, collision AABBs, swing attach points and
// coin route spots. Deterministic per seed.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { mulberry32, makeFacadeTextures } from "./textures.js";

export const CITY = {
  seed: 20251225,
  blockSize: 26,
  streetW: 12,
  grid: 13, // blocks per side (odd → downtown centered)
  parapetH: 0.9,
  parapetT: 0.35,
};

const FACADE_VARIANTS = 3; // material variants (tone shifts)

function districtHeight(rand, gx, gz, grid) {
  const center = (grid - 1) / 2;
  const d = Math.hypot(gx - center, gz - center) / center; // 0 core → 1 edge
  const core = 1 - d;
  const n = rand();
  if (core > 0.72) return 62 + n * 58; // downtown towers
  if (core > 0.45) return 34 + n * 44;
  if (core > 0.2) return 20 + n * 30;
  return 14 + n * 18;
}

function scaleBoxUVs(geo, w, h, d, windowW = 3.0, floorH = 3.4) {
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z (4 verts each, uv attr len 24)
  const uv = geo.attributes.uv;
  const rep = [
    [d / windowW, h / floorH], // +x
    [d / windowW, h / floorH], // -x
    [1, 1], // +y (roof — tiny tile, invisible under roof geo)
    [1, 1], // -y
    [w / windowW, h / floorH], // +z
    [w / windowW, h / floorH], // -z
  ];
  for (let f = 0; f < 6; f++) {
    const [ru, rv] = rep[f];
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, uv.getX(i) * ru, uv.getY(i) * rv);
    }
  }
  uv.needsUpdate = true;
}

export function generateCity({ seed = CITY.seed } = {}) {
  const rand = mulberry32(seed);
  const { blockSize, streetW, grid, parapetH, parapetT } = CITY;
  const pitch = blockSize + streetW;
  const half = (grid * pitch) / 2;
  const citySize = grid * pitch;

  const colliders = []; // {min:Vector2-like box, top} — plain objects {x0,z0,x1,z1,top}
  const attachPoints = []; // Vector3 list (roof corners)
  const coinSpots = []; // Vector3 list (gaps between roofs)
  const spawn = new THREE.Vector3(0, 0, 0);

  const facades = makeFacadeTextures(seed);
  const materials = facades.map((f, v) => {
    return new THREE.MeshStandardMaterial({
      map: f.map,
      emissiveMap: f.emissiveMap,
      emissive: new THREE.Color("#ffc27d"),
      emissiveIntensity: 1.55 - v * 0.25,
      roughness: 0.88 - v * 0.04,
      metalness: 0.05,
      color: new THREE.Color("#ffffff"),
    });
  });

  const roofMat = new THREE.MeshStandardMaterial({ color: "#6e5a64", roughness: 0.95, metalness: 0.04 });
  const parapetMat = new THREE.MeshStandardMaterial({ color: "#c9a189", roughness: 0.85 });

  const bGeos = [[], [], []]; // per facade variant
  const roofGeos = [];
  const parapetGeos = [];

  const blocks = [];
  for (let gx = 0; gx < grid; gx++) {
    for (let gz = 0; gz < grid; gz++) {
      const cx = -half + pitch / 2 + gx * pitch;
      const cz = -half + pitch / 2 + gz * pitch;
      blocks.push({ gx, gz, cx, cz });
    }
  }

  // keep the exact center block free → spawn rooftop pad
  const centerIdx = ((grid - 1) / 2) * grid + (grid - 1) / 2;

  blocks.forEach((b, idx) => {
    if (idx === centerIdx) {
      // spawn pad: flat podium tower
      const h = 64;
      const w = blockSize * 0.55;
      const geo = new THREE.BoxGeometry(w, h, w);
      scaleBoxUVs(geo, w, h, w);
      geo.translate(b.cx, h / 2, b.cz);
      bGeos[1].push(geo);
      // wide octagonal platform on top (the "spawn deck")
      const deck = new THREE.CylinderGeometry(w * 0.78, w * 0.7, 1.2, 8);
      deck.translate(b.cx, h + 0.6, b.cz);
      roofGeos.push(deck);
      colliders.push({ x0: b.cx - w / 2, x1: b.cx + w / 2, z0: b.cz - w / 2, z1: b.cz + w / 2, top: h });
      addParapet(b.cx, b.cz, w * 0.7, h + 1.2, parapetGeos);
      attachPoints.push(new THREE.Vector3(b.cx + w * 0.5, h, b.cz), new THREE.Vector3(b.cx - w * 0.5, h, b.cz));
      spawn.set(b.cx, h + 1.2, b.cz);
      addCoinsAround(b.cx, b.cz, h + 1.6, coinSpots, rand); // final y ≈ deck +1.2–1.8 → pickupable while running
      return;
    }

    const hgt = districtHeight(rand, b.gx, b.gz, grid);
    const variant = (rand() * FACADE_VARIANTS) | 0;

    // 1–2 towers per block
    const twoTowers = blockSize > 22 && rand() < 0.55;
    const towers = twoTowers ? [{ dx: -blockSize * 0.22, dz: 0, s: 0.42 }, { dx: blockSize * 0.22, dz: 0, s: 0.42 }] : [{ dx: 0, dz: 0, s: 0.82 }];

    for (const t of towers) {
      const w = blockSize * t.s * (0.85 + rand() * 0.3);
      const d = blockSize * t.s * (0.85 + rand() * 0.3);
      const h = Math.max(10, hgt * (0.75 + rand() * 0.5));
      const x = b.cx + t.dx;
      const z = b.cz + t.dz;

      const geo = new THREE.BoxGeometry(w, h, d);
      scaleBoxUVs(geo, w, h, d);
      geo.translate(x, h / 2, z);
      bGeos[variant].push(geo);

      // roof slab + parapet
      const slab = new THREE.BoxGeometry(w + 0.3, 0.5, d + 0.3);
      slab.translate(x, h + 0.25, z);
      roofGeos.push(slab);
      addParapet(x, z, w, h + 0.5, parapetGeos);

      colliders.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, top: h + 0.5 });

      // roof corners double as swing attach points
      attachPoints.push(
        new THREE.Vector3(x - w / 2, h + 0.5, z - d / 2),
        new THREE.Vector3(x + w / 2, h + 0.5, z - d / 2),
        new THREE.Vector3(x - w / 2, h + 0.5, z + d / 2),
        new THREE.Vector3(x + w / 2, h + 0.5, z + d / 2)
      );

      // coin lines toward the neighbor block if heights are friendly
      if (rand() < 0.5 && b.gx + 1 < grid) {
        const nh = hgt * 0.9;
        const gapX = x + w / 2 + streetW / 2 + 2;
        for (let i = 1; i <= 3; i++) {
          const tt = i / 4;
          coinSpots.push(new THREE.Vector3(gapX + tt * 2, Math.max(h, nh) + 1.2 + Math.sin(tt * Math.PI) * 1.6, z));
        }
      }
    }
  });

  function addParapet(x, z, w, top, sink) {
    const t = parapetT;
    const hh = parapetH;
    // 4 rails
    const rails = [
      [w / 2, hh, t, [x, top + hh / 2, z - w / 2 + t / 2], 0],
      [w / 2, hh, t, [x, top + hh / 2, z + w / 2 - t / 2], 0],
      [t, hh, w, [x - w / 2 + t / 2, top + hh / 2, z], 0],
      [t, hh, w, [x + w / 2 - t / 2, top + hh / 2, z], 0],
    ];
    for (const [sw, sh, sd, pos] of rails) {
      const g = new THREE.BoxGeometry(sw, sh, sd);
      g.translate(pos[0], pos[1], pos[2]);
      sink.push(g);
    }
  }

  function addCoinsAround(x, z, y, sink, rand) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + rand() * 0.4;
      sink.push(new THREE.Vector3(x + Math.cos(a) * 5.5, y + 0.8 + rand() * 0.6, z + Math.sin(a) * 5.5));
    }
  }

  // ---- roof props (instanced) — skip the spawn tower so the pad stays clear ----
  const centerColliders = colliders.filter((c) => Math.abs((c.x0 + c.x1) / 2) < pitch && Math.abs((c.z0 + c.z1) / 2) < pitch);
  const propColliders = colliders.filter((c) => !centerColliders.includes(c));
  const props = buildProps(rand, propColliders, attachPoints);

  // ---- merge ----
  const group = new THREE.Group();
  bGeos.forEach((geos, i) => {
    if (!geos.length) return;
    const merged = mergeGeometries(geos, false);
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, materials[i]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  });

  if (roofGeos.length) {
    const roofMesh = new THREE.Mesh(mergeGeometries(roofGeos, false), roofMat);
    roofMesh.castShadow = roofMesh.receiveShadow = true;
    group.add(roofMesh);
  }
  if (parapetGeos.length) {
    const pm = new THREE.Mesh(mergeGeometries(parapetGeos, false), parapetMat);
    pm.castShadow = pm.receiveShadow = true;
    group.add(pm);
  }
  group.add(props.group);

  // ground (texture drawn for the same world extent as the plane)
  const groundExtent = citySize * 2.2;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(groundExtent, groundExtent),
    new THREE.MeshStandardMaterial({ map: groundTex(groundExtent, blockSize, streetW, grid), roughness: 0.96 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  // water: river strip along -Z edge — catches the sunset as a warm sheen
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(groundExtent * 1.2, groundExtent * 0.3),
    new THREE.MeshStandardMaterial({
      color: "#3d4a78",
      roughness: 0.3,
      metalness: 0.65,
      emissive: new THREE.Color("#ff7a50"),
      emissiveIntensity: 0.12,
    })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, 0.05, -groundExtent / 2 - groundExtent * 0.16);
  group.add(water);

  return { group, colliders, attachPoints, coinSpots, spawn, citySize, half };
}

function groundTex(groundExtent, blockSize, streetW, grid) {
  const rand = mulberry32(CITY.seed + 17);
  const S = 2048;
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const ctx = cv.getContext("2d");

  // asphalt — violet-grey so street canyons read as cool shadow, not void
  ctx.fillStyle = "#343042";
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 5000; i++) {
    ctx.fillStyle = `rgba(255,255,255,${rand() * 0.035})`;
    ctx.fillRect(rand() * S, rand() * S, 2, 2);
    ctx.fillStyle = `rgba(10,5,20,${rand() * 0.07})`;
    ctx.fillRect(rand() * S, rand() * S, 2, 2);
  }

  const worldToPx = (v) => ((v + groundExtent / 2) / groundExtent) * S;
  const pitch = blockSize + streetW;
  const sidewalk = 2.4;
  const half = (grid * pitch) / 2;

  // sidewalk slabs per block
  for (let gx = -Math.floor(half / pitch); gx * pitch < half; gx++) {
    for (let gz = -Math.floor(half / pitch); gz * pitch < half; gz++) {
      const x0 = gx * pitch - blockSize / 2;
      const z0 = gz * pitch - blockSize / 2;
      ctx.fillStyle = "#4c4258";
      ctx.fillRect(
        worldToPx(x0 - sidewalk),
        worldToPx(z0 - sidewalk),
        ((blockSize + sidewalk * 2) / groundExtent) * S,
        ((blockSize + sidewalk * 2) / groundExtent) * S
      );
    }
  }

  // lane dashes along street centers
  ctx.strokeStyle = "rgba(255,214,150,0.55)";
  ctx.lineWidth = Math.max(2, (0.25 / groundExtent) * S);
  ctx.setLineDash([(2.2 / groundExtent) * S, (2.8 / groundExtent) * S]);
  for (let g = -Math.floor(half / pitch); g * pitch <= half; g++) {
    const c = g * pitch + blockSize / 2 + streetW / 2;
    const p = worldToPx(c);
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, S);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(S, p);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// replaced below (kept name for clarity)
function buildProps(rand, colliders, attachPoints) {
  const group = new THREE.Group();

  const tanks = [];
  const acs = [];
  const antennas = [];
  const billboards = [];

  const inR = mulberry32(rand() * 1e9 | 0);
  for (const c of colliders) {
    const w = c.x1 - c.x0;
    const d = c.z1 - c.z0;
    const cx = (c.x0 + c.x1) / 2;
    const cz = (c.z0 + c.z1) / 2;
    if (w < 8 || d < 8) continue;

    if (inR() < 0.5) tanks.push(makeTank(inR, cx, cz, c.top));
    for (let i = 0; i < 1 + ((inR() * 3) | 0); i++) acs.push(makeAC(inR, cx, cz, c.top, w, d));
    if (inR() < 0.45) antennas.push(makeAntenna(inR, cx, cz, c.top, w, d));
    if (inR() < 0.3) billboards.push(makeBillboard(inR, cx, cz, c.top, w, d));
  }

  // water towers: merged (few enough)
  if (tanks.length) {
    const geos = [];
    for (const t of tanks) {
      const barrel = new THREE.CylinderGeometry(1.5, 1.6, 2.6, 10);
      barrel.translate(t.x, t.y + 1.9, t.z);
      geos.push(barrel);
      const cone = new THREE.ConeGeometry(1.65, 0.9, 10);
      cone.translate(t.x, t.y + 3.6, t.z);
      geos.push(cone);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const leg = new THREE.BoxGeometry(0.18, 1.2, 0.18);
        leg.translate(t.x + Math.cos(a) * 1.1, t.y + 0.6, t.z + Math.sin(a) * 1.1);
        geos.push(leg);
      }
    }
    const tankMat = new THREE.MeshStandardMaterial({ color: "#9a7260", roughness: 0.88 });
    const m = new THREE.Mesh(mergeGeometries(geos, false), tankMat);
    m.castShadow = true;
    group.add(m);
  }

  // AC units + antennas: instanced
  const acGeo = new THREE.BoxGeometry(1.4, 1.0, 1.1);
  const acMat = new THREE.MeshStandardMaterial({ color: "#a09aa8", roughness: 0.65, metalness: 0.35 });
  if (acs.length) {
    const inst = new THREE.InstancedMesh(acGeo, acMat, acs.length);
    acs.forEach((t, i) => {
      _m4.makeTranslation(t.x, t.y + 0.5, t.z);
      inst.setMatrixAt(i, _m4);
    });
    inst.castShadow = true;
    group.add(inst);
  }

  const antMat = new THREE.MeshStandardMaterial({ color: "#c0c4d0", roughness: 0.55, metalness: 0.6 });
  if (antennas.length) {
    const inst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.12, 6, 5), antMat, antennas.length);
    antennas.forEach((t, i) => {
      _m4.makeTranslation(t.x, t.y + 3, t.z);
      inst.setMatrixAt(i, _m4);
    });
    inst.castShadow = true;
    group.add(inst);
    // blinking beacons
    const beaconGeo = new THREE.SphereGeometry(0.18, 8, 8);
    const beaconMat = new THREE.MeshBasicMaterial({ color: "#ff5367" });
    const beacons = new THREE.InstancedMesh(beaconGeo, beaconMat, antennas.length);
    antennas.forEach((t, i) => {
      _m4.makeTranslation(t.x, t.y + 6.05, t.z);
      beacons.setMatrixAt(i, _m4);
    });
    beacons.name = "beacons";
    group.add(beacons);
  }

  // billboards: emissive neon panels on rooftops (original mock-art), two color families
  if (billboards.length) {
    const orange = [];
    const cyan = [];
    const legGeos = [];
    for (const b of billboards) {
      const w = 5 + b.r * 3;
      const h = 2.4;
      const g = new THREE.BoxGeometry(w, h, 0.25);
      g.translate(b.x, b.y + 3.4, b.z);
      g.rotateY(b.ry);
      (b.r < 0.5 ? orange : cyan).push(g);
      for (const s of [-1, 1]) {
        const leg = new THREE.BoxGeometry(0.22, 2.2, 0.22);
        leg.translate(
          b.x + Math.cos(b.ry) * s * (w / 2 - 0.5),
          b.y + 1.1,
          b.z - Math.sin(b.ry) * s * (w / 2 - 0.5)
        );
        legGeos.push(leg);
      }
    }
    const bbMats = [
      new THREE.MeshStandardMaterial({
        color: "#2a2026",
        emissive: new THREE.Color("#ff8a5c"),
        emissiveIntensity: 1.4,
        roughness: 0.6,
      }),
      new THREE.MeshStandardMaterial({
        color: "#20242c",
        emissive: new THREE.Color("#5cd6ff"),
        emissiveIntensity: 1.4,
        roughness: 0.6,
      }),
    ];
    [orange, cyan].forEach((geos, i) => {
      if (!geos.length) return;
      const bm = new THREE.Mesh(mergeGeometries(geos, false), bbMats[i]);
      bm.castShadow = true;
      group.add(bm);
    });
    const lm = new THREE.Mesh(mergeGeometries(legGeos, false), new THREE.MeshStandardMaterial({ color: "#6e7280", metalness: 0.45, roughness: 0.6 }));
    group.add(lm);
  }

  return { group };
}

const _m4 = new THREE.Matrix4();

function makeTank(rand, cx, cz, top) {
  return { x: cx + (rand() - 0.5) * 4, y: top, z: cz + (rand() - 0.5) * 4 };
}
function makeAC(rand, cx, cz, top, w, d) {
  return {
    x: cx + (rand() - 0.5) * (w - 6),
    y: top,
    z: cz + (rand() - 0.5) * (d - 6),
  };
}
function makeAntenna(rand, cx, cz, top, w, d) {
  return {
    x: cx + (rand() - 0.5) * (w - 4),
    y: top,
    z: cz + (rand() - 0.5) * (d - 4),
  };
}
function makeBillboard(rand, cx, cz, top, w, d) {
  return {
    x: cx + (rand() - 0.5) * (w - 10),
    y: top,
    z: cz + (rand() - 0.5) * (d - 10),
    ry: rand() * Math.PI,
    r: rand(),
  };
}

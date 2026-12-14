// Procedural city — rendered through the ORIGINAL's facade pipeline:
// every wall is a quad emitted by the verbatim RH1 writer (bays / section /
// limestone / sash / structure / skylineInk attributes), drawn by the
// verbatim "Windows above the avenue" shader with the roomPlate room-atlas
// (96 painted interiors), plaster weathering and muralRect suppression.
// Gameplay contract unchanged: colliders / attachPoints / coinSpots / spawn.
import * as THREE from "three";
import { mulberry32 } from "./textures.js";
import { createEngine } from "../original/engine.js";
import { RH1, T2 } from "../original/facadeAttrs.js";
import { N61, le1, Tpt } from "../original/murals.js";

export const CITY = {
  seed: 20251225,
  blockSize: 26,
  streetW: 12,
  grid: 13, // playable core (odd → spawn deck centered)
  vistaBlocks: 44, // visual city extends far beyond the playable core
};

const PITCH = CITY.blockSize + CITY.streetW;

// districts assigned by coarse sectors around the centre (original names)
const DISTRICTS = [
  "slip", "seaport", "press", "orchestra", "college", "gardens",
  "parks", "garden", "battery", "mint", "bourse", "royal",
];

function districtAt(gx, gz) {
  const a = Math.atan2(gz, gx);
  const i = Math.floor(((a + Math.PI) / (Math.PI * 2)) * DISTRICTS.length + gx * 7 + gz * 3);
  return DISTRICTS[((i % DISTRICTS.length) + DISTRICTS.length) % DISTRICTS.length];
}

function pickType(rand, rMeters) {
  const t = rand();
  if (rMeters < 320) return t < 0.3 ? "office" : t < 0.55 ? "glass" : t < 0.78 ? "deco" : "suite";
  if (rMeters < 800) return t < 0.22 ? "office" : t < 0.4 ? "glass" : t < 0.62 ? "deco" : t < 0.82 ? "suite" : "arc";
  if (rMeters < 1300) return t < 0.3 ? "deco" : t < 0.5 ? "suite" : t < 0.72 ? "stack" : t < 0.88 ? "arc" : "mill";
  return t < 0.3 ? "home" : t < 0.5 ? "stack" : t < 0.7 ? "mill" : t < 0.85 ? "suite" : "arc";
}

function coreHeight(rand, gx, gz, grid) {
  const center = (grid - 1) / 2;
  const d = Math.hypot(gx - center, gz - center) / center;
  const core = 1 - d;
  const n = rand();
  if (core > 0.72) return 62 + n * 58;
  if (core > 0.45) return 34 + n * 44;
  if (core > 0.2) return 20 + n * 30;
  return 14 + n * 18;
}

function vistaHeight(rand, rMeters, gx, gz) {
  const t = Math.min(1, rMeters / 1900);
  const cluster = 0.62 + 0.38 * Math.sin(gx * 0.31 + 1.7) * Math.sin(gz * 0.23 - 0.6);
  let h = (18 + t * t * 120 + rand() * (34 + t * 150)) * (0.72 + 0.55 * cluster);
  if (rMeters > 620 && rand() < 0.035) h = 300 + rand() * 175; // landmark towers
  return Math.min(480, Math.max(10, h));
}

export function generateCity({ seed = CITY.seed, engine } = {}) {
  const rand = mulberry32(seed);
  return buildCity(engine ?? createEngine({}), rand);
}

export function buildCity(engine, rand) {
  const seed = CITY.seed;
  const { grid, vistaBlocks } = CITY;
  const half = (grid * PITCH) / 2;
  const citySize = grid * PITCH;

  const colliders = [];
  const attachPoints = [];
  const coinSpots = [];
  const spawn = new THREE.Vector3(0, 0, 0);

  // ------------------------------------------------------------------
  // Phase A — generate tier specs (pure data, gameplay info included)
  // ------------------------------------------------------------------
  const tiers = [];
  const coreProps = [];

  function addTier(x, z, w, d, y0, y1, type, district, seedTier) {
    tiers.push({ x, z, w, d, y0, y1, type, district, seed: seedTier | 0 });
    engine.solid(x, (y0 + y1) / 2, z, w, y1 - y0, d, { tag: "building" });
  }

  function building(x, z, w, d, h, type, district, rseed, y0 = 0) {
    let top = h, rw = w, rd = d;
    if (h > 150 && y0 === 0) {
      const t1 = h * (0.5 + rand() * 0.14);
      const t2 = h * (0.26 + rand() * 0.1);
      addTier(x, z, w, d, y0, y0 + t1, type, district, rseed);
      const w2 = Math.max(w * (0.62 + rand() * 0.14), Math.min(14, w * 0.55));
      const d2 = Math.max(d * (0.62 + rand() * 0.14), Math.min(14, d * 0.55));
      addTier(x, z, w2, d2, y0 + t1, y0 + t1 + t2, type, district, rseed ^ 0x51ab);
      if (h < 300) {
        const w3 = Math.max(w2 * 0.72, 9), d3 = Math.max(d2 * 0.72, 9);
        addTier(x, z, w3, d3, y0 + t1 + t2, h, type, district, rseed ^ 0x77e1);
        rw = w3; rd = d3;
      } else {
        rw = w2; rd = d2;
      }
      top = h;
    } else {
      addTier(x, z, w, d, y0, h, type, district, rseed);
    }
    return { top, w: rw, d: rd };
  }

  // ---- playable core ------------------------------------------------------
  const centerIdx = ((grid - 1) / 2) * grid + (grid - 1) / 2;
  for (let gx = 0; gx < grid; gx++) {
    for (let gz = 0; gz < grid; gz++) {
      const cx = -half + PITCH / 2 + gx * PITCH;
      const cz = -half + PITCH / 2 + gz * PITCH;
      const idx = gx * grid + gz;
      if (idx === centerIdx) {
        const h = 64;
        const w = CITY.blockSize * 0.55;
        building(cx, cz, w, w, h, "glass", "royal", seed ^ 0xa71e5);
        colliders.push({ x0: cx - w / 2, x1: cx + w / 2, z0: cz - w / 2, z1: cz + w / 2, top: h });
        colliders.push({ x0: cx - 10.6, x1: cx + 10.6, z0: cz - 10.6, z1: cz + 10.6, top: h + 1.2 });
        attachPoints.push(
          new THREE.Vector3(cx + 10.2, h + 1.2, cz),
          new THREE.Vector3(cx - 10.2, h + 1.2, cz),
          new THREE.Vector3(cx, h + 1.2, cz + 10.2),
          new THREE.Vector3(cx, h + 1.2, cz - 10.2)
        );
        spawn.set(cx, h + 1.2, cz);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + rand() * 0.4;
          coinSpots.push(new THREE.Vector3(cx + Math.cos(a) * 5.5, h + 2.0 + rand() * 0.6, cz + Math.sin(a) * 5.5));
        }
        continue;
      }
      const rM = Math.hypot(cx, cz);
      const district = districtAt(gx - (grid - 1) / 2, gz - (grid - 1) / 2);
      const hgt = coreHeight(rand, gx, gz, grid);
      const type = pickType(rand, rM);
      const twoTowers = CITY.blockSize > 22 && rand() < 0.55;
      const towers = twoTowers
        ? [{ dx: -CITY.blockSize * 0.22, dz: 0, s: 0.42 }, { dx: CITY.blockSize * 0.22, dz: 0, s: 0.42 }]
        : [{ dx: 0, dz: 0, s: 0.82 }];
      for (const t of towers) {
        const w = CITY.blockSize * t.s * (0.85 + rand() * 0.3);
        const d = CITY.blockSize * t.s * (0.85 + rand() * 0.3);
        const h = Math.max(10, hgt * (0.75 + rand() * 0.5));
        const x = cx + t.dx, z = cz + t.dz;
        const rseed = (seed + idx * 7919 + Math.round(x) * 131 + Math.round(z) * 77) | 0;
        const res = building(x, z, w, d, h, type, district, rseed, 0);
        colliders.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, top: res.top });
        attachPoints.push(
          new THREE.Vector3(x - w / 2, res.top, z - d / 2),
          new THREE.Vector3(x + w / 2, res.top, z - d / 2),
          new THREE.Vector3(x - w / 2, res.top, z + d / 2),
          new THREE.Vector3(x + w / 2, res.top, z + d / 2)
        );
        if (rand() < 0.5 && gx + 1 < grid) {
          const nh = hgt * 0.9;
          const gapX = x + w / 2 + CITY.streetW / 2 + 2;
          for (let i = 1; i <= 3; i++) {
            const tt = i / 4;
            coinSpots.push(new THREE.Vector3(gapX + tt * 2, Math.max(h, nh) + 1.2 + Math.sin(tt * Math.PI) * 1.6, z));
          }
        }
        if (w > 9 && d > 9) coreProps.push({ x, z, top: res.top, w, d, r: rand() });
      }
    }
  }

  // ---- vista ring ----------------------------------------------------------
  for (let gx = -vistaBlocks; gx <= vistaBlocks; gx++) {
    for (let gz = -vistaBlocks; gz <= vistaBlocks; gz++) {
      if (gx >= -(grid - 1) / 2 && gx <= (grid - 1) / 2 && gz >= -(grid - 1) / 2 && gz <= (grid - 1) / 2) continue;
      const cx = -half + PITCH / 2 + gx * PITCH;
      const cz = -half + PITCH / 2 + gz * PITCH;
      const rM = Math.hypot(cx, cz);
      if (rM > vistaBlocks * PITCH * 0.98) continue;
      const edgeT = rM / (vistaBlocks * PITCH);
      if (edgeT > 0.82 && rand() < 0.5) {
        const bw = 30 + rand() * 26, bd = 30 + rand() * 26;
        const bh = 220 + rand() * 260;
        const bx = cx + (rand() - 0.5) * 8, bz = cz + (rand() - 0.5) * 8;
        building(bx, bz, bw, bd, bh, "office", "mint", (seed + gx * 73856093) ^ (gz * 19349663));
        continue;
      }
      if (rand() < 0.08) continue;
      const district = districtAt(gx, gz);
      const type = pickType(rand, rM);
      const n = rand() < 0.45 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const w = CITY.blockSize * (n === 2 ? 0.4 : 0.8) * (0.85 + rand() * 0.3);
        const d = CITY.blockSize * (n === 2 ? 0.4 : 0.8) * (0.85 + rand() * 0.3);
        const h = vistaHeight(rand, rM, gx, gz);
        const x = cx + (n === 2 ? (i === 0 ? -1 : 1) * CITY.blockSize * 0.22 : 0) + (rand() - 0.5) * 4;
        const z = cz + (rand() - 0.5) * 4;
        const rseed = (seed + Math.round(cx) * 73856093 ^ Math.round(cz) * 19349663) | 0;
        building(x, z, w, d, h, type, district, rseed);
      }
    }
  }

  // ------------------------------------------------------------------
  // Phase B — mural walls: wide, low-rise, street-facing south elevations
  // (adaptation of the original's Yht chooser; the atlas painters, UV
  // layout, fresco material and muralRect encoding are the original's)
  // ------------------------------------------------------------------
  const muralNames = ["heron", "canvas", "eye", "salt", "rent", "coral"];
  const murals = [];
  {
    const pool = tiers.filter((t) => {
      if (t.type === "glass" || t.type === "office") return false;
      if (t.y0 !== 0 || t.y1 < 24 || t.y1 > 96) return false;
      return t.w >= 15 && t.d >= 12;
    });
    pool.sort(
      (a, b) =>
        Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z) ||
        b.w * b.y1 - a.w * a.y1
    );
    const chosen = [];
    for (const t of pool) {
      const tooClose = chosen.some((c) => Math.hypot(c.x - t.x, c.z - t.z) < 90);
      if (!tooClose) chosen.push(t);
      if (chosen.length >= muralNames.length) break;
    }
    for (let i = 0; i < chosen.length; i++) {
      const t = chosen[i];
      const name = muralNames[i % muralNames.length];
      const cell = N61[name];
      if (!cell) continue;
      // south elevation: outward normal +Z, spans X
      const face = {
        x: t.x, z: t.z + t.d / 2,
        nx: 0, nz: 1,
        width: t.w,
        base: 0, top: t.y1,
        seed: t.seed ^ 0x2f,
        m: {
          type: t.type, seed: t.seed, color: 0x9a9a9a, district: t.district,
          ground: false, shop: false, top: t.y1,
          points: [
            [t.x - t.w / 2, t.z - t.d / 2],
            [t.x + t.w / 2, t.z - t.d / 2],
            [t.x + t.w / 2, t.z + t.d / 2],
            [t.x - t.w / 2, t.z + t.d / 2],
          ],
        },
      };
      const layout = T2(face);
      if (!layout || !layout.rows || layout.cols < 2) continue;
      const aspect = cell.w / cell.h;
      let cols = Math.max(2, Math.round((layout.w * 0.86) / layout.w) && Math.min(layout.cols - 1, Math.max(2, Math.round(layout.cols * 0.62))));
      let rows = Math.max(2, Math.min(layout.rows - 1, Math.max(2, Math.round(cols / aspect * (layout.w / layout.h)))));
      if (rows < 2) rows = 2;
      const rectW = cols * layout.w;
      const rectH = rows * layout.h;
      const x0 = -t.w / 2 + (t.w - rectW) / 2;
      const y0 = layout.y0 + 1.3;
      const y1 = Math.min(y0 + rectH, t.y1 - 2.6);
      face.muralRect = [x0 + 0.012, y0, x0 + rectW - 0.012, y1];
      face.mural = true;
      face.art = true;
      murals.push({ face, tier: t, name, cell, cols, rows, layout, x0, y0, rectW, rectH: y1 - y0 });
    }
  }

  // ------------------------------------------------------------------
  // Phase C — emit geometry through the verbatim pipelines
  // ------------------------------------------------------------------
  const facade = RH1(engine);
  const walls = new engine.Batch();
  const baseBatch = new engine.Batch();
  // our mass points are world-space; the verbatim recorder adds the block
  // origin (m.x/m.z), so record against a zero block
  const ZERO_BLOCK = { x: 0, z: 0 };

  for (const t of tiers) {
    const mass = {
      type: t.type, seed: t.seed, color: 0x9a9a9a, district: t.district,
      ground: false, shop: false, top: t.y1,
      points: [
        [t.x - t.w / 2, t.z - t.d / 2],
        [t.x + t.w / 2, t.z - t.d / 2],
        [t.x + t.w / 2, t.z + t.d / 2],
        [t.x - t.w / 2, t.z + t.d / 2],
      ],
    };
    // normals (the original's nx/nz are the outward normal):
    // south (+Z) spans X, north (-Z) spans X, east (+X) spans Z, west (-X) spans Z
    const faces = [
      { x: t.x, z: t.z + t.d / 2, nx: 0, nz: 1, width: t.w, base: t.y0, top: t.y1, seed: t.seed ^ (0x9e37 * 1) },
      { x: t.x, z: t.z - t.d / 2, nx: 0, nz: -1, width: t.w, base: t.y0, top: t.y1, seed: t.seed ^ (0x9e37 * 2) },
      { x: t.x + t.w / 2, z: t.z, nx: 1, nz: 0, width: t.d, base: t.y0, top: t.y1, seed: t.seed ^ (0x9e37 * 3) },
      { x: t.x - t.w / 2, z: t.z, nx: -1, nz: 0, width: t.d, base: t.y0, top: t.y1, seed: t.seed ^ (0x9e37 * 4) },
    ];
    for (const f of faces) {
      f.m = mass;
      const mural = murals.find((mu) => mu.tier === t && f.nz === 1);
      if (mural && f.nz === 1) {
        f.muralRect = mural.face.muralRect;
        f.mural = true;
        f.art = true;
      }
      facade.wall(f, walls, mass);
      engine.avenue.record(ZERO_BLOCK, mass);
    }
    // roof plate
    const tone = ((t.seed >>> 4) & 31) / 31;
    const roofCol =
      (Math.round(0x2a + tone * 14) << 16) | (Math.round(0x27 + tone * 10) << 8) | Math.round(0x36 + tone * 12);
    const x0 = t.x - t.w / 2, x1 = t.x + t.w / 2, z0 = t.z - t.d / 2, z1 = t.z + t.d / 2;
    baseBatch.quad(
      [x0, t.y1, z1], [x1, t.y1, z1], [x1, t.y1, z0], [x0, t.y1, z0],
      { color: roofCol, kind: "tar" },
    );
  }

  // fresco quads (mural atlas via the original le1 layout)
  const fresco = new engine.Batch();
  for (const mu of murals) {
    const { tier: t, name, layout } = mu;
    const yaw = 0; // south elevation
    fresco.push(t.x, 0, t.z, yaw);
    const centerAcross = mu.x0 + mu.rectW / 2 - t.w / 2; // across, from face centre
    const centerUp = mu.y0 + mu.rectH / 2;
    le1(
      fresco, name,
      centerAcross, centerUp,
      t.d / 2 + 0.014,
      mu.rectW, mu.rectH,
      { kind: t.type === "home" || t.type === "mill" || t.type === "stack" ? "brick" : "stone", glow: -0.265, ao: 1 },
    );
    fresco.pop();
  }

  // ---- base batch: streets (roof quads were emitted into baseBatch above) ----
  const groundExtent = vistaBlocks * PITCH * 2.1;
  baseBatch.quad(
    [-groundExtent, 0, groundExtent], [groundExtent, 0, groundExtent],
    [groundExtent, 0, -groundExtent], [-groundExtent, 0, -groundExtent],
    { color: 0x1b1c2e, kind: "asphalt" },
  );

  // ---- street lanterns (lantern[] uniforms + boroughLight bake) ----
  const lampColors = [0x35b5dc, 0xacc0ff, 0xff8c56, 0x8cff9e, 0xffc07a, 0xff5f68];
  for (let gx = -4; gx <= 4; gx++) {
    for (let gz = -4; gz <= 4; gz++) {
      if ((gx + gz) % 2) continue;
      const lx = gx * PITCH + PITCH * 0.5;
      const lz = gz * PITCH + PITCH * 0.5;
      const c = lampColors[Math.abs(gx * 3 + gz * 7) % lampColors.length];
      engine.light(lx, 6.4, lz, 9, c, 0.82);
    }
  }

  // ---- meshes --------------------------------------------------------------
  const wallGeo = walls.geometry();
  facade.finish({ geometry: wallGeo }); // verbatim finish expects a .geometry holder
  const wallMesh = new THREE.Mesh(wallGeo, facade.material);
  wallMesh.frustumCulled = false;
  wallMesh.castShadow = true; // static solar bake

  const baseMat = engine.material({ name: "Roofs and streets" });
  const baseMesh = new THREE.Mesh(baseBatch.geometry(), baseMat);
  baseMesh.frustumCulled = false;
  baseMesh.castShadow = true;

  const frescoMat = engine.material({
    name: "Signwriters and murals",
    map: frescoAtlasTexture(),
    bend: "tubeWidth=vUv.x; if(surface.x>14.5) vUv=vec2(.002,.998);",
    bendDecl: "varying float tubeWidth;",
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    alphaTest: 0.035,
  });
  const frescoMesh = new THREE.Mesh(fresco.geometry(), frescoMat);
  frescoMesh.frustumCulled = false;
  frescoMesh.renderOrder = 1;

  const group = new THREE.Group();
  group.add(wallMesh);
  group.add(baseMesh);
  group.add(frescoMesh);

  return { group, colliders, attachPoints, coinSpots, spawn, citySize, half, engine };
}

function frescoAtlasTexture() {
  const tex = Tpt();
  const t = new THREE.CanvasTexture(tex);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  return t;
}

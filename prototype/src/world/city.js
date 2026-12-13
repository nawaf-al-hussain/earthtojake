// Procedural city — rebuilt to match the original game's techniques:
// building families & district wash palettes from the original tables,
// procedural bay/window facades drawn in a custom shader (warm amber /
// cold lit rooms, glass towers, masonry banding), and the original's
// analytical aerial-perspective air shader applied to every surface.
// Gameplay contract unchanged: colliders / attachPoints / coinSpots / spawn.
import * as THREE from "three";
import { mulberry32 } from "./textures.js";
import { FAMILIES, hashFamily, stoneMetal, districtWash } from "./palette.js";
import { SUN_DIR, AIR_GLSL } from "../systems/sky.js";

export const CITY = {
  seed: 20251225,
  blockSize: 26,
  streetW: 12,
  grid: 13, // playable core (odd → spawn deck centered)
  vistaBlocks: 44, // visual city extends far beyond the playable core
  parapetH: 0.9,
  parapetT: 0.35,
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

// ---- geometry emitter ---------------------------------------------------
// attributes: aCard(vec2) aBays(vec4: cols,rows,bayW,floorH) aKind(float)
//             aStone(vec3) aWash(vec3) aRand(vec4)
function makeEmitter() {
  const pos = [];
  const nrm = [];
  const card = [];
  const bays = [];
  const kind = [];
  const stone = [];
  const wash = [];
  const win = [];
  const rnd = [];
  const idx = [];
  let v = 0;

  function quad(p0, p1, p2, p3, n, c0, c1, c2, c3, A) {
    for (const p of [p0, p1, p2, p3]) {
      pos.push(p[0], p[1], p[2]);
      nrm.push(n[0], n[1], n[2]);
    }
    card.push(...c0, ...c1, ...c2, ...c3);
    for (let i = 0; i < 4; i++) {
      bays.push(A.cols, A.rows, A.ww, A.fh);
      kind.push(A.kind);
      stone.push(A.stone[0], A.stone[1], A.stone[2]);
      wash.push(A.wash[0], A.wash[1], A.wash[2]);
      win.push(A.winW ?? 1.6, A.winH ?? 1.7, A.sill ?? 0.9);
      rnd.push(A.rand0, A.rand1, A.rand2, A.rand3);
    }
    idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
    v += 4;
  }

  // one box: 4 facades + roof, bay-grid mapped like the original walls
  function box(x, z, w, d, y0, y1, fam, A, windowed = true) {
    const kindId = fam[0];
    const bayW = fam[1];
    const floorH = fam[2];
    const glass = kindId === 6 || kindId === 7;
    const mk = (cols, span) => {
      const rows = Math.max(1, Math.round((y1 - y0) / floorH));
      const bayWm = span / cols;
      const floorHm = (y1 - y0) / rows;
      // window proportions from the family tone pair picked by the seed
      const t = A.tonePick ?? 0;
      const wFrac = Math.min(0.96, fam[5 + t * 2]);
      const hFrac = Math.min(0.9, fam[6 + t * 2]);
      return {
        ...A,
        kind: !windowed ? 0 : glass ? 2 : 1,
        cols,
        rows,
        ww: bayWm,
        fh: floorHm,
        winW: bayWm * wFrac,
        winH: floorHm * hFrac,
        sill: Math.max(0.55, (floorHm - floorHm * hFrac) * 0.56),
      };
    };
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
    const colsW = Math.max(1, Math.round(w / bayW));
    const colsD = Math.max(1, Math.round(d / bayW));

    quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1],
      [0, 0], [colsW, 0], [colsW, mk(0, 0).rows], [0, mk(0, 0).rows], mk(colsW, w));
    quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1],
      [0, 0], [colsW, 0], [colsW, mk(0, 0).rows], [0, mk(0, 0).rows], mk(colsW, w));
    quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0],
      [0, 0], [colsD, 0], [colsD, mk(0, 0).rows], [0, mk(0, 0).rows], mk(colsD, d));
    quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0],
      [0, 0], [colsD, 0], [colsD, mk(0, 0).rows], [0, mk(0, 0).rows], mk(colsD, d));

    const roof = { ...A, kind: 0, cols: 1, rows: 1, ww: 1, fh: 1 };
    quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0],
      [0, 0], [1, 0], [1, 1], [0, 1], roof);
  }

  // flat quad on the ground (streets-of-light water / plazas)
  function flat(x0, z0, x1, z1, y, A) {
    const roof = { ...A, kind: 0, cols: 1, rows: 1, ww: 1, fh: 1 };
    quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0],
      [0, 0], [1, 0], [1, 1], [0, 1], roof);
  }

  function build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute("aCard", new THREE.Float32BufferAttribute(card, 2));
    g.setAttribute("aBays", new THREE.Float32BufferAttribute(bays, 4));
    g.setAttribute("aKind", new THREE.Float32BufferAttribute(kind, 1));
    g.setAttribute("aStone", new THREE.Float32BufferAttribute(stone, 3));
    g.setAttribute("aWash", new THREE.Float32BufferAttribute(wash, 3));
    g.setAttribute("aWin", new THREE.Float32BufferAttribute(win, 3));
    g.setAttribute("aRand", new THREE.Float32BufferAttribute(rnd, 4));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }

  return { quad, box, flat, build };
}

// ---- facade shader ------------------------------------------------------
const CITY_VERT = /* glsl */ `
attribute vec2 aCard;
attribute vec4 aBays;
attribute float aKind;
attribute vec3 aStone;
attribute vec3 aWash;
attribute vec3 aWin;
attribute vec4 aRand;
varying vec2 vCard;
varying vec2 vBaySize;
varying vec2 vBays;
varying float vKind;
varying vec3 vStone;
varying vec3 vWash;
varying vec3 vWin;
varying vec4 vRand;
varying vec3 vNormal;
varying vec3 vWorld;
void main() {
  vCard = aCard;
  vBaySize = aBays.zw;
  vBays = aBays.xy;
  vKind = aKind;
  vStone = aStone;
  vWash = aWash;
  vWin = aWin;
  vRand = aRand;
  vNormal = normal;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const CITY_FRAG = /* glsl */ `
precision highp float;
uniform vec3 sun;
uniform float night;
varying vec2 vCard;
varying vec2 vBaySize;
varying vec2 vBays;
varying float vKind;
varying vec3 vStone;
varying vec3 vWash;
varying vec3 vWin;
varying vec4 vRand;
varying vec3 vNormal;
varying vec3 vWorld;
${AIR_GLSL}

float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float hash13(vec3 p) {
  vec3 q = fract(p * vec3(.1031, .1030, .0973));
  q += dot(q, q.zyx + 31.32);
  return fract((q.x + q.y) * q.z);
}

void main() {
  vec3 N = normalize(vNormal);
  float reach = length(vWorld - cameraPosition);

  // ---- surface lighting model (matches the original's wall response) ----
  float sunward = max(dot(N, sun), 0.0);
  float up = N.y * .5 + .5;
  vec3 irradiance = mix(vec3(.07, .08, .17), vec3(.125, .135, .24), up);
  vec3 sunColor = vec3(1.35, .62, .30);
  vec3 bounce = vec3(.075, .04, .03);
  float grade = smoothstep(-.4, 1.0, vCard.y / max(1.0, vBays.y));
  vec3 tone = mix(vec3(.55, .59, .78), vec3(.98, .97, .95), grade * .92);

  vec3 stone = vStone;
  vec3 wash = vWash;
  vec3 lit;

  if (vKind < 0.5) {
    // ---- roofs / ground plates: dark gravel with a soft wash ----
    vec3 roofCol = vec3(.105, .098, .135) + wash * .055;
    lit = roofCol * (irradiance * .95 + sunColor * sunward * .8) + bounce * .12;
    lit *= tone;
  } else {
    // ---- district group wash (whole blocks drift warm/cool, original mix) ----
    vec3 group = mix(vec3(.027, .151, .307), vec3(.543, .148, .126), vRand.x);
    vec3 body = mix(wash, group, .39);
    vec3 pigment = stone;
    bool glassTower = vKind > 1.5;
    if (glassTower) {
      pigment = vec3(.105, .128, .245) + wash * vec3(.11, .12, .16);
      float crown = smoothstep(154., 245., vWorld.y);
      pigment += vec3(.04, .037, .06) * crown;
    }

    // ---- bay / window grid (procedural, as in the original facades) ----
    vec2 bayQ = (fract(vCard) - vec2(.5, 0.0)) * vBaySize;
    float windowW = vWin.x;
    float windowH = vWin.y;
    float sill = vWin.z;
    vec2 cell = floor(vCard);
    float wn = hash13(vec3(cell, vRand.x * 911.0));

    // masonry: pilaster strip + storey band shadowing
    float pier = abs(bayQ.x) / max(1e-3, vBaySize.x * .5);
    float band = 1.0 - .16 * smoothstep(.78, .97, fract(vCard.y)) * (glassTower ? 0.2 : 1.0);
    float pilaster = 1.0 + (glassTower ? 0.0 : .12 * smoothstep(.86, 1.0, pier));

    // wall base colour with weathering
    float weather = (hash13(vec3(floor(vWorld.xz * .5), 3.0)) - .5) * .18
                  + (hash12(floor(vWorld.xz)) - .5) * .1;
    vec3 wallCol = mix(pigment, body, .22 + .2 * vRand.w);
    wallCol *= (1.0 + weather);
    wallCol *= band * pilaster;
    wallCol *= 1.0 - .22 * (1.0 - smoothstep(.31, .94, (vBays.y - vCard.y))); // eave shadow
    vec3 wall = wallCol * (irradiance + sunColor * sunward) + bounce * .5;

    vec3 col = wall;

    if (glassTower) {
      // glass box: ribbon glazing, slab shadows, occasional lit floors
      float slab = smoothstep(.86, .97, fract(vCard.y));
      vec3 glassSky = mix(vec3(.383, .36, .639), vec3(.72, .42, .496),
        pow(clamp(dot(normalize(vec2(N.x, N.z)), normalize(sun.xz)) * .5 + .5, 0., 1.), 2.0));
      glassSky = mix(glassSky, vec3(.54, .629, .825), up * .5);
      vec3 glazing = pigment * (irradiance * .5 + sunColor * sunward * .45) + glassSky * (.10 + .09 * up);
      float floorLit = step(.86, hash13(vec3(cell.y, vRand.y * 417.0, 7.0)));
      vec3 officeGlow = vec3(.60, .74, 1.0) * floorLit * smoothstep(.1, .5, fract(vCard.y)) * .45;
      col = mix(glazing * .85, wallCol * .82, slab);
      col += officeGlow * (1.0 - slab);
    } else {
      // punched windows: lit rooms (amber/cold) or dark glass
      float extW = windowW * .5;
      float extH = windowH * .5;
      float qx = abs(bayQ.x);
      float qy = bayQ.y - sill - extH;
      float aperture = step(qx, extW) * step(abs(qy), extH);
      float inner = step(qx, extW - .07) * step(abs(qy), extH - .07);
      float reveal = aperture * (1.0 - inner);
      float roll = wn;
      float amberP = .30 + .16 * vRand.z;
      float coldP = .07;
      vec3 room = vec3(0.0);
      if (roll < amberP) {
        vec3 amber = mix(vec3(1.61, .593, .18), vec3(1.62, 1.092, .614), fract(wn * 43.7));
        room = amber * (0.34 + 0.48 * fract(wn * 91.3));
      } else if (roll < amberP + coldP) {
        vec3 cold = mix(vec3(.395, .576, 1.237), vec3(.549, 1.331, 1.62), fract(wn * 17.9));
        room = cold * (0.16 + 0.26 * fract(wn * 61.7));
      } else {
        // dark glass with a whisper of sky reflection
        room = pigment * .3 + vec3(.13, .16, .30) * (.16 + .22 * up);
      }
      // lamp: a warm core near the top of each lit room
      room += vec3(1.0, .74, .44) * .16 * smoothstep(.2, .55, qy + extH) * step(roll, amberP);
      vec3 winCol = room * (irradiance * .15 + .95) + sunColor * sunward * .05;
      col = mix(wall, winCol, aperture);
      col += stone * reveal * (irradiance * .6 + sunColor * sunward * .8) * .8; // jamb light
    }

    // ---- distance: windows dissolve into lit strokes, walls drift to wash ----
    float vista = smoothstep(500., 1300., reach);
    vec3 distant = body * (irradiance + sunColor * sunward * .8) + bounce * .3;
    float cityGlow = smoothstep(120., 900., reach) * (.04 + .05 * vRand.z);
    distant += vec3(1.0, .55, .26) * cityGlow * (0.4 + 0.6 * fract(vRand.y * 13.7));
    col = mix(col, distant, vista * .4);
    lit = col * tone;
  }

  // ---- aerial perspective (original air shader) ----
  vec3 outCol = air(lit, vWorld);
  gl_FragColor = vec4(outCol, 1.0);
}
`;

// shared world uniforms (sun direction / night phase) — also fed to the sky
export const WORLD_UNIFORMS = {
  sun: { value: SUN_DIR.clone() },
  night: { value: 0.0 },
};

export function generateCity({ seed = CITY.seed } = {}) {
  const rand = mulberry32(seed);
  const { grid, vistaBlocks } = CITY;
  const half = (grid * PITCH) / 2;
  const citySize = grid * PITCH;

  const colliders = [];
  const attachPoints = [];
  const coinSpots = [];
  const spawn = new THREE.Vector3(0, 0, 0);

  const E = makeEmitter();
  const famOf = (type) => FAMILIES[type] ?? FAMILIES.blank;

  function building(x, z, w, d, h, type, district, rseed, y0 = 0, capSlab = false) {
    const fam = famOf(type);
    const fseed = hashFamily(rseed);
    const { stone, metal } = stoneMetal(type, fseed, 0x9a9a9a);
    const wash = districtWash(district, fseed, 0x9a9a9a);
    const DYE = 0.36; // deepen the raw palette into the evening's value range
    const A = {
      stone: [(((stone >> 16) & 255) / 255) * DYE, (((stone >> 8) & 255) / 255) * DYE, ((stone & 255) / 255) * DYE],
      wash: [(((wash >> 16) & 255) / 255) * DYE, (((wash >> 8) & 255) / 255) * DYE, ((wash & 255) / 255) * DYE],
      tonePick: (fseed >>> 26) & 3,
      rand0: ((fseed >>> 8) & 255) / 255,
      rand1: ((fseed >>> 16) & 255) / 255,
      rand2: ((fseed >>> 20) & 255) / 255,
      rand3: ((fseed >>> 24) & 255) / 255,
    };
    let top = h, rw = w, rd = d;
    // setback tiers for tall towers — richer silhouette like the original skyline
    if (h > 150 && y0 === 0) {
      const t1 = h * (0.5 + rand() * 0.14);
      const t2 = h * (0.26 + rand() * 0.1);
      E.box(x, z, w, d, y0, y0 + t1, fam, A);
      const w2 = Math.max(w * (0.62 + rand() * 0.14), Math.min(14, w * 0.55));
      const d2 = Math.max(d * (0.62 + rand() * 0.14), Math.min(14, d * 0.55));
      E.box(x, z, w2, d2, y0 + t1, y0 + t1 + t2, fam, A);
      if (h < 300) {
        const w3 = Math.max(w2 * 0.72, 9), d3 = Math.max(d2 * 0.72, 9);
        E.box(x, z, w3, d3, y0 + t1 + t2, h, fam, A);
        rw = w3; rd = d3;
      } else {
        rw = w2; rd = d2;
      }
      top = h;
    } else {
      E.box(x, z, w, d, y0, h, fam, A);
    }
    // roof cap slab (walkable parapet lip for playable-core roofs)
    if (capSlab) {
      E.box(x, z, w + 0.6, d + 0.6, h, h + 0.5, fam, A, false);
      top = h + 0.5;
    }
    return { top, w: rw, d: rd };
  }

  // ---- playable core (identical layout contract to the first prototype) ----
  const centerIdx = ((grid - 1) / 2) * grid + (grid - 1) / 2;
  const coreProps = [];
  for (let gx = 0; gx < grid; gx++) {
    for (let gz = 0; gz < grid; gz++) {
      const cx = -half + PITCH / 2 + gx * PITCH;
      const cz = -half + PITCH / 2 + gz * PITCH;
      const idx = gx * grid + gz;
      if (idx === centerIdx) {
        const h = 64;
        const w = CITY.blockSize * 0.55;
        building(cx, cz, w, w, h, "glass", "royal", seed ^ 0xa71e5);
        // octagonal observation deck (the compass pad) — drawn below via props
        colliders.push({ x0: cx - w / 2, x1: cx + w / 2, z0: cz - w / 2, z1: cz + w / 2, top: h });
        // deck collider (square, just inside the octagon rim)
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
        const res = building(x, z, w, d, h, type, district, rseed, 0, true);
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

  // ---- vista ring: the extended city (no colliders, pure skyline) ----
  const nearProps = [];
  for (let gx = -vistaBlocks; gx <= vistaBlocks; gx++) {
    for (let gz = -vistaBlocks; gz <= vistaBlocks; gz++) {
      if (gx >= -(grid - 1) / 2 && gx <= (grid - 1) / 2 && gz >= -(grid - 1) / 2 && gz <= (grid - 1) / 2) continue;
      const cx = -half + PITCH / 2 + gx * PITCH;
      const cz = -half + PITCH / 2 + gz * PITCH;
      const rM = Math.hypot(cx, cz);
      if (rM > vistaBlocks * PITCH * 0.98) continue;
      // backdrop ring: silhouette towers at the city edge, fully hazed
      const edgeT = rM / (vistaBlocks * PITCH);
      if (edgeT > 0.82 && rand() < 0.5) {
        const bw = 30 + rand() * 26, bd = 30 + rand() * 26;
        const bh = 220 + rand() * 260;
        const bx = cx + (rand() - 0.5) * 8, bz = cz + (rand() - 0.5) * 8;
        E.box(bx, bz, bw, bd, 0, bh, FAMILIES.office, {
          stone: [.09, .075, .12], wash: [.16, .11, .2],
          tonePick: 0, rand0: rand(), rand1: rand(), rand2: rand(), rand3: rand(),
        }, false);
        continue;
      }
      if (rand() < 0.08) continue; // gaps: parks / low lots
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
        const res = building(x, z, w, d, h, type, district, rseed);
        if (rM < 300) nearProps.push({ x, z, top: res.top, w: res.w, d: res.d, r: rand() });
      }
    }
  }

  // ---- merged city mesh + material ----
  const geo = E.build();

  // river plate on the sun side, tinted through the same air shader
  const groundExtent = vistaBlocks * PITCH * 2.1;
  E.flat(-groundExtent, -groundExtent * 0.82, groundExtent, -groundExtent, 0.06, {
    stone: [0.09, 0.1, 0.19], wash: [0.2, 0.22, 0.4],
    rand0: 0.5, rand1: 0.5, rand2: 0.5, rand3: 0.5,
  });

  const cityMat = new THREE.ShaderMaterial({
    name: "City facades",
    uniforms: WORLD_UNIFORMS,
    vertexShader: CITY_VERT,
    fragmentShader: CITY_FRAG,
  });
  const cityMesh = new THREE.Mesh(geo, cityMat);
  cityMesh.frustumCulled = false;

  const group = new THREE.Group();
  group.add(cityMesh);

  // ---- spawn deck: octagonal compass pad on the centre tower ----
  group.add(makeSpawnDeck(spawn.x, spawn.y, spawn.z));

  // ---- roof props (Lambert, fogged) ----
  group.add(buildProps(rand, [...coreProps, ...nearProps]));

  // ---- ground: street grid texture, shaded through the same air model ----
  group.add(makeGround(groundExtent));

  return { group, colliders, attachPoints, coinSpots, spawn, citySize, half, worldU: WORLD_UNIFORMS };
}

// ---- spawn deck ----------------------------------------------------------
function makeSpawnDeck(x, y, z) {
  const g = new THREE.Group();
  const deckTop = y; // deck surface exactly at spawn height
  const R = 11.4;
  const deckGeo = new THREE.CylinderGeometry(R, R * 0.94, 1.2, 8, 1);
  deckGeo.translate(x, deckTop - 0.6, z);
  const sideMat = new THREE.MeshLambertMaterial({ color: 0x6e5a4e });
  const topMat = new THREE.MeshLambertMaterial({ map: compassTexture() });
  const deck = new THREE.Mesh(deckGeo, [sideMat, topMat, sideMat]);
  deck.castShadow = true;
  deck.receiveShadow = true;
  g.add(deck);

  // parapet ring: 8 short rails on the octagon edges
  const rails = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const mx = x + Math.cos(a) * R * 0.96, mz = z + Math.sin(a) * R * 0.96;
    const len = 2 * R * 0.96 * Math.sin(Math.PI / 8);
    const rail = new THREE.BoxGeometry(len, 0.85, 0.4);
    rail.rotateY(-a + Math.PI / 2);
    rail.translate(mx, deckTop + 0.42, mz);
    rails.push(rail);
  }
  const railMesh = new THREE.Mesh(mergeGeos(rails), new THREE.MeshLambertMaterial({ color: 0x9a7a5c }));
  railMesh.castShadow = true;
  g.add(railMesh);
  return g;
}

function compassTexture() {
  const S = 512;
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const ctx = cv.getContext("2d");
  const c = S / 2;
  // slate plate
  ctx.fillStyle = "#4a4652";
  ctx.fillRect(0, 0, S, S);
  // radial segments
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? "#5a5261" : "#524b58";
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.arc(c, c, c, (i / 8) * Math.PI * 2, ((i + 1) / 8) * Math.PI * 2);
    ctx.fill();
  }
  // brass rings
  ctx.strokeStyle = "#d29a54";
  ctx.lineWidth = 10;
  [c * 0.94, c * 0.52, c * 0.2].forEach((r) => {
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.stroke();
  });
  // spokes
  ctx.lineWidth = 6;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * c * 0.2, c + Math.sin(a) * c * 0.2);
    ctx.lineTo(c + Math.cos(a) * c * 0.9, c + Math.sin(a) * c * 0.9);
    ctx.stroke();
  }
  // cardinal letters
  ctx.fillStyle = "#f2c37e";
  ctx.font = "italic 800 44px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("N", c, c * 0.14);
  ctx.fillText("E", c * 1.86, c);
  ctx.fillText("S", c, c * 1.86);
  ctx.fillText("W", c * 0.14, c);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// ---- roof props (instanced) -----------------------------------------------
const _m4 = new THREE.Matrix4();

function buildProps(rand, props) {
  const group = new THREE.Group();
  const tanks = [];
  const acs = [];
  const antennas = [];

  for (const p of props) {
    if (p.w < 8 || p.d < 8) continue;
    if (p.r < 0.5) tanks.push({ x: p.x, y: p.top, z: p.z });
    for (let i = 0; i < 1 + ((p.r * 3) | 0); i++) {
      acs.push({ x: p.x + (rand() - 0.5) * (p.w - 6), y: p.top, z: p.z + (rand() - 0.5) * (p.d - 6) });
    }
    if (p.r > 0.55) antennas.push({ x: p.x, y: p.top, z: p.z });
  }

  if (tanks.length) {
    const geos = [];
    for (const t of tanks) {
      const barrel = new THREE.CylinderGeometry(1.5, 1.6, 2.6, 10);
      barrel.translate(t.x, t.y + 1.9, t.z);
      geos.push(barrel);
      const cone = new THREE.ConeGeometry(1.65, 0.9, 10);
      cone.translate(t.x, t.y + 3.6, t.z);
      geos.push(cone);
    }
    const m = new THREE.Mesh(mergeGeos(geos), new THREE.MeshLambertMaterial({ color: 0x8a5f47 }));
    m.castShadow = true;
    group.add(m);
  }

  if (acs.length) {
    const inst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.4, 1.0, 1.1),
      new THREE.MeshLambertMaterial({ color: 0x7e7e8a }),
      acs.length
    );
    acs.forEach((t, i) => {
      _m4.makeTranslation(t.x, t.y + 0.5, t.z);
      inst.setMatrixAt(i, _m4);
    });
    inst.castShadow = true;
    group.add(inst);
  }

  if (antennas.length) {
    const inst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.06, 0.12, 7, 5),
      new THREE.MeshLambertMaterial({ color: 0x3a3a44 }),
      antennas.length
    );
    antennas.forEach((t, i) => {
      _m4.makeTranslation(t.x, t.y + 3.5, t.z);
      inst.setMatrixAt(i, _m4);
    });
    group.add(inst);
    const beacons = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.22, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xff4455 }),
      antennas.length
    );
    antennas.forEach((t, i) => {
      _m4.makeTranslation(t.x, t.y + 7.05, t.z);
      beacons.setMatrixAt(i, _m4);
    });
    group.add(beacons);
  }

  return group;
}

function mergeGeos(geos) {
  let vCount = 0, iCount = 0;
  for (const g of geos) {
    vCount += g.attributes.position.count;
    iCount += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(vCount * 3);
  const nrm = new Float32Array(vCount * 3);
  const idx = new Uint32Array(iCount);
  let vo = 0, io = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, vo * 3);
    if (g.attributes.normal) nrm.set(g.attributes.normal.array, vo * 3);
    const n = g.attributes.position.count;
    if (g.index) {
      const gi = g.index.array;
      for (let i = 0; i < gi.length; i++) idx[io + i] = gi[i] + vo;
      io += gi.length;
    } else {
      for (let i = 0; i < n; i++) idx[io + i] = vo + i;
      io += n;
    }
    vo += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeVertexNormals();
  return out;
}

// ---- ground: streets shaded through the air model -------------------------
function makeGround(groundExtent) {
  const mat = new THREE.ShaderMaterial({
    name: "Streets",
    uniforms: WORLD_UNIFORMS,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying vec2 vUvG;
      void main() {
        vUvG = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 sun;
      uniform float night;
      varying vec3 vWorld;
      varying vec2 vUvG;
      ${AIR_GLSL}
      uniform sampler2D map;
      void main() {
        vec3 tex = texture2D(map, vUvG).rgb;
        float sunward = .35;
        vec3 lit = tex * (vec3(.20, .22, .36) * 1.1 + vec3(1.0, .55, .30) * sunward * .3);
        // pools of warm street light between the rows
        vec2 cell = fract(vWorld.xz / ${(PITCH.toFixed(1))}) - .5;
        float lamps = smoothstep(.42, .12, length(cell)) * .12;
        lit += vec3(1.0, .62, .3) * lamps;
        gl_FragColor = vec4(air(lit, vWorld), 1.0);
      }
    `,
  });
  mat.uniforms.map = { value: groundTex(groundExtent) };
  const m = new THREE.Mesh(new THREE.PlaneGeometry(groundExtent, groundExtent), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.y = -0.05;
  m.frustumCulled = false;
  return m;
}

function groundTex(groundExtent) {
  const rand = mulberry32(CITY.seed + 17);
  const S = 2048;
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const ctx = cv.getContext("2d");

  ctx.fillStyle = "#2c2838";
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 6000; i++) {
    ctx.fillStyle = `rgba(255,255,255,${rand() * 0.04})`;
    ctx.fillRect(rand() * S, rand() * S, 2, 2);
    ctx.fillStyle = `rgba(8,4,18,${rand() * 0.08})`;
    ctx.fillRect(rand() * S, rand() * S, 2, 2);
  }

  const worldToPx = (v) => ((v + groundExtent / 2) / groundExtent) * S;

  // sidewalk slabs per block
  for (let gx = -CITY.vistaBlocks; gx <= CITY.vistaBlocks; gx++) {
    for (let gz = -CITY.vistaBlocks; gz <= CITY.vistaBlocks; gz++) {
      const x0 = gx * PITCH - CITY.blockSize / 2;
      const z0 = gz * PITCH - CITY.blockSize / 2;
      const shade = 0.16 + rand() * 0.05;
      ctx.fillStyle = `rgba(120,105,130,${shade})`;
      ctx.fillRect(
        worldToPx(x0 - 2.4),
        worldToPx(z0 - 2.4),
        ((CITY.blockSize + 4.8) / groundExtent) * S,
        ((CITY.blockSize + 4.8) / groundExtent) * S
      );
    }
  }

  // warm lane dashes along avenue centres
  ctx.strokeStyle = "rgba(255,205,140,0.5)";
  ctx.lineWidth = Math.max(2, (0.3 / groundExtent) * S);
  ctx.setLineDash([(2.4 / groundExtent) * S, (3.2 / groundExtent) * S]);
  for (let g = -CITY.vistaBlocks; g <= CITY.vistaBlocks; g++) {
    const c = g * PITCH;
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
  tex.anisotropy = 4;
  return tex;
}

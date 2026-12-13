// Procedural canvas textures — original artwork generated at runtime (no external assets).
// Facades aim for the golden-hour reference look: bright warm walls, deep blue-violet
// glass, and glowing warm (with rare cyan) windows baked into an emissive map.
import * as THREE from "three";

/** Seeded PRNG so the city is deterministic per seed. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = Math.imul(t ^ (t >>> 7), 61 | t) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Three distinct building families, all bright enough to catch the sunset:
// warm brick, golden stucco, and a cooler violet-slate for shadow-side variety.
const FACADE_PALETTES = [
  { wall: "#b0806a", wallTop: "#cfa07c", trim: "#7c5448", glass: "#2c3150" },
  { wall: "#c49a72", wallTop: "#e6bc8a", trim: "#8f6a4a", glass: "#333a5c" },
  { wall: "#96869c", wallTop: "#b4a4bd", trim: "#5e5272", glass: "#282d4e" },
];

const WARM_LIGHTS = ["#ffdf9e", "#ffc97a", "#ffe9b8", "#ff9e5e", "#ffd27a"];

/**
 * Window facade textures. One tile = 4 windows wide x 8 floors tall, drawn once,
 * repeated per building via UV scaling on the merged geometry.
 * Returns an array of { map, emissiveMap } — one per palette variant; the
 * emissive map only keeps the "lit" windows so they glow through the dusk.
 */
export function makeFacadeTextures(seed = 7) {
  const variants = [];
  for (let v = 0; v < FACADE_PALETTES.length; v++) {
    variants.push(makeFacadeVariant(FACADE_PALETTES[v], seed + v * 101));
  }
  return variants;
}

function makeFacadeVariant(pal, seed) {
  const rand = mulberry32(seed);
  const W = 512;
  const H = 1024;
  const cols = 4;
  const rows = 8;

  const base = document.createElement("canvas");
  base.width = W;
  base.height = H;
  const bc = base.getContext("2d");

  const emis = document.createElement("canvas");
  emis.width = W;
  emis.height = H;
  const ec = emis.getContext("2d");

  // bright warm wall with a subtle vertical gradient (sun catches the tops)
  bc.fillStyle = pal.wall;
  bc.fillRect(0, 0, W, H);
  const vgrad = bc.createLinearGradient(0, 0, 0, H);
  vgrad.addColorStop(0, pal.wallTop);
  vgrad.addColorStop(0.55, "rgba(255,255,255,0)");
  vgrad.addColorStop(1, "rgba(40,20,40,0.18)");
  bc.fillStyle = vgrad;
  bc.fillRect(0, 0, W, H);

  // grime + speckle
  for (let i = 0; i < 1100; i++) {
    bc.fillStyle = `rgba(60,30,20,${0.03 + rand() * 0.05})`;
    bc.fillRect(rand() * W, rand() * H, 1 + rand() * 3, 1 + rand() * 3);
    bc.fillStyle = `rgba(255,240,220,${0.03 + rand() * 0.04})`;
    bc.fillRect(rand() * W, rand() * H, 1 + rand() * 2, 1 + rand() * 2);
  }

  ec.fillStyle = "#000";
  ec.fillRect(0, 0, W, H);

  const cw = W / cols;
  const ch = H / rows;

  for (let r = 0; r < rows; r++) {
    // floor separation band
    bc.fillStyle = hexA(pal.trim, 0.55);
    bc.fillRect(0, r * ch, W, 3);

    for (let c = 0; c < cols; c++) {
      const pad = cw * 0.26;
      const x = c * cw + pad;
      const y = r * ch + pad * 0.75;
      const w = cw - pad * 2;
      const h = ch - pad * 1.5;

      // glass pane — deep blue-violet with a sunset reflection
      bc.fillStyle = pal.glass;
      bc.fillRect(x, y, w, h);
      const g = bc.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, "rgba(150,175,220,0.4)");
      g.addColorStop(0.45, "rgba(255,150,100,0.28)");
      g.addColorStop(1, "rgba(20,24,44,0.55)");
      bc.fillStyle = g;
      bc.fillRect(x, y, w, h);

      // lit or not
      if (rand() < 0.36) {
        const cyan = rand() < 0.08;
        const col = cyan ? "#a8ecff" : WARM_LIGHTS[(rand() * WARM_LIGHTS.length) | 0];
        const a = 0.6 + rand() * 0.4;
        ec.fillStyle = col;
        ec.globalAlpha = a;
        ec.fillRect(x, y, w, h);
        ec.globalAlpha = 1;
        // interior glow on the base map too
        bc.fillStyle = col;
        bc.globalAlpha = a * 0.85;
        bc.fillRect(x, y, w, h);
        bc.globalAlpha = 1;
        // lamp silhouette inside a few windows
        if (!cyan && rand() < 0.3) {
          bc.fillStyle = "rgba(90,50,30,0.55)";
          bc.fillRect(x + w * 0.15, y + h * 0.55, w * 0.7, h * 0.45);
        }
      }
      // frame
      bc.strokeStyle = "rgba(25,15,30,0.6)";
      bc.lineWidth = 2;
      bc.strokeRect(x, y, w, h);
    }
  }

  const map = new THREE.CanvasTexture(base);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(emis);
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return { map, emissiveMap };
}

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

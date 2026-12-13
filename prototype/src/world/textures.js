// Procedural canvas textures — original artwork generated at runtime (no external assets).
import * as THREE from "three";

/** Seeded PRNG so the city is deterministic per seed. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Window facade texture. One tile = 4 windows wide x 8 floors tall, drawn once,
 * repeated per building via UV scaling on the merged geometry.
 * Returns { map, emissiveMap } — the emissive map only keeps the "lit" windows.
 */
export function makeFacadeTextures(seed = 7) {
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

  // concrete / brick tone
  const tones = ["#3a3a44", "#41414b", "#4a4149", "#35353f", "#464050"];
  bc.fillStyle = tones[(rand() * tones.length) | 0];
  bc.fillRect(0, 0, W, H);
  // subtle noise
  for (let i = 0; i < 900; i++) {
    bc.fillStyle = `rgba(0,0,0,${0.04 + rand() * 0.05})`;
    bc.fillRect(rand() * W, rand() * H, 1 + rand() * 3, 1 + rand() * 3);
    bc.fillStyle = `rgba(255,255,255,${0.02 + rand() * 0.03})`;
    bc.fillRect(rand() * W, rand() * H, 1 + rand() * 3, 1 + rand() * 3);
  }

  ec.fillStyle = "#000";
  ec.fillRect(0, 0, W, H);

  const cw = W / cols;
  const ch = H / rows;
  const warm = ["#ffd27a", "#ffbf5e", "#ffe9a8", "#ff9e5e", "#d9e8ff", "#ffcf8a"];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const pad = cw * 0.18;
      const x = c * cw + pad;
      const y = r * ch + pad * 0.9;
      const w = cw - pad * 2;
      const h = ch - pad * 1.7;

      // glass pane (dark, slightly reflective)
      bc.fillStyle = "#1a1f2c";
      bc.fillRect(x, y, w, h);
      const g = bc.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, "rgba(90,110,150,0.35)");
      g.addColorStop(0.5, "rgba(255,120,90,0.12)");
      g.addColorStop(1, "rgba(20,24,40,0.5)");
      bc.fillStyle = g;
      bc.fillRect(x, y, w, h);

      // lit or not
      if (rand() < 0.44) {
        const col = warm[(rand() * warm.length) | 0];
        const a = 0.55 + rand() * 0.45;
        ec.fillStyle = col;
        ec.globalAlpha = a;
        ec.fillRect(x, y, w, h);
        ec.globalAlpha = 1;
        // interior glow on base map too
        bc.fillStyle = col;
        bc.globalAlpha = a * 0.8;
        bc.fillRect(x, y, w, h);
        bc.globalAlpha = 1;
      }
      // frame
      bc.strokeStyle = "rgba(0,0,0,0.55)";
      bc.lineWidth = 2;
      bc.strokeRect(x, y, w, h);
    }
  }

  const map = new THREE.CanvasTexture(map_seed_unused(base));
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(emis);
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return { map, emissiveMap };
}

function map_seed_unused(c) {
  return c;
}

/** Street-level asphalt texture for the big ground plane (with block sidewalks). */
export function makeGroundTexture(citySize, blockSize, streetW, seed = 11) {
  const rand = mulberry32(seed);
  const S = 2048;
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const ctx = cv.getContext("2d");

  // asphalt
  ctx.fillStyle = "#26242c";
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 4000; i++) {
    ctx.fillStyle = `rgba(255,255,255,${rand() * 0.025})`;
    ctx.fillRect(rand() * S, rand() * S, 2, 2);
    ctx.fillStyle = `rgba(0,0,0,${rand() * 0.06})`;
    ctx.fillRect(rand() * S, rand() * S, 2, 2);
  }

  const worldToPx = (v) => ((v + citySize / 2) / citySize) * S;
  const pitch = blockSize + streetW;
  const sidewalk = 2.4;

  // sidewalk slabs per block
  for (let gx = -Math.floor(citySize / 2 / pitch); gx * pitch < citySize / 2; gx++) {
    for (let gz = -Math.floor(citySize / 2 / pitch); gz * pitch < citySize / 2; gz++) {
      const x0 = gx * pitch - blockSize / 2;
      const z0 = gz * pitch - blockSize / 2;
      ctx.fillStyle = "#39353f";
      ctx.fillRect(
        worldToPx(x0 - sidewalk),
        worldToPx(z0 - sidewalk),
        ((blockSize + sidewalk * 2) / citySize) * S,
        ((blockSize + sidewalk * 2) / citySize) * S
      );
    }
  }

  // lane dashes along street centers
  ctx.strokeStyle = "rgba(255,214,140,0.5)";
  ctx.lineWidth = Math.max(2, (0.25 / citySize) * S);
  ctx.setLineDash([(2.2 / citySize) * S, (2.8 / citySize) * S]);
  for (let g = -Math.floor(citySize / 2 / pitch); g * pitch <= citySize / 2; g++) {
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

// city-pack — procedural rooftop life for the verbatim city.
//
// Everything here is built through the game's own Batch (tt) and material
// factory, so props inherit the exact palette, fog, aerial haze, lamplight
// and bloom of the original. Rooftop candidates come from the collision
// shapes snapshotted at boot (window.__2d5.cityShapes), using the same filter
// the original sway system uses (tag "building", w*d >= 180, h >= 10,
// top >= 44), so props only land on real roofs. Deterministic placement via
// the game's own LCG rng.
//
// No new collision shapes are pushed: the motor snapshots shapes at boot, so
// v1 props are decorative — Carla passes through them rather than standing
// on them (planned for a later revision).
export default async function run({ engine, three, cityShapes }) {
  const { Batch, RNG, Tex, SRGB, DoubleSide } = three;

  const rng = RNG(12045); // deterministic across reloads
  const TAU = Math.PI * 2;

  // ---------- roof candidates ----------
  const topOf = (s) => s.y + s.h * 0.5; // solid y is its centre
  const shapes = cityShapes || engine.shapes;
  const roofs = shapes.filter(
    (s) =>
      s.tag === "building" &&
      s.w * s.d >= 180 &&
      s.h >= 10 &&
      topOf(s) >= 44 &&
      topOf(s) <= 320 && // keep the summit tower clean
      Math.hypot(s.x - 94, s.z - 294) > 70, // and the spawn deck airspace
  );

  // is there a taller mass over (x, z)? (setback roofs must stay clear)
  // Spatial hash: 92k shapes make a linear scan per prop far too slow.
  const CELL = 64;
  const grid = new Map();
  for (const o of shapes) {
    if (o.tag !== "building") continue;
    const x0 = Math.floor((o.x - o.w / 2) / CELL), x1 = Math.floor((o.x + o.w / 2) / CELL);
    const z0 = Math.floor((o.z - o.d / 2) / CELL), z1 = Math.floor((o.z + o.d / 2) / CELL);
    for (let gx = x0; gx <= x1; gx++)
      for (let gz = z0; gz <= z1; gz++) {
        const k = gx + ":" + gz;
        let cell = grid.get(k);
        if (!cell) grid.set(k, (cell = []));
        cell.push(o);
      }
  }
  function higher(x, z, y, pad = 1.4) {
    const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const cell = grid.get(gx + i + ":" + (gz + j));
        if (!cell) continue;
        for (const o of cell) {
          if (topOf(o) <= y + 2) continue;
          if (Math.abs(x - o.x) < o.w / 2 + pad && Math.abs(z - o.z) < o.d / 2 + pad)
            return true;
        }
      }
    return false;
  }

  // ---------- palette (matches the original's weathered city) ----------
  const WOOD = 0x8a5a36,
    WOOD_DARK = 0x5a3a24,
    IRON = 0x2e2a30,
    IRON_LIGHT = 0x4a4440,
    ZINC = 0x8f9498,
    ZINC_DARK = 0x565a5e,
    TANK_BAND = 0x3c2a1c;

  const props = new Batch();
  const attr = (color, kind, glow = 0) => ({ color, kind, glow, ao: 1 });

  // ---------- water towers (one push/pop per tower) ----------
  function waterTower(cx, cz, baseY, yaw) {
    props.push(cx, baseY, cz, yaw);
    for (const [lx, lz] of [
      [1.05, 1.05],
      [-1.05, 1.05],
      [1.05, -1.05],
      [-1.05, -1.05],
    ])
      props.box(lx, 1.7, lz, 0.24, 3.4, 0.24, attr(IRON, "iron"));
    props.box(0, 3.5, 0, 2.7, 0.14, 2.7, attr(WOOD_DARK, "wood")); // deck ring
    const R = 1.85, y0 = 3.6, y1 = 6.9, segs = 8;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * TAU, a1 = ((i + 1) / segs) * TAU;
      props.quad(
        [R * Math.cos(a1), y0, R * Math.sin(a1)],
        [R * Math.cos(a0), y0, R * Math.sin(a0)],
        [R * Math.cos(a0), y1, R * Math.sin(a0)],
        [R * Math.cos(a1), y1, R * Math.sin(a1)],
        attr(WOOD, "wood"),
      );
    }
    for (const yb of [y0 + 0.55, y0 + 1.9, y1 - 0.35]) {
      const R2 = R + 0.06;
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * TAU, a1 = ((i + 1) / segs) * TAU;
        props.quad(
          [R2 * Math.cos(a1), yb - 0.09, R2 * Math.sin(a1)],
          [R2 * Math.cos(a0), yb - 0.09, R2 * Math.sin(a0)],
          [R2 * Math.cos(a0), yb + 0.09, R2 * Math.sin(a0)],
          [R2 * Math.cos(a1), yb + 0.09, R2 * Math.sin(a1)],
          attr(TANK_BAND, "iron"),
        );
      }
    }
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * TAU, a1 = ((i + 1) / segs) * TAU;
      props.tri(
        [R * Math.cos(a1), y1, R * Math.sin(a1)],
        [R * Math.cos(a0), y1, R * Math.sin(a0)],
        [0, y1 + 1.25, 0],
        attr(WOOD_DARK, "wood"),
      );
    }
    props.box(0, y1 + 1.45, 0, 0.14, 0.5, 0.14, attr(IRON, "iron")); // finial
    props.pop();
  }

  // ---------- small clutter ----------
  function vents(cx, cz, baseY, r) {
    const n = 1 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      const ox = (r() - 0.5) * 7, oz = (r() - 0.5) * 7;
      if (higher(cx + ox, cz + oz, baseY)) continue;
      const w = 1.2 + r() * 1.6, d = 1.2 + r() * 1.6, h = 0.8 + r() * 0.9;
      const c = r() < 0.5 ? ZINC : ZINC_DARK;
      props.push(cx + ox, baseY, cz + oz, r() * TAU);
      props.box(0, h / 2, 0, w, h, d, attr(c, r() < 0.5 ? "zinc" : "iron"));
      props.box(0, h + 0.14, 0, w * 0.55, 0.28, d * 0.55, attr(c, "zinc"));
      props.pop();
    }
  }
  function antenna(cx, cz, baseY, r) {
    const h = 6 + r() * 7;
    props.push(cx, baseY, cz, 0);
    props.box(0, h / 2, 0, 0.2, h, 0.2, attr(IRON, "iron"));
    const bars = 1 + Math.floor(r() * 2);
    for (let i = 0; i < bars; i++) {
      const yb = h * (0.4 + 0.25 * i), w = 2.4 - i * 0.8;
      props.box(0, yb, 0, w, 0.09, 0.09, attr(IRON_LIGHT, "iron"));
    }
    props.pop();
  }
  function hatch(cx, cz, baseY, r) {
    props.push(cx, baseY, cz, r() * TAU);
    props.box(0, 0.45, 0, 1.35, 0.9, 1.15, attr(ZINC_DARK, "iron"));
    props.box(0, 0.98, 0, 0.5, 0.16, 0.16, attr(IRON, "iron"));
    props.pop();
  }

  // ---------- billboards ----------
  const SIGN_TEXTS = [
    ["SWIFTS", "deliveries by dusk"],
    ["HOTEL LUMEN", "rooms above the avenue"],
    ["KOPI RADIO", "620 AM — all night"],
    ["THE GLASSHOUSE", "dancing till late"],
    ["SKYLINE DINER", "open 24 hours"],
    ["AVENUE OFF SUPPLY", "rigging • rope • paint"],
  ];
  const signs = [];
  const tall = roofs
    .filter((s) => topOf(s) >= 62 && s.w * s.d >= 420)
    .filter((s) => !higher(s.x, s.z, topOf(s), 2)) // top-most roofs only
    .sort(() => rng() - 0.5)
    .slice(0, 12);
  for (const s of tall) {
    const top = topOf(s);
    // prefer the cardinal side with the most open air beyond the edge
    let best = 0, bestScore = -1;
    for (let k = 0; k < 4; k++) {
      const [ox, oz] = [[1, 0], [0, 1], [-1, 0], [0, -1]][k];
      const px = s.x + ox * (s.w / 2 + 6), pz = s.z + oz * (s.d / 2 + 6);
      const score = (higher(px, pz, top + 6, 2) ? 0 : 10) + rng();
      if (score > bestScore) { bestScore = score; best = k; }
    }
    const yaw = best * (Math.PI / 2);
    const postH = 2.6 + rng() * 1.2;
    const w = 9 + rng() * 5, h = 3.4 + rng() * 2.2;
    props.push(s.x, top, s.z, yaw);
    const half = w / 2 - 0.8;
    props.box(-half, postH / 2, 0, 0.3, postH, 0.3, attr(IRON_LIGHT, "iron"));
    props.box(half, postH / 2, 0, 0.3, postH, 0.3, attr(IRON_LIGHT, "iron"));
    props.box(0, postH + h + 0.25, 0, w + 0.5, 0.3, 0.22, attr(IRON_LIGHT, "iron"));
    props.pop();
    signs.push({ x: s.x, z: s.z, top, yaw, postH, w, h, text: SIGN_TEXTS[signs.length % SIGN_TEXTS.length] });
  }

  // ---------- scatter props (sampled subset, keeps the city believable) ----------
  const sample = roofs.slice().sort(() => rng() - 0.5).slice(0, 900);
  let towers = 0, ventsN = 0, antennas = 0, hatches = 0;
  for (const s of sample) {
    const top = topOf(s);
    if (rng() < 0.42 && s.w * s.d >= 300) {
      const cx = s.x + (rng() - 0.5) * (s.w - 6);
      const cz = s.z + (rng() - 0.5) * (s.d - 6);
      if (!higher(cx, cz, top + 9) && towers < 64) {
        waterTower(cx, cz, top, rng() * TAU);
        towers++;
        continue;
      }
    }
    if (rng() < 0.68) { vents(s.x, s.z, top, rng); ventsN++; }
    if (rng() < 0.24) { antenna(s.x, s.z, top, rng); antennas++; }
    if (rng() < 0.3) { hatch(s.x, s.z, top, rng); hatches++; }
  }

  // flush the plain-prop batch through the game's own factory
  props.build(engine, {
    side: DoubleSide,
    name: "city-pack • rooftop clutter",
    alphaTest: 0.42,
  });

  // ---------- sign panels (card materials with painted canvases) ----------
  async function paintSign([title, caption]) {
    const cv = document.createElement("canvas");
    cv.width = 1024;
    cv.height = 384;
    const g = cv.getContext("2d");
    const navy = g.createLinearGradient(0, 0, 0, 384);
    navy.addColorStop(0, "#221a3e");
    navy.addColorStop(1, "#18152f");
    g.fillStyle = navy;
    g.fillRect(0, 0, 1024, 384);
    const ember = g.createLinearGradient(0, 0, 1024, 0);
    ember.addColorStop(0, "#ff5367");
    ember.addColorStop(0.5, "#ffe998");
    ember.addColorStop(1, "#ff5367");
    g.fillStyle = ember;
    g.fillRect(28, 300, 968, 6);
    g.fillRect(28, 84, 968, 3);
    try { await document.fonts.load('italic 800 128px "Barlow Condensed"'); } catch {}
    g.fillStyle = "#ffe6b8";
    g.font = 'italic 800 150px "Barlow Condensed", "Arial Narrow", sans-serif';
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(title, 512, 176, 940);
    g.fillStyle = "#e8a37c";
    g.font = '500 44px "Barlow", sans-serif';
    g.fillText(caption, 512, 348);
    const tex = new Tex();
    tex.image = cv;
    tex.colorSpace = SRGB;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  }
  const panelBatches = await Promise.all(
    signs.map(async (s, i) => {
      const tex = await paintSign(s.text);
      const b = new Batch();
      const dirX = Math.cos(s.yaw), dirZ = -Math.sin(s.yaw);
      const sideX = -dirZ, sideZ = dirX;
      const yb = s.top + s.postH, yt = yb + s.h;
      const p = (t, u) => [s.x + dirX * 0.2 + sideX * t, u, s.z + dirZ * 0.2 + sideZ * t];
      b.quad(
        p(-s.w / 2, yb), p(s.w / 2, yb), p(s.w / 2, yt), p(-s.w / 2, yt),
        attr(0xffffff, "paint", 1), // glow=1 -> reads as lit signage, feeds bloom
        [[0, 0], [1, 0], [1, 1], [0, 1]],
      );
      b.build(engine, { side: DoubleSide, map: tex, name: `city-pack • sign ${i}` });
      return b;
    }),
  );

  // ---------- street lanterns ----------
  const lampBuildings = roofs
    .filter((s) => Math.hypot(s.x - 94, s.z - 294) < 560)
    .sort(() => rng() - 0.5)
    .slice(0, 8);
  const lamps = new Batch();
  for (const s of lampBuildings) {
    const side = Math.floor(rng() * 4);
    const [ox, oz] = [[1, 0], [0, 1], [-1, 0], [0, -1]][side];
    const lx = s.x + ox * (s.w / 2 + 1.7);
    const lz = s.z + oz * (s.d / 2 + 1.7);
    if (higher(lx, lz, 6, 0.4)) continue; // tucked under a mass — skip
    lamps.push(lx, 0, lz, 0);
    lamps.box(0, 1.75, 0, 0.16, 3.5, 0.16, attr(IRON, "iron"));
    lamps.box(0, 3.6, 0, 0.62, 0.3, 0.62, attr(IRON_LIGHT, "iron"));
    lamps.box(0, 3.42, 0, 0.4, 0.18, 0.4, attr(0xffd9a0, "light", 1));
    lamps.pop();
    engine.light(lx, 3.3, lz, 10.5, 0xffb46a, 0.82);
  }
  lamps.build(engine, { side: DoubleSide, name: "city-pack • lanterns" });

  window.__2d5.pack = {
    roofs: roofs.length, towers, vents: ventsN, antennas, hatches,
    signs: signs.length, panels: panelBatches.length, lamps: lampBuildings.length,
  };
  console.info("[city-pack]", window.__2d5.pack);
}

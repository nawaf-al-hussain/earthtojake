// Engine core — faithful re-implementation of the original's material
// factory (Jnt/t.material), shared uniform set and geometry Batch.
// Everything shader-side is the original code, verbatim.
import * as THREE from "three";
import { Xnt } from "./strokesheet.js";
import { vst } from "./weave.js";
import { Pst } from "./streetlight.js";
import { Rst } from "./boroughlight.js";
import { G, F0, pe, Te, Uy, ie, dm, se1 } from "./three-shim.js";
import { ll, S$, Knt, Z$1 } from "./glsl/common.js";
import { Z } from "./rng.js";

// kind string -> surface index (verbatim Gnt)
export const Gnt = Object.fromEntries(
  "plain brick stone paint iron zinc wood tar glass cloth leaf paper asphalt sand ceramic light"
    .split(" ")
    .map((t, o) => [t, o]),
);

// bE: the original memoizes lazily-built textures per engine; our eat()/nat()
// are built once per engine too.
export function bE(t, f) {
  return f(t);
}

export function createEngine({ renderer, low = false } = {}) {
  // headless-diagnostic switches (?noweave=1 / ?noshadow=1 / ?nostrokes=1)
  const DIAG = new URLSearchParams((typeof location !== "undefined" && location.search) || "");
  const NOWEAVE = DIAG.has("noweave");
  const NOSHADOW = DIAG.has("noshadow");
  const NOSTROKES = DIAG.has("nostrokes");
  const u = {
    time: Uy(0),
    night: Uy(0),
    sun: Uy(new G(0.26, 0.225, -0.94).normalize()),
    focus: Uy(4.65),
    wind: Uy(0.55),
    lit: Uy(1),
    paint: Uy(1),
    sunRay: Uy(new G(0.26, 0.225, -0.94).normalize()),
    dusk: Uy(0),
    vision: Uy(0),
    weave: Uy(NOWEAVE ? null : vst()),
    strokeSheet: { value: NOSTROKES ? null : Xnt() },
    lightCount: { value: 0 },
    lantern: { value: Array.from({ length: 6 }, () => new pe()) },
    flare: { value: Array.from({ length: 6 }, () => new pe()) },
    inkLoad: Uy(0),
    // solar uniforms — declared by the verbatim shadow chunk; filled by solar.js
    solar_active: Uy(0),
    solar_axes: { value: new THREE.Matrix3() },
    solar_skew: Uy((0.225 * 0.26) / -0.94),
    solar_expanded: Uy(false),
    solar_low: Uy(low),
  };

  // ---- lantern lights (verbatim t.light: rank-sorted 6 nearest) ----
  const lights = [];
  const engine = {
    u,
    low,
    renderer,
    shapes: [], // solid() boxes, for the solar bounds (verbatim O$1 input)
    art: {},
    scene: null,
  };

  Rst(engine); // fills u.boroughLight + engine.glow splatter

  engine.light = (x, y, z, radius, color, intensity = 1) => {
    const c = new THREE.Color(color).convertLinearToSRGB();
    lights.push({ p: new G(x, y, z), radius, c, intensity, rank: 0 });
    engine.glow(x, y, z, Math.max(6.1, radius * 1.78), color, intensity * 0.57);
  };

  engine.tickLights = (camPos) => {
    for (const l of lights) l.rank = l.p.distanceToSquared(camPos) / (l.radius + 0.2);
    lights.sort((a, b) => a.rank - b.rank);
    const n = (u.lightCount.value = Math.min(lights.length, 6));
    for (let i = 0; i < n; i++) {
      const { c, intensity, p, radius } = lights[i];
      u.lantern.value[i].set(p.x, p.y, p.z, 1 / (radius * radius));
      u.flare.value[i].set(c.r, c.g, c.b, intensity);
    }
  };

  engine.solid = (x, y, z, w, h, d, { yaw = 0, tag = "building" } = {}) => {
    engine.shapes.push({ x, y, z, w, h, d, yaw, tag });
  };

  // ---- depth material used by the solar cascades ----
  engine.depthMaterial = () =>
    new THREE.MeshDepthMaterial({
      depthPacking: THREE.BasicDepthPacking,
      polygonOffset: true,
      polygonOffsetFactor: 1.52,
      polygonOffsetUnits: 3,
    });

  // ---- material factory (verbatim semantics of t.material, 26946) ----
  const baseFrag = Z$1.replace("/* aerial */", ll).replace("/* shadows */", NOSHADOW ? "" : S$);
  engine.material = ({
    side = THREE.FrontSide,
    map,
    transparent = false,
    depthWrite = !transparent,
    aerial,
    alphaTest = 0.42,
    opacity = 1,
    bendDecl = "",
    bend = "",
    finish = "",
    dynamic = false,
    uniforms = {},
    name = "",
  } = {}) => {
    const defines = {};
    if (dynamic) defines.IN_MOTION = 1;
    if (map) {
      defines.CARD = 1;
      if (transparent) defines.CARD_TRANSPARENT = 1;
      if (map.anisotropy === 1) map.anisotropy = low ? 2 : 4;
    }
    if (u.weave.value) defines.SURFACES = 1;
    return new Te({
      name,
      defines,
      side,
      depthWrite,
      transparent,
      vertexColors: true,
      uniforms: { ...u, card: { value: map }, cutoff: { value: alphaTest }, coverage: { value: opacity }, ...uniforms },
      vertexShader: Knt.replace("/* bend declarations */", bendDecl).replace("/* bend */", bend),
      fragmentShader: (aerial ? Z$1.replace("/* aerial */", aerial).replace("/* shadows */", S$) : baseFrag).replace(
        "/* finish */",
        () => finish,
      ),
    });
  };

  // ---- geometry Batch (verbatim structure of the original chunk builder) ----
  const xb = (dst, o) => (o.isVector3 ? dst.copy(o) : dst.fromArray(o));
  const V = () => new THREE.Vector3();
  const eb = V(), j_ = V(), yU = V(), L71 = V(), Ik = V(), Rk = V();

  class Chunk {
    constructor(count, size) {
      this.count = 0;
      this.size = 0;
      this.pos = new Float32Array(count * 3);
      this.normal = new Int16Array(count * 3);
      this.color = new Float32Array(count * 3);
      this.surface = new Float32Array(count * 3);
      this.uv = new Float32Array(count * 2);
      this.index = new Uint32Array(size);
    }
  }
  const B$1 = (count, size) => new Chunk(count, size);

  class Batch {
    constructor() {
      this._chunks = [];
      this._chunk = null;
      this._count = 0;
      this._size = 0;
      this._transform = null;
      this._reverse = false;
      this._stack = [];
    }
    push(x = 0, y = 0, z = 0, yaw = 0) {
      const slot = (this._stack[this._stack.length] ??= { model: new THREE.Matrix4(), normal: new THREE.Matrix3() });
      const m = slot.model;
      m.makeRotationY(yaw).setPosition(x, y, z);
      slot.normal.getNormalMatrix(m);
      this._transform = slot;
      this._reverse = m.determinant() < 0;
      return this;
    }
    pop() {
      this._stack.length -= 1;
      this._transform = this._stack[this._stack.length - 1] ?? null;
      this._reverse = this._transform?.reverse ?? false;
      return this;
    }
    _reserve(count, size, a) {
      const s = this._chunk;
      if (!s || (s.count + count) * 3 > s.pos.length || s.size + size > s.index.length) {
        const cap = 64 << Math.min(this._chunks.length, 7);
        this._chunk = B$1(Math.max(count, cap), Math.max(size, 3 * cap));
        this._chunks.push(this._chunk);
      }
      let color = a?.color ?? a ?? 16777215;
      if (typeof color === "string") {
        if (color.length === 4) color = "#" + color[1].repeat(2) + color[2].repeat(2) + color[3].repeat(2);
        color = parseInt(color.slice(1), 16);
      }
      if (typeof color === "number") {
        this._r = ((color >> 16) & 255) / 255;
        this._g = ((color >> 8) & 255) / 255;
        this._b = (color & 255) / 255;
      } else {
        this._r = color[0] ?? color.r ?? 1;
        this._g = color[1] ?? color.g ?? 1;
        this._b = color[2] ?? color.b ?? 1;
      }
      this._kind = typeof a?.kind === "number" ? a.kind : (Gnt[a?.kind] ?? 0);
      this._glow = a?.glow ?? 0;
      this._ao = a?.ao ?? 1;
    }
    _normal(o) {
      if (this._transform) o = Rk.copy(o).applyNormalMatrix(this._transform.normal);
      this._nx = Math.round(o.x * 32767);
      this._ny = Math.round(o.y * 32767);
      this._nz = Math.round(o.z * 32767);
    }
    _vertex(o, u, v) {
      const s = this._chunk;
      const i = s.count++;
      this._count++;
      if (this._transform) o = Rk.copy(o).applyMatrix4(this._transform.model);
      s.pos[i * 3] = o.x;
      s.pos[i * 3 + 1] = o.y;
      s.pos[i * 3 + 2] = o.z;
      s.normal[i * 3] = this._nx;
      s.normal[i * 3 + 1] = this._ny;
      s.normal[i * 3 + 2] = this._nz;
      s.uv[i * 2] = u;
      s.uv[i * 2 + 1] = v;
      s.color[i * 3] = this._r;
      s.color[i * 3 + 1] = this._g;
      s.color[i * 3 + 2] = this._b;
      s.surface[i * 3] = this._kind;
      s.surface[i * 3 + 1] = this._glow;
      s.surface[i * 3 + 2] = this._ao;
    }
    _face(a, b, c) {
      const s = this._chunk;
      s.index[s.size++] = a;
      s.index[s.size++] = this._reverse ? c : b;
      s.index[s.size++] = this._reverse ? b : c;
      this._size += 3;
    }
    tri(o, e, n, s, a = [[0, 0], [1, 0], [0, 1]]) {
      this._reserve(3, 3, s);
      xb(eb, o); xb(j_, e); xb(yU, n);
      Ik.subVectors(j_, eb).cross(Rk.subVectors(yU, eb)).normalize();
      this._normal(Ik);
      const i = this._count;
      this._vertex(eb, a[0][0], a[0][1]);
      this._vertex(j_, a[1][0], a[1][1]);
      this._vertex(yU, a[2][0], a[2][1]);
      this._face(i, i + 1, i + 2);
      return this;
    }
    quad(o, e, n, s, a, i = [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      this._reserve(4, 6, a);
      xb(eb, o); xb(j_, e); xb(yU, n); xb(L71, s);
      Ik.subVectors(yU, eb).cross(Rk.subVectors(L71, j_)).normalize();
      this._normal(Ik);
      const k = this._count;
      this._vertex(eb, i[0][0], i[0][1]);
      this._vertex(j_, i[1][0], i[1][1]);
      this._vertex(yU, i[2][0], i[2][1]);
      this._vertex(L71, i[3][0], i[3][1]);
      this._face(k, k + 1, k + 2);
      this._face(k, k + 2, k + 3);
      return this;
    }
    // cuboid used by props (verbatim _cuboid winding)
    box(x, y, z, w, h, d, a) {
      this._reserve(24, 36, a);
      const c = [];
      for (let f = 0; f < 8; f++) {
        c.push(
          new THREE.Vector3(
            x + (f & 1 ? 0.5 : -0.5) * w,
            y + (f & 2 ? 0.5 : -0.5) * h,
            z + (f & 4 ? 0.5 : -0.5) * d,
          ),
        );
      }
      const q = (o, e, n, s) => {
        Ik.subVectors(n, o).cross(Rk.subVectors(s, e)).normalize();
        this._normal(Ik);
        const k = this._count;
        this._vertex(o, 0, 0); this._vertex(e, 1, 0); this._vertex(n, 1, 1); this._vertex(s, 0, 1);
        this._face(k, k + 1, k + 2);
        this._face(k, k + 2, k + 3);
      };
      q(c[4], c[5], c[7], c[6]);
      q(c[1], c[0], c[2], c[3]);
      q(c[0], c[4], c[6], c[2]);
      q(c[5], c[1], c[3], c[7]);
      q(c[6], c[7], c[3], c[2]);
      q(c[0], c[1], c[5], c[4]);
      return this;
    }
    geometry() {
      const g = new THREE.BufferGeometry();
      let vcount = 0, icount = 0;
      for (const c of this._chunks) { vcount += c.count; icount += c.size; }
      const pos = new Float32Array(vcount * 3);
      const normal = new Int16Array(vcount * 3);
      const color = new Float32Array(vcount * 3);
      const surface = new Float32Array(vcount * 3);
      const uv = new Float32Array(vcount * 2);
      const index = new Uint32Array(icount);
      let f = 0, l = 0;
      for (const c of this._chunks) {
        const n = c.count * 3;
        pos.set(c.pos.subarray(0, n), f * 3);
        normal.set(c.normal.subarray(0, n), f * 3);
        color.set(c.color.subarray(0, n), f * 3);
        surface.set(c.surface.subarray(0, n), f * 3);
        uv.set(c.uv.subarray(0, c.count * 2), f * 2);
        index.set(c.index.subarray(0, c.size), l);
        f += c.count;
        l += c.size;
      }
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      g.setAttribute("normal", new THREE.BufferAttribute(normal, 3, true));
      g.setAttribute("color", new THREE.BufferAttribute(color, 3));
      g.setAttribute("surface", new THREE.BufferAttribute(surface, 3));
      g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      g.setIndex(new THREE.BufferAttribute(index, 1));
      return g;
    }
  }

  engine.Batch = Batch;

  // avenue map recorder (verbatim yy1). The original sizes the map to its
  // asymmetric city (z -192..1344); our rebuild is symmetric, so the same
  // 4 m/px recorder covers x/z in [-2044, 2048] with the grid uniform
  // (origin 2048/2046, atlas 1/4096) rederived from the same formulas.
  engine.avenue = (() => {
    const o = 1024, e = 2044, cols = 1024, xoff = 2046;
    const grid = new pe(xoff + 2, e + 2, 1 / (cols * 4), 1 / (o * 4));
    const map = new THREE.DataTexture(new Uint8Array(cols * o * 4), cols, o);
    map.magFilter = map.minFilter = THREE.NearestFilter;
    map.needsUpdate = true;
    function record(m, mass) {
      if (!m) return;
      const points = mass.points;
      const data = map.image.data;
      let lo = 1 / 0, hi = -1 / 0;
      for (let i = 0; i < points.length; i++) {
        const y = points[i][1];
        lo = Math.min(lo, y); hi = Math.max(hi, y);
      }
      const ink = Math.min(255, Math.round((mass.top + 22) * 0.5));
      const row0 = (v) => Math.ceil((v + m.z + e - 2) * 0.25);
      const col0 = (v) => Math.ceil((v + m.x + xoff) * 0.25);
      const top = Math.min(o, row0(hi));
      for (let r = Math.max(0, row0(lo)); r < top; r++) {
        const g = 4 * r - m.z - e + 2;
        let L = 1 / 0, R = -1 / 0, prev = points[points.length - 1];
        for (let i = 0; i < points.length; i++) {
          const k = points[i];
          if (prev[1] > g !== k[1] > g) {
            const x = prev[0] + ((k[0] - prev[0]) * (g - prev[1])) / (k[1] - prev[1]);
            L = Math.min(L, x); R = Math.max(R, x);
          }
          prev = k;
        }
        const right = Math.min(cols, col0(R));
        for (let c = Math.max(0, col0(L)); c < right; c++) {
          const idx = 4 * (cols * r + c);
          if (ink <= data[idx + 3]) continue;
          data[idx] = mass.color >> 16;
          data[idx + 1] = mass.color >> 8;
          data[idx + 2] = mass.color;
          data[idx + 3] = ink;
        }
      }
    }
    return { map, grid, record };
  })();

  engine.streetLight = Pst();

  return engine;
}

import { Xv1, v9, B4 } from "./three-shim.js";
function W$1(t, o, e) {
  const n = (s) => e + Math.sign(s) * (Math.abs(s) < 70 ? Math.abs(s) * 3.2 : 224 + (Math.abs(s) - 70) * 10);
  return Float32Array.from({ length: t }, (s, a) => n(((a + 0.5) / t - 0.5) * o));
}
function LU(t, o) {
  let e = 0,
    n = t.length;
  for (; e < n;) {
    const s = (e + n) >> 1;
    t[s] < o ? (e = s + 1) : (n = s);
  }
  return e;
}
function Rst(t) {
  const o = t.renderer.getContext(),
    e = o.getParameter(o.MAX_3D_TEXTURE_SIZE),
    n = Math.min(e, t.low ? 192 : 304),
    s = Math.min(e, t.low ? 240 : 384),
    a = t.low ? 20 : 29,
    i = new Xv1(new Uint8Array(4 * n * s * a), n, s, a);
  ((i.name = "Shop light"), (i.magFilter = i.minFilter = B4), (i.needsUpdate = !0), (t.u.boroughLight = { value: i }));
  const r = W$1(n, 304, 12),
    c = W$1(s, 384, 84),
    f = Float32Array.from({ length: a }, (d, u) => 17 * Math.expm1(((u + 0.5) * 29) / (8.25 * a)) - 27),
    l = (d) => d * d;
  t.glow = (d, u, h, p, x, m = 1) => {
    const g = i.image.data;
    if (!g || !Number.isFinite(d + u + h + p + m) || p <= 0 || m <= 0) return;
    const M = 1 / (p * p),
      v = ((x >> 16) & 255) / 255,
      y = ((x >> 8) & 255) / 255,
      L = (x & 255) / 255,
      w = v * v,
      k = y * y,
      b = L * L,
      S = LU(r, d - p),
      $ = LU(r, d + p),
      _ = LU(f, u - p),
      T = LU(f, u + p),
      E = LU(c, h - p),
      P = LU(c, h + p);
    for (let A = _; A < T; A++)
      for (let R = E; R < P; R++) {
        const I = M * (l(u - f[A]) + l(h - c[R]));
        if (I >= 1) continue;
        let C = ((A * s + R) * n + S) << 2;
        for (let z = S; z < $; z++, C += 4) {
          const q = I + M * l(d - r[z]);
          if (q >= 1) continue;
          const j = (m * 126 * l(1 - q)) / (1 + 5.4 * q);
          ((g[C] = Math.min(255, g[C] + Math.round(w * j))),
            (g[C + 1] = Math.min(255, g[C + 1] + Math.round(k * j))),
            (g[C + 2] = Math.min(255, g[C + 2] + Math.round(b * j))));
        }
      }
  };
}

export { W$1, LU, Rst };

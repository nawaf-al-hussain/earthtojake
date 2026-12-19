import { ef, B4 } from "./three-shim.js";
function Pst() {
  const e = new Uint8Array(802816);
  let n = 9851023;
  const s = () => ((n = (Math.imul(16807, n) + 1) | 0) >>> 0) / 4294967296,
    a = [0.04, 0.66, 1],
    i = [0.03, 0.21, 1],
    r = [1, 0.11, 0.31],
    c = [0.55, 0.18, 1],
    f = [1, 0.47, 0.19],
    l = [1, 0.31, 0.18];
  function d(p, x, m, g, M, v) {
    const y = 448 * (0.5 + p / 5600),
      L = 448 * (0.5 + x / 5600),
      w = (448 * m) / 5600,
      k = (448 * g) / 5600,
      b = Math.min(448, y + w),
      S = Math.min(448, L + k);
    for (let $ = Math.max(0, Math.floor(L - k)); $ < S; $++) {
      const _ = ($ + 0.5 - L) / k;
      let T = Math.max(0, Math.floor(y - w));
      for (; T < b; T++) {
        const E = (T + 0.5 - y) / w,
          P = E * E + _ * _;
        if (P >= 1) continue;
        const A = (v * 255 * (1 - P) * (1 - P)) / (1 + 1.7 * P),
          R = ($ * 448 + T) * 4;
        for (let I = 0; I < 3; I++) e[R + I] = Math.min(255, e[R + I] + Math.round(A * M[I]));
      }
    }
  }
  (d(193, 122, 339, 427, i, 0.85),
    d(135, 197, 112, 291, a, 1.1),
    d(58, 319, 120, 184, r, 0.76),
    d(-142, 111, 243, 347, c, 0.72),
    d(-275, -31, 241, 195, a, 0.67),
    d(-40, -883, 1092, 546, f, 1.33),
    d(598, -912, 466, 346, f, 0.99),
    d(-130, -773, 204, 261, l, 1.7),
    d(-674, -934, 381, 381, a, 0.55),
    d(1381, 512, 381, 313, r, 0.58),
    d(900, 1053, 583, 461, i, 0.73),
    d(-386, 1471, 347, 474, a, 0.7),
    d(-773, 648, 542, 462, r, 0.49));
  const u = [i, a, c, i, r, f, a, l];
  for (let p = -17; p < 24; p++)
    for (let x = -21; x <= 21; x++) {
      const m = x * 82 + 53,
        g = p * 74 + 35;
      if ((g < -116 && g > -690) || s() < 0.74) continue;
      const M = g < -690 && s() < 0.66 ? f : u[Math.floor(s() * u.length)],
        v = 92 + 111 * s(),
        y = s() < 0.48;
      (d(m, g, v * (y ? 1.27 : 0.66), v * (y ? 0.57 : 1.3), M, 0.18 + 0.74 * s()),
        s() < 0.39 && d(m, g, y ? 93 : 25, y ? 23 : 166, M, 0.62));
    }
  const h = new ef(e, 448, 448);
  return ((h.magFilter = h.minFilter = B4), (h.name = "Street light on haze"), (h.needsUpdate = !0), { value: h });
}

export { Pst };

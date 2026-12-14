import { sH1 } from "./rng.js";
import { ef, v9, wY, Yc, B4, i9, Cb } from "./three-shim.js";
const Ls = 512,
  da1 = Ls - 1,
  fX = (t, o) => (t & da1) + (o & da1) * Ls;
function lX(t, o, e) {
  const n = new Float32Array(o * e),
    s = new Float32Array(Ls * Ls);
  for (let a = 0; a < n.length; a++) n[a] = t() * 2 - 1;
  for (let a = 0; a < Ls; a++) {
    const i = (a * e) / Ls,
      r = Math.floor(i),
      c = r * o,
      f = ((r + 1) % e) * o,
      l = i - r,
      d = l * l * (3 - 2 * l);
    for (let u = 0; u < Ls; u++) {
      const h = (u * o) / Ls,
        p = Math.floor(h),
        x = (p + 1) % o,
        m = n[c + p] * (1 - d) + n[f + p] * d,
        g = n[c + x] * (1 - d) + n[f + x] * d;
      s[a * Ls + u] = m + (g - m) * (h - p);
    }
  }
  return s;
}

function ost() {
  const t = sH1(171308);
  return { pool: lX(t, 7, 9), bloom: lX(t, 21, 24), fleck: lX(t, 87, 97), silk: lX(t, 171, 12), grit: lX(t, Ls, Ls) };
}
function est(t, o, e) {
  const { pool: n, bloom: s, fleck: a, silk: i, grit: r } = o,
    c = sH1(Math.imul(e + 1, 2654435769)),
    f = () => c() * 2 - 1,
    l = (e * 143) & da1,
    d = (e * 269) & da1;
  function u(g, M, v, y, L = 0) {
    for (let w = 0; w < n.length; w++) {
      const k = fX(w + l, Math.floor(w / Ls) + d),
        b = n[k] * 0.76 + s[k] * 0.54 + a[k] * 0.38,
        S = r[k] * L,
        $ = w * 4;
      ((t[$] = 128 + g * b + S),
        (t[$ + 1] = 128 + M * (n[k] * 0.64 - s[k] * 0.95 + i[k] * 0.16)),
        (t[$ + 2] = 128 + v * (b * 0.34 + a[k]) + S * 0.83),
        (t[$ + 3] = 128 + y * (b + i[k] * 0.36) - S));
    }
  }
  function h(g, M, v, y, L, w, k, b, S, $, _ = 0.55) {
    const T = w ? M : g,
      E = w ? g : M,
      P = f() * 0.68,
      A = f() * 0.75,
      R = c() < 0.5 ? -1 : 1,
      I = f() * 0.018 * v;
    let C = 1,
      z = 0,
      q = 0;
    const j = Math.max(1, Math.round(y)) * 0.5;
    for (let Q = -j + 0.5; Q < j; Q++) {
      const D = (Q / j) ** 2;
      (Q === 0.5 - j || c() < 0.46) && ((C = 1 + f() * _ * 0.58), (z = c() * _ * 0.09), (q = c() * _ * 0.32));
      const H = Math.floor((z + D * 0.09 + c() * _ * 0.045) * v + Q * P),
        F = Math.ceil(v * (1 - q - D * 0.17 - c() * _ * 0.14) + Q * A),
        O = (C - D * 0.42) * (0.92 + f() * 0.12);
      for (let N = H; N < F; N++) {
        const U = N / v,
          V = R * (N - v * 0.5),
          K = Math.floor(T + V),
          Y = Math.floor(E + Q + L * V + I * (1 - 4 * (U - 0.5) * (U - 0.5))),
          s1 = w ? fX(Y, K) : fX(K, Y),
          B = O - _ * (U * U * 0.7 + r[s1] * 0.3 + a[s1] * 0.34);
        if (B < 0.18) continue;
        const p1 = 4 * s1;
        ((t[p1] += k * B), (t[p1 + 1] += b * B), (t[p1 + 2] += S * B), (t[p1 + 3] += $ * B));
      }
    }
  }
  function p(g, M, v, y, L, w, k, b, S, $, _) {
    for (let T = 0; T < g; T++) {
      const E = f(),
        P = f();
      h(
        c() * Ls,
        c() * Ls,
        M * (0.4 + c()),
        v * (0.35 + c()),
        y + f() * L,
        w,
        E * k,
        (0.52 * E + P * 0.68) * b,
        (0.8 * E - 0.2 * P) * S,
        P * $,
        _,
      );
    }
  }
  function x(g, M, v, y, L, w, k, b = 0.3) {
    M = Math.floor(M);
    const S = v * (0.35 + 0.62 * c()),
      $ = f() * 0.55;
    for (let _ = -Math.floor(S); _ <= S; _++) {
      const T = v * (1.05 - 0.55 * Math.abs(_ / S)),
        E = Math.floor(g + $ * _ - T * (0.57 + 0.62 * c())),
        P = g + $ * _ + T * (0.5 + 0.51 * c());
      for (let A = E; A < P; A++) {
        const R = fX(A, M + _),
          I = 0.85 + 0.2 * r[R] + 0.18 * a[R],
          C = R * 4;
        if (((t[C] += y * I), (t[C + 1] += L * I), (t[C + 2] += w * I), (t[C + 3] += k * I), _ === -Math.floor(S))) {
          const z = 4 * fX(A, M + _ - 1);
          ((t[z] -= y * b), (t[z + 2] -= w * b));
        }
      }
    }
  }
  function m(g, M, v, y, L, w, k, b) {
    for (let S = 0; S < g; S++) {
      const $ = Math.floor(c() * Ls),
        _ = Math.floor(c() * Ls),
        T = 2 + Math.floor(c() * c() * 18),
        E = 0.35 + c() * 0.7;
      for (let P = 0; P < T; P++) {
        const A = P > 0 ? v * c() : 0,
          R = 0.3 + M * c() ** 2 * (P > 0 ? 0.55 : 1),
          I = E * (c() < 0.23 ? -0.48 : 1);
        x($ + Math.round(f() * A), _ + Math.round(f() * A * 0.65), R, I * y, I * L, I * w, I * k, b);
      }
    }
  }
  return { data: t, ...o, random: c, signed: f, ground: u, pull: h, strokes: p, chip: x, crumble: m };
}
function nst({ data: t, pool: o, bloom: e, fleck: n, silk: s, grit: a, random: i, signed: r, strokes: c, crumble: f }) {
  const u = Ls / 30,
    h = Ls / 10,
    p = [];
  for (let x = 0; x < 30; x++) {
    let m = r();
    const g = (x & 1) * h * 0.5 + r() * 1.3,
      M = [];
    for (let v = 0; v < 10; v++) {
      i() < 0.44 && (m = r());
      const y = r(),
        L = i() ** 3;
      M.push({
        edge: r() * 1.25,
        lean: r() * 0.4,
        tone: 6 + m * 10 + y * 22 + (i() < 0.096 ? r() * 27 : 0),
        heat: m * 36 + r() * 62 + y * 24,
        wear: i() * 0.5,
        tooth: i() ** 2,
        proud: L,
      });
    }
    p.push({ shift: g, course: M });
  }
  for (let x = 0; x < Ls; x++)
    for (let m = 0; m < Ls; m++) {
      const g = x * Ls + m,
        M = 4 * g,
        v = a[g],
        y = n[g] * 0.51 + v * 0.29,
        L = x + 0.5 + y + 0.58 * e[g] + 0.51 * o[g],
        w = Math.floor(L / u),
        { shift: k, course: b } = p[(30 + w) % 30],
        S = L - w * u,
        $ = m + 0.5 + k + 0.57 * s[g] + y * 0.64,
        _ = Math.floor($ / h);
      let T = $ - _ * h,
        E = (_ + 10) % 10;
      T < b[E].edge
        ? ((E = (E + 10 - 1) % 10), (T += h))
        : T >= h + b[(E + 1) % 10].edge && ((E = (E + 1) % 10), (T -= h));
      const P = b[E],
        A = b[(E + 1) % 10],
        R = Math.min(T - P.edge, h - T + A.edge),
        I = S + P.lean * (T / h - 0.5),
        C = u - I,
        z = Math.min(C, I),
        q = Math.max(0, n[g] * 1.28 + v * 0.36 + P.wear - 1.11),
        j = Math.min(z, R, (R + z) * 0.68 - 0.64) - q * 2.7,
        Q = Math.min(1, Math.max(0, (j - P.wear - 0.15) * 1.45)),
        H = C < I && C < 1.7 + P.wear + q && R > 1 ? (12 + P.proud * 54) * (1 + n[g] * 0.54) : 0,
        F = I < 1.85 + P.wear ? 16 + P.proud * 34 : 0,
        O = P.tooth * (s[g] * 14 + v * 5),
        N = P.tone + O + H - F - q * 27,
        U = -39 - F * 0.85 + e[g] * 23 + n[g] * 13;
      ((t[M] = 128 + U + (N - U) * Q + o[g] * 11 + n[g] * 8 + v * 4),
        (t[M + 1] = 128 + P.heat * Q - (1 - Q) * 38 + e[g] * 17),
        (t[M + 2] = 68 + Q * (64 + P.proud * 26 - q * 38) + n[g] * 9 + v * 5),
        (t[M + 3] = 96 + Q * (35 + P.heat * 0.23) - q * 34 - s[g] * 11));
    }
  (c(160, 51, 6, 0.02, 0.07, !1, 24, 40, 13, 17, 0.78),
    c(85, 73, 11, -0.08, 0.16, !0, 17, 36, 8, 19, 0.64),
    f(143, 2.1, 14, -54, -34, -43, -22),
    f(59, 2.6, 11, 60, -48, 22, -36, 0.09));
}
function sst({ ground: t, strokes: o }) {
  (t(5, 13, 3, 12, 1.6), o(93, 98, 26, 0.04, 0.32, !1, 8, 21, 5, 7, 0.52));
}
function ast({ ground: t, strokes: o, crumble: e }) {
  (t(19, 38, 15, 21, 5),
    o(126, 107, 32, -0.055, 0.31, !1, 22, 31, 24, 19, 0.51),
    o(155, 64, 10, -0.28, 0.11, !0, 19, 32, 16, 16, 0.83),
    o(80, 49, 2.4, 0.24, 0.45, !1, 28, 21, 23, 11, 0.32),
    e(309, 3.4, 17, -68, 42, -57, -33),
    e(359, 1.3, 15, 52, -39, 29, 43));
}
function ist({ ground: t, strokes: o, crumble: e }) {
  (t(11, 28, 6, 33, 2),
    o(108, 152, 36, 0.03, 0.17, !0, 17, 35, 13, 33, 0.59),
    o(70, 103, 16, 0.04, 0.03, !0, 13, 26, 9, 21, 0.83),
    o(75, 57, 8, -0.04, 0.41, !1, 19, 30, 13, 36, 0.75),
    e(59, 3.1, 11, -48, 75, -52, -67, 0.64),
    e(35, 1.41, 11, 56, -43, 8, 29));
}
function rst({ ground: t, strokes: o, crumble: e, random: n, signed: s, pull: a, chip: i }) {
  (t(18, 42, 9, 43, 3),
    o(80, 133, 21, 0.025, 0.08, !0, 18, 44, 12, 66, 0.46),
    o(210, 71, 6, -0.08, 0.28, !1, 17, 37, 15, 45, 0.77));
  for (let r = 0; r < 21; r++) {
    const c = n() * Ls,
      f = n() * Ls,
      l = 15 + n() ** 2 * 83,
      d = 1.4 + n() * 3.6;
    a(c, f - l * 0.31, l, d * 3, s() * 0.085, !0, -8, 58, -6, -46, 0.84);
    for (let u = 0; u < l; u++) {
      const h = (1 - u / l) * (0.16 + n() * 0.46);
      h < 0.07 || i(c + 0.8 * s(), f - u, 0.43 + h * d, -21 * h, 53 * h, -12 * h, -39 * h, 0.04);
    }
    i(c, f, d, -58, 109, -64, -97, 0.56);
    for (let u = 0; u < 8; u++) i(c + s() * d * 1.8, f + s() * d * 1.12, d * n() * 0.45, -39, 81, -32, -66, 0.45);
    n() < 0.46 && a(c - 1, f - d, 4 + n() * 8, 1, s() * 0.51, !1, 51, -36, 25, 77, 0.68);
  }
  (o(72, 46, 1.1, 0.42, 0.65, !1, 53, -45, 32, 76, 0.5),
    e(145, 2.1, 13, -57, 85, -45, -84, 0.54),
    e(39, 1.47, 10, 73, -54, 7, 72, 0.14));
}
function cst({ ground: t, strokes: o, crumble: e }) {
  (t(13, 31, 7, 28, 3),
    o(186, 137, 11, -0.015, 0.048, !0, 16, 25, 6, 39, 0.45),
    o(790, 29, 13, -0.28, 0.81, !1, 21, 42, 13, 42, 0.17),
    o(166, 31, 4, -0.62, 0.32, !0, 21, 36, 12, 44, 0.34),
    o(56, 99, 1, 0.35, 0.67, !0, 39, -56, 19, 53, 0.26),
    e(91, 1.6, 8, -43, 59, -33, -58, 0.62));
}
function fst({ data: t, pool: o, bloom: e, silk: n, random: s, signed: a, ground: i, strokes: r, crumble: c }) {
  i(13, 27, 6, 22, 3);
  const f = new Float32Array(o.length);
  for (let l = 0; l < 14; l++) {
    const d = Math.floor(Ls * s()),
      u = Math.floor(Ls * s()),
      h = 15 + s() * 23,
      p = h * (1.65 + s()),
      x = a() * 0.18;
    for (let m = -Math.floor(p); m < p; m++)
      for (let g = -Math.floor(h); g < h; g++) {
        const M = ((d + g) & (Ls - 1)) + Ls * ((u + m) & (Ls - 1)),
          v = g / h - ((x * m) / p) * (1 - (g / h) ** 2),
          y = Math.sqrt(v * v + (m / p) ** 2);
        if (!(y >= 1) && ((f[M] -= h * v * 1.76 * (1 - y) ** 2), y < 0.34)) {
          const L = ((y < 0.13 ? -44 : 0) + Math.cos(y * 42 + n[M]) * 28) * (1 - y / 0.34);
          ((t[4 * M] += L), (t[4 * M + 1] += L * 0.7), (t[4 * M + 2] += L * 0.56));
        }
      }
  }
  for (let l = 0; l < o.length; l++) {
    const d = l % Ls,
      u = d + 7 * o[l] + e[l] * 1.9 + f[l],
      h = Math.floor(u),
      p = n[l - d + (h & (Ls - 1))],
      x = n[l - d + ((h + 1) & (Ls - 1))],
      m = p + (u - h) * (x - p),
      g = 0.5 + 0.5 * Math.cos(u * ((Math.PI * 2 * 33) / Ls) + n[l] * 0.54),
      M = m * 17 + (0.31 - g ** 3) * 22;
    ((t[4 * l] += M), (t[4 * l + 1] -= M * 1.5), (t[4 * l + 2] += M * 1.1), (t[4 * l + 3] += M));
  }
  (r(170, 160, 7, 0, 0.025, !0, 24, 47, 15, 38, 0.67),
    r(424, 93, 1.35, 0, 0.043, !0, 46, 36, 36, 26, 0.32),
    c(62, 1.35, 9, -55, -37, -42, -19));
}
function lst({ ground: t, strokes: o, crumble: e }) {
  (t(17, 39, 14, 56, 6),
    o(123, 110, 31, 0.11, 0.42, !1, 23, 42, 24, 57, 0.61),
    o(142, 61, 13, -0.3, 0.18, !0, 19, 27, 14, 43, 0.68),
    o(133, 46, 2.7, -0.28, 0.6, !1, 27, 41, 23, 41, 0.78),
    e(492, 1.4, 22, 58, 25, 55, 42, 0.31),
    e(185, 2.6, 13, -56, -25, -47, -43, 0.63));
}
function dst({ ground: t, strokes: o, crumble: e }) {
  (t(5, 21, 2, 21, 1.5),
    o(38, 224, 29, 0.51, 0.015, !0, 17, -47, 4, 34, 0.25),
    o(59, 129, 2, 0.51, 0.01, !0, 23, -34, 3, 41, 0.6),
    o(89, 107, 8, -0.01, 0.035, !0, 9, 19, 1, 36, 0.76),
    e(49, 1.1, 19, -27, 21, 3, -63));
}
function ust({ data: t, ground: o, strokes: e }) {
  o(8, 22, 7, 18, 4);
  for (let n = 0; n < Ls; n++)
    for (let s = 0; s < Ls; s++) {
      const a = 4 * (s + n * Ls),
        i = (s - n) & 4 ? s & 3 : n & 3,
        r = i === 0 ? -16 : i === 2 ? 12 : 2;
      ((t[a] += r), (t[a + 2] += r * 1.5), (t[a + 3] += r));
    }
  e(94, 133, 14, -0.14, 0.08, !0, 13, 29, 14, 12, 0.42);
}
function hst({ ground: t, strokes: o, crumble: e }) {
  (t(14, 51, 5, 34, 3),
    o(233, 57, 14, 0.48, 0.28, !0, 24, 54, 15, 49, 0.36),
    o(326, 26, 2, -0.43, 0.23, !1, 23, 41, 17, 42, 0.37),
    e(109, 1.66, 11, 36, 42, 13, 35));
}
function pst({ ground: t, strokes: o, crumble: e }) {
  (t(6, 14, 4, 14, 5),
    o(57, 169, 23, -0.03, 0.45, !1, 8, 17, 4, 14, 0.56),
    o(360, 14, 1, 0, 0.86, !1, 33, 27, 21, 26, 0.38),
    e(99, 1.3, 13, -29, 36, 9, 17));
}
function xst({ ground: t, strokes: o, crumble: e }) {
  (t(16, 35, 17, 51, 12),
    o(171, 118, 23, -0.025, 0.13, !0, 26, 42, 24, 58, 0.72),
    o(156, 57, 8, -0.23, 0.48, !1, 18, 32, 22, 37, 0.62),
    e(1160, 2.3, 24, 54, 43, 53, 44),
    e(786, 1.51, 19, -49, -38, -51, -38));
}
function mst({ ground: t, strokes: o, crumble: e }) {
  (t(12, 38, 16, 22, 9),
    o(164, 74, 24, 0.23, 0.66, !1, 21, 42, 18, 31, 0.67),
    o(109, 92, 21, -0.02, 0.26, !0, 17, 34, 23, 31, 0.72),
    e(542, 2.1, 18, -43, 37, -56, -34, 0.72),
    e(390, 1.34, 15, 43, -32, 41, 19));
}
function gst({ ground: t, strokes: o, crumble: e }) {
  (t(6, 22, 4, 26, 2.4),
    o(91, 131, 23, -0.065, 0.12, !1, 9, 24, 4, 14, 0.38),
    e(51, 1.42, 18, -39, 51, -31, -21, 0.65));
}
function Mst({ data: t }) {
  t.fill(128);
}
const k71 = [sst, nst, ast, ist, rst, cst, fst, lst, dst, ust, hst, pst, xst, mst, gst, Mst];
function vst() {
  const t = Ls * Ls * 4,
    o = new Uint8Array(t * k71.length),
    e = ost();
  k71.forEach((s, a) => {
    const i = new Uint8ClampedArray(o.buffer, a * t, t);
    s(est(i, e, a));
  });
  const n = new wY(o, Ls, Ls, k71.length);
  return (
    (n.wrapS = n.wrapT = Yc),
    (n.magFilter = B4),
    (n.minFilter = i9),
    (n.generateMipmaps = !0),
    (n.anisotropy = 4),
    (n.colorSpace = Cb),
    (n.needsUpdate = !0),
    n
  );
}

export { vst, Ls, da1, fX };

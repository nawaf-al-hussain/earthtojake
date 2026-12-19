import { z0 } from "./three-shim.js";
import { bE } from "./engine.js";
import { dat } from "./dat.js";
const yy1 = (t) => t.avenue; // avenue recorder lives on the engine
const xa1 = {
  home: [1, 2.61, 3.25, 3.8, "brick", 0.44, 0.68, 0.6, 0.59, 0.5, 0.62, 0.49, 0.67],
  mill: [2, 4.71, 4.09, 4.95, "brick", 0.57, 0.69, 0.79, 0.62, 0.71, 0.53, 0.74, 0.71],
  deco: [3, 2.85, 3.95, 5.25, "stone", 0.45, 0.71, 0.66, 0.65, 0.57, 0.75, 0.53, 0.59],
  stack: [4, 3.48, 3.13, 4, "brick", 0.39, 0.63, 0.64, 0.51, 0.48, 0.54, 0.61, 0.64],
  suite: [5, 3.22, 3.49, 4.2, "sand", 0.48, 0.72, 0.74, 0.6, 0.58, 0.57, 0.61, 0.69],
  office: [6, 4.18, 3.98, 4.65, "stone", 0.89, 0.45, 0.95, 0.56, 0.77, 0.72, 0.94, 0.65],
  glass: [7, 2.52, 3.86, 4.85, "iron", 0.93, 0.74, 0.96, 0.87, 0.85, 0.82, 0.96, 0.68],
  arc: [8, 3.65, 4.15, 5.45, "stone", 0.49, 0.73, 0.68, 0.65, 0.58, 0.62, 0.63, 0.74],
  blank: [0, 3.35, 3.64, 4.3, "stone", 0.5, 0.6, 0.5, 0.6, 0.5, 0.6, 0.5, 0.6],
};
function Ly1(t) {
  let o = (t.familySeed ?? t.seed) | 0;
  return (
    (o = Math.imul(o ^ (o >>> 16), 2146121005)),
    (o = Math.imul(o ^ (o >>> 15), 2221713035)),
    (o ^ (o >>> 16)) >>> 0
  );
}
function uat(t, o, e, n, s) {
  if (!e || t.muralRect) return { piers: 0, bands: 0, shaft: -1 };
  const a = (s >>> 22) & 7,
    i = (s >>> 19) & 7,
    r = o === 6 || o === 7,
    c = o === 2,
    f = o === 1;
  let l = n % 3 === 0 ? 3 : n % 4 === 0 && a < 5 ? 4 : 2;
  (c && a < 3 && (l = 1), ((r && a < 4) || (f && a < 6) || n <= 2) && (l = 0));
  let d = r ? 5 + (i % 4) : 3 + (i % 3);
  ((e < 4 || (f && i < 4)) && (d = 0), o === 3 && e > 12 && (d += 2));
  const u = Math.imul(t.seed ^ (s >>> 16), 1284865837) >>> 0,
    h = c ? 0.67 : r ? 0.17 : f ? 0.13 : 0.47;
  let p = -1;
  if (!t.arcWidth && e >= 4 && n >= (c ? 4 : f ? 7 : 5) && u >>> 16 < h * 65536) {
    const x = u & 1 ? 1 : n - 2;
    p = n % 2 && u & 2 ? Math.floor(n * 0.5) : x;
  }
  return { piers: l, bands: d, shaft: p };
}
function EH1({ arches: t, rows: o, bands: e }, n) {
  return t === "course"
    ? n === 0 || n === o - 1 || ((n + 1) % e === 0 && n < o - 2)
    : t === "all" || (t === "attic" && n === o - 1);
}
function T2(t) {
  const { m: o } = t;
  return AH1(t, xa1[o.type] ?? xa1.blank, Ly1(o));
}
function AH1(t, o, e) {
  const { m: n, base: s, top: a } = t,
    [i, r, c, f] = o,
    l = 5 + ((e >>> 24) & 3) * 2,
    d = o[l],
    u = o[l + 1],
    h = n.ground && n.shop,
    p = h ? Math.max(s, -19.05 + f) : s,
    x = h && a - p < 2.45 ? a : p,
    m = h ? x + 19.05 : 0,
    g = t.arcWidth || t.width,
    M = r * (0.9 + (e & 31) * 0.0065),
    v = c * (0.96 + ((e >> 5) & 15) * 0.005),
    y = Math.max(1, Math.min(255, Math.round(t.cols || g / M))),
    L = Math.max(1, Math.min(255, Math.round(n.rows || (a - x) / v))),
    w = g / y,
    k = (a - x) / L,
    b = (w - t.width) * 0.5 - (t.arcOffset || 0),
    $ =
      !i || (t.mural && !t.muralRect) || t.face === !1 || n.face === !1 || w < (i === 7 ? 0.86 : 1.33) || k < 2.15
        ? 0
        : L,
    _ = i === 6 || i === 7,
    T = ((e >> 9) & 15) / 15 - 0.5,
    E = ((e >> 13) & 15) / 15 - 0.5,
    P = 1 - (i === 7 ? 0.5 : 0.75) / Math.max(k, 2.15),
    A = (k * Math.round(255 * Math.min(P, u + E * 0.052))) / 255,
    R = i === 8 ? (1.4 * A) / w : 1,
    I = (w * Math.round(255 * Math.min(R, d + T * (_ ? 0.033 : 0.068)))) / 255,
    C = Math.max(0, Math.min(k - A - 0.44, (k - A) * (i === 7 ? 0.47 : 0.56))),
    { piers: z, bands: q, shaft: j } = uat(t, i, $, y, e),
    Q = $ >= 6 && q > 0 && ($ >= 10 || e & 2),
    D = i === 8 ? (Q ? "course" : "all") : (i === 2 || i === 1) && ((e >> 17) & 3) < 2 ? "attic" : !1;
  return {
    cols: y,
    rows: $,
    w,
    h: k,
    x0: b,
    y0: x,
    ww: I,
    wh: A,
    sill: C,
    ground: m,
    arches: D,
    piers: z,
    bands: q,
    shaft: j,
  };
}
const hat = [11960420, 13079931, 13478800, 11968654, 10056556, 11838868, 11379109, 11961976],
  pat = [14927523, 13943464, 14138276, 12687747, 11773075, 12762037, 9868706, 14730668],
  xat = [3618885, 3485241, 5850181, 3166801, 8675408, 6965584, 4147277, 11249560],
  mat = [4735830, 5726314, 2576474, 8942963, 11240800, 3294549, 3165009, 9409431],
  m_1 = [5319753, 13265216, 3482165, 3568761, 9514309, 15180374],
  g_1 = [8527679, 4269657, 12856896, 2103862, 4599368, 11758699],
  A71 = [10045229, 13803107, 2056289, 11498586, 1262398, 4596786],
  M_1 = [8008262, 1525604, 4631972, 13390399, 4532325, 1340540],
  Jh1 = [3156056, 14652213, 7553108, 2904462, 5054493, 10048820],
  gat = {
    slip: m_1,
    seaport: m_1,
    press: g_1,
    orchestra: g_1,
    college: A71,
    gardens: A71,
    parks: A71,
    garden: M_1,
    battery: M_1,
    mint: Jh1,
    bourse: Jh1,
    royal: [7285064, 10041953, 14257775, 6892439, 3625845, 7877441],
  };
function tp1(t, o, e) {
  const n = (s) => Math.round((1 - e) * ((t >> s) & 255) + e * ((o >> s) & 255));
  return (n(16) << 16) | (n(8) << 8) | n(0);
}
function Oq(t) {
  return IH1(t, Ly1(t));
}
function IH1(t, o) {
  const e = t.type === "mill" || t.type === "home" || t.type === "stack",
    n = (e ? hat : pat)[o >>> 29],
    s = (e ? xat : mat)[(o >>> 24) & 7],
    a = tp1(n, t.color, e ? 0.36 : 0.27),
    i = tp1(s, t.accent ?? t.color, e ? 0.15 : 0.24);
  return { stone: a, metal: i };
}

function Mat() {
  this.array = null;
}
function wU(t, o, e, n) {
  const s = new e(n.length * 4);
  for (let a = 0; a < s.length; a += 4) {
    const i = (a >>> 4) * 4;
    ((s[a] = n[i]), (s[a + 1] = n[i + 1]), (s[a + 2] = n[i + 2]), (s[a + 3] = n[i + 3]));
  }
  (t.setAttribute(o, new z0(s, 4).onUpload(Mat)), (n.length = 0));
}

function RH1(t) {
  const o = bE(t, yy1),
    e = dat(t, o),
    n = [],
    s = [],
    a = [],
    i = [],
    r = [],
    c = [];
  let f, l, d, u, h;
  function p(m, g, M) {
    const { x: v, z: y, nx: L, nz: w, width: k, base: b, top: S, m: $ } = m;
    if ($ !== f) {
      ((f = $), o.record(M, $), (d = xa1[$.type] ?? xa1.blank), (l = Ly1($)), (u = IH1($, l)));
      const u1 = gat[M?.district] ?? Jh1;
      h = tp1(u1[(l >>> 7) % u1.length], $.tar ?? $.color, 0.316);
    }
    const {
        cols: _,
        rows: T,
        w: E,
        h: P,
        y0: A,
        ww: R,
        wh: I,
        sill: C,
        arches: z,
        piers: q,
        bands: j,
        shaft: Q,
      } = AH1(m, d, l),
      { stone: D, metal: H } = u,
      F = z === "attic" || z === "course",
      O = T ? d[0] + (F ? 16 : 0) + (m.muralRect ? 32 : 0) : 0,
      N = m.arcWidth ? l : m.seed,
      U = m.rake?.[0] ?? S,
      V = m.rake?.[1] ?? S,
      K = P ? (U - A) / P : 0,
      Y = P ? (V - A) / P : 0,
      s1 = Math.max(0, Math.ceil(Math.max(K, Y) - 1e-4));
    (n.push(_, s1, Math.round((255 * R) / E), P ? Math.round((255 * I) / P) : 0),
      s.push(
        Math.round(E * 256),
        Math.round((P || S - b) * 256),
        Math.round(C * 256),
        (($.seed & 255) << 8) | (N & 255),
      ),
      a.push(D >> 16, D >> 8, D, O),
      i.push(H >> 16, H >> 8, H, l >>> 18),
      c.push(h >> 16, h >> 8, h, l >>> 11));
    const B = (m.arcOffset || 0) / E,
      p1 = B + k / E,
      x1 = P ? (b - A) / P : -1;
    if (m.muralRect && T) {
      const [u1, c1, d1, Q1] = m.muralRect,
        T1 = (e1) => Math.min(255, Math.max(0, e1));
      r.push(
        T1(Math.floor(B + (u1 + k * 0.5) / E + 1e-4)),
        T1(Math.floor((c1 - A) / P + 1e-4)),
        T1(Math.ceil(B + (d1 + k * 0.5) / E - 1e-4)),
        T1(Math.ceil((Q1 - A) / P - 1e-4)),
      );
    } else
      m.arcWidth && $.round
        ? r.push(
            q,
            j,
            Math.round((255 * (m.arcOffset + 0.5 * k)) / m.arcWidth),
            Math.round((32 * m.arcWidth) / $.round),
          )
        : r.push(q, j, Q + 1, 0);
    const J = w * k * 0.5,
      a1 = -L * k * 0.5;
    g.quad(
      [v - J, b, y - a1],
      [v + J, b, y + a1],
      [v + J, V, y + a1],
      [v - J, U, y - a1],
      { color: $.color, kind: $.kind ?? d[4] },
      [
        [B, x1],
        [p1, x1],
        [p1, Y],
        [B, K],
      ],
    );
  }
  function x(m) {
    f = null;
    const g = m.geometry;
    (wU(g, "bays", Uint8Array, n),
      wU(g, "section", Uint16Array, s),
      wU(g, "limestone", Uint8Array, a),
      wU(g, "sash", Uint8Array, i),
      wU(g, "structure", Uint8Array, r),
      wU(g, "skylineInk", Uint8Array, c));
  }
  return { material: e, wall: p, finish: x };
}

export { xa1, Ly1, uat, EH1, T2, AH1, tp1, IH1, Oq, RH1, wU, Mat, hat, pat, xat, mat, m_1, g_1, A71, M_1, Jh1, gat };

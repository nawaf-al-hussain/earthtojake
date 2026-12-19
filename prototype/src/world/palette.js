// Building families and paint palettes — ported from the original game's
// district system (family tables, stone/metal pairs, skyline wash colours).
// Values are used verbatim so the replica shares the original's palette.

// family: [kind, bayW, floorH, sillH, material, toneA..toneH]
export const FAMILIES = {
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

// brick/stone base + accent palettes (packed 0xRRGGBB ints, original values)
export const BRICK_BASE = [11960420, 13079931, 13478800, 11968654, 10056556, 11838868, 11379109, 11961976];
export const STONE_BASE = [14927523, 13943464, 14138276, 12687747, 11773075, 12762037, 9868706, 14730668];
export const BRICK_ACCENT = [3618885, 3485241, 5850181, 3166801, 8675408, 6965584, 4147277, 11249560];
export const STONE_ACCENT = [4735830, 5726314, 2576474, 8942963, 11240800, 3294549, 3165009, 9409431];

// district wash palettes — the colour a whole neighbourhood is tinted toward
export const DISTRICT_WASH = {
  slip: [5319753, 13265216, 3482165, 3568761, 9514309, 15180374],
  seaport: [5319753, 13265216, 3482165, 3568761, 9514309, 15180374],
  press: [8527679, 4269657, 12856896, 2103862, 4599368, 11758699],
  orchestra: [8527679, 4269657, 12856896, 2103862, 4599368, 11758699],
  college: [10045229, 13803107, 2056289, 11498586, 1262398, 4596786],
  gardens: [10045229, 13803107, 2056289, 11498586, 1262398, 4596786],
  parks: [10045229, 13803107, 2056289, 11498586, 1262398, 4596786],
  garden: [8008262, 1525604, 4631972, 13390399, 4532325, 1340540],
  battery: [8008262, 1525604, 4631972, 13390399, 4532325, 1340540],
  mint: [3156056, 14652213, 7553108, 2904462, 5054493, 10048820],
  bourse: [3156056, 14652213, 7553108, 2904462, 5054493, 10048820],
  royal: [7285064, 10041953, 14257775, 6892439, 3625845, 7877441],
};

export function hashFamily(seed) {
  let o = seed | 0;
  o = Math.imul(o ^ (o >>> 16), 2146121005);
  o = Math.imul(o ^ (o >>> 15), 2221713035);
  return (o ^ (o >>> 16)) >>> 0;
}

export function mixHex(a, b, t) {
  const r = Math.round((1 - t) * ((a >> 16) & 255) + t * ((b >> 16) & 255));
  const g = Math.round((1 - t) * ((a >> 8) & 255) + t * ((b >> 8) & 255));
  const bl = Math.round((1 - t) * (a & 255) + t * (b & 255));
  return (r << 16) | (g << 8) | bl;
}

// stone + metal pair for a building (original IH1 logic, mirrored values)
export function stoneMetal(type, seed, color = 0x888888, accent = color) {
  const brick = type === "mill" || type === "home" || type === "stack";
  const base = (brick ? BRICK_BASE : STONE_BASE)[seed >>> 29];
  const acc = (brick ? BRICK_ACCENT : STONE_ACCENT)[(seed >>> 24) & 7];
  const stone = mixHex(base, color, brick ? 0.36 : 0.27);
  const metal = mixHex(acc, accent, brick ? 0.15 : 0.24);
  return { stone, metal };
}

export function districtWash(district, seed, color = 0x888888) {
  const list = DISTRICT_WASH[district] ?? DISTRICT_WASH.mint;
  return mixHex(list[(seed >>> 7) % list.length], color, 0.316);
}

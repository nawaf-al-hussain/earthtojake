import { K0 } from "./three-shim.js";
function Z(t) {
  let o = t | 0;
  return () => {
    o = (o + 1831565813) | 0;
    let e = Math.imul(o ^ (o >>> 15), o | 1);
    return ((e ^= e + Math.imul(e ^ (e >>> 7), e | 61)), ((e ^ (e >>> 14)) >>> 0) / 4294967296);
  };
}

function sH1(t) {
  return () => ((t ^= t << 13), (t ^= t >>> 17), (t ^= t << 5), (t >>> 0) / 4294967296);
}

export { Z, sH1 };

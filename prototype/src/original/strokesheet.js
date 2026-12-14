import { Z } from "./rng.js";
import { ef, B4, b61, Yc } from "./three-shim.js";
function Xnt() {
  const o = Z(76128),
    e = document.createElement("canvas");
  e.width = e.height = 512;
  const n = e.getContext("2d", { willReadFrequently: !0 }),
    s = new Uint8Array(512 * 512 * 4);
  for (let i = 0; i < 4; i++) {
    ((n.fillStyle = "#808080"), n.fillRect(0, 0, 512, 512));
    const r = [2048, 4360, 5200, 3900][i],
      c = [-0.26, 1.45, -0.88, 0.065][i];
    for (let l = 0; l < r; l++) {
      const d = o() * 512,
        u = o() * 512,
        h = (1 + o() ** 2 * 43) * [1.3, 0.72, 0.68, 1][i],
        p = 1 + o() ** 1.8 * h * [0.43, 0.23, 0.095, 0.18][i],
        x = c + (o() - 0.5) * 0.39,
        m = (o() - 0.5) * 219 + 127;
      n.fillStyle = "rgba(" + m + "," + m + "," + m + "," + (0.22 + o() * 0.66) + ")";
      for (let g = u - h < 0 ? 1 : 0; g >= (u + h > 512 ? -1 : 0); g--)
        for (let M = d - h < 0 ? 1 : 0; M >= (d + h > 512 ? -1 : 0); M--)
          (n.setTransform(Math.cos(x), Math.sin(x), -Math.sin(x), Math.cos(x), d + 512 * M, u + 512 * g),
            n.beginPath(),
            n.moveTo(-h * 0.76, p * 0.18),
            n.lineTo(-h * 0.48, -p * 0.43),
            n.lineTo(h * 0.64, -p * 0.52),
            n.lineTo(h * 0.47, p * 0.09),
            n.lineTo(h * 0.83, p * 0.1),
            n.lineTo(h * 0.2, p * 0.45),
            n.lineTo(-h * 0.49, p * 0.63),
            n.fill());
    }
    n.resetTransform();
    const f = n.getImageData(0, 0, 512, 512).data;
    for (let l = 0; l < s.length; l += 4) s[l + i] = f[l];
  }
  const a = new ef(s, 512, 512);
  return (
    (a.generateMipmaps = !0),
    (a.magFilter = B4),
    (a.minFilter = b61),
    (a.wrapT = a.wrapS = Yc),
    (a.anisotropy = 4),
    (a.needsUpdate = !0),
    a
  );
}

export { Xnt };

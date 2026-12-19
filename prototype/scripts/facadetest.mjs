// Dump facade attribute statistics from the city build (node, no GL needed).
const grad = { addColorStop() {} };
const ctx = () => ({
  fillStyle: "", strokeStyle: "", lineWidth: 1, lineCap: "", lineJoin: "",
  globalAlpha: 1, globalCompositeOperation: "", font: "",
  fillRect() {}, strokeRect() {}, roundRect() {}, beginPath() {}, closePath() {},
  moveTo() {}, lineTo() {}, arc() {}, ellipse() {}, rect() {},
  fill() {}, stroke() {}, clip() {},
  save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
  transform() {}, setTransform() {}, resetTransform() {},
  createLinearGradient: () => grad, createRadialGradient: () => grad,
  getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  putImageData() {}, fillText() {}, strokeText() {}, measureText: () => ({ width: 10 }),
  drawImage() {}, clearRect() {},
});
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: ctx, style: {} }) };
globalThis.Path2D = class {};
globalThis.createImageBitmap = async () => ({ width: 4, height: 4, close() {} });

const { generateCity } = await import("../src/world/city.js");
const { createEngine } = await import("../src/original/engine.js");

const engine = createEngine({ renderer: { capabilities: { maxTextureSize: 4096 }, getContext: () => ({ getParameter: () => 2048, MAX_TEXTURE_SIZE: 3379 }) } });
engine.glow = () => {};
const city = generateCity({ engine });

let wall = null;
city.group.traverse((o) => {
  if (o.isMesh && o.material.name === "Windows above the avenue") wall = o;
});
const g = wall.geometry;
const nVerts = g.attributes.position.count;
const nFaces = nVerts / 4;

// intercept attributes BEFORE onUpload clears them? geometry() already built them;
// the arrays are nulled only after first GPU upload — in node nothing uploads, arrays intact.
const attr = (name) => {
  const a = g.attributes[name];
  return { arr: a.array, item: a.itemSize };
};
const bays = attr("bays"), section = attr("section"), limestone = attr("limestone"),
      sash = attr("sash"), structure = attr("structure"), skyline = attr("skylineInk");

let designHist = {}, rowsHist = {}, nanPos = 0, designZero = 0, rowsZero = 0, muralFaces = 0, archFaces = 0;
for (let f = 0; f < nFaces; f++) {
  const i = f * 4 * 4; // per-face base in the flat array (4 comps per vert, quad = 4 verts)
  const d = limestone.arr[i + 3];      // limestone.w of first vert
  const design = ((d % 32) + 32) % 32;
  const rows = bays.arr[i + 1];
  designHist[design] = (designHist[design] || 0) + 1;
  rowsHist[rows === 0 ? 0 : rows < 4 ? "1-3" : rows < 10 ? "4-9" : rows < 20 ? "10-19" : "20+"] = (rowsHist[rows === 0 ? 0 : rows < 4 ? "1-3" : rows < 10 ? "4-9" : rows < 20 ? "10-19" : "20+"] || 0) + 1;
  if (design < 0.5) designZero++;
  if (rows === 0) rowsZero++;
  if (d >= 32) muralFaces++;
  if ((d % 32) >= 16 && (d % 32) < 32) archFaces++;
}
const pos = g.attributes.position.array;
for (let k = 0; k < pos.length; k++) if (Number.isNaN(pos[k])) nanPos++;
console.log("faces:", nFaces, "verts:", nVerts, "NaN pos:", nanPos);
console.log("design(mod limestone.w,32) histogram:", designHist);
console.log("rows histogram:", rowsHist);
console.log("faces without windows (design 0):", designZero, "rows=0:", rowsZero, "mural-flag faces:", muralFaces, "arch-flag faces:", archFaces);

// sample a few faces from the core (near origin)
function faceAt(f) {
  const i = f * 16;
  return {
    bays: Array.from(bays.arr.slice(i, i + 4)),
    section: Array.from(section.arr.slice(i, i + 8)).map((v) => +(v / 256).toFixed(2)),
    limestone: Array.from(limestone.arr.slice(i, i + 4)),
    sashW: sash.arr[i + 3],
    structure: Array.from(structure.arr.slice(i, i + 4)),
    p0: Array.from(g.attributes.position.array.slice(f * 12, f * 12 + 3)).map((v) => +v.toFixed(1)),
    p2: Array.from(g.attributes.position.array.slice(f * 12 + 6, f * 12 + 9)).map((v) => +v.toFixed(1)),
  };
}
console.log("face 0:", JSON.stringify(faceAt(0)));
console.log("face 500:", JSON.stringify(faceAt(500)));
console.log("face 5000:", JSON.stringify(faceAt(5000)));

// distance distribution: how many faces are within 600m of origin?
let near = 0, mid = 0, far = 0;
for (let f = 0; f < nFaces; f++) {
  const x = g.attributes.position.array[f * 12], z = g.attributes.position.array[f * 12 + 2];
  const r = Math.hypot(x, z);
  if (r < 250) near++; else if (r < 700) mid++; else far++;
}
console.log("face distance buckets: <250m:", near, "250-700:", mid, ">700:", far);

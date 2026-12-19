// minimal 2D-context stub so texture painters survive in node
const grad = { addColorStop() {} };
const ctx = () => ({
  fillStyle: "", strokeStyle: "", lineWidth: 1, lineCap: "", lineJoin: "",
  globalAlpha: 1, globalCompositeOperation: "", font: "",
  fillRect() {}, strokeRect() {}, beginPath() {}, closePath() {},
  moveTo() {}, lineTo() {}, arc() {}, ellipse() {}, rect() {},
  fill() {}, stroke() {}, clip() {},
  save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
  transform() {}, setTransform() {}, resetTransform() {},
  createLinearGradient: () => grad, createRadialGradient: () => grad,
  getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  putImageData() {}, fillText() {}, strokeText() {}, measureText: () => ({ width: 10 }),
  drawImage() {}, clearRect() {},
});
const canvasEl = () => ({ width: 0, height: 0, getContext: ctx, style: {} });
globalThis.document = { createElement: canvasEl };
globalThis.Path2D = class {};
globalThis.createImageBitmap = async () => ({ width: 4, height: 4, close() {} });
const { RH1, T2 } = await import("../src/original/facadeAttrs.js");
const { createEngine } = await import("../src/original/engine.js");

const engine = createEngine({ renderer: { capabilities: { maxTextureSize: 4096 }, getContext: () => ({ getParameter: () => 2048 }) } });
engine.glow = () => {};
const facade = RH1(engine);
const walls = new engine.Batch();
const mass = {
  type: "home", seed: 12345, color: 0x9a9a9a, district: "mint",
  ground: false, shop: false, top: 30,
  points: [[-10, -8], [10, -8], [10, 8], [-10, 8]],
};
const face = { x: 0, z: 8, nx: 1, nz: 0, width: 20, base: 0, top: 30, seed: 999, m: mass };
console.log("T2 layout:", JSON.stringify(T2(face)));
facade.wall(face, walls, mass);
const g = walls.geometry();
const pos = g.attributes.position.array;
let nan = 0;
for (const v of pos) if (Number.isNaN(v)) nan++;
console.log("verts", pos.length / 3, "nan", nan);
console.log("pos sample", pos.slice(0, 12));

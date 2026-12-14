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

const engine = createEngine({ renderer: { capabilities: { maxTextureSize: 4096 }, getContext: () => ({ getParameter: () => 2048 }) } });
engine.glow = () => {};

// catch the first NaN vertex write
const origVertex = engine.Batch.prototype._vertex;
let reported = false;
let quadCalls = 0;
const origQuad = engine.Batch.prototype.quad;
engine.Batch.prototype.quad = function (o, e, n, s2, a, i) {
  quadCalls++;
  if (quadCalls === 1) {
    console.log("first quad args:", JSON.stringify({ o, e, n, s: s2, attr: a, uv: i }));
    console.log(new Error().stack.split("\n").slice(2, 8).join("\n"));
  }
  return origQuad.call(this, o, e, n, s2, a, i);
};
let vertexCalls = 0;
engine.Batch.prototype._vertex = function (o, u, v) {
  vertexCalls++;
  if (vertexCalls === 1) console.log("first _vertex call:", o.x, o.y, o.z, "uv", u, v);
  if (!reported && (Number.isNaN(o.x) || Number.isNaN(o.y) || Number.isNaN(o.z))) {
    reported = true;
    console.log("NaN VERTEX:", o.x, o.y, o.z, "uv", u, v);
    console.log(new Error().stack.split("\n").slice(1, 7).join("\n"));
  }
  return origVertex.call(this, o, u, v);
};


// instrument geometry() merge to find NaN chunks
const origGeom = engine.Batch.prototype.geometry;
engine.Batch.prototype.geometry = function () {
  this._chunks.forEach((c, i) => {
    let nan = 0;
    for (let k = 0; k < c.count * 3; k++) if (Number.isNaN(c.pos[k])) nan++;
    if (i < 2) {
      const first = Array.from(c.pos.slice(0, c.count * 3)).findIndex(Number.isNaN);
      console.log("chunk", i, "count", c.count, "nan", nan, "firstNaNFlat", first,
        "sample", Array.from(c.pos.slice(0, 9)),
        "nearFirst", Array.from(c.pos.slice(Math.max(0, first - 6), first + 3)));
    }
  });
  return origGeom.call(this);
};
const city = generateCity({ engine });
city.group.traverse((o) => {
  if (o.isMesh) {
    const pos = o.geometry.attributes.position.array;
    let nan = 0;
    for (const v of pos) if (Number.isNaN(v)) nan++;
    console.log(o.material.name, "verts", pos.length / 3, "nan", nan);
    if (nan && o.material.name === "Windows above the avenue") {
      const first = Array.from(pos).findIndex(Number.isNaN);
      const v = Math.floor(first / 3);
      console.log("first NaN vertex", v, "axis", first % 3);
      for (const name in o.geometry.attributes) {
        const attr = o.geometry.attributes[name];
        const per = attr.itemSize;
        console.log(" ", name, Array.from(attr.array.slice(v * per, v * per + per)));
      }
    }
  }
});

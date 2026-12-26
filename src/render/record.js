import {DataTexture,DataUtils,NearestFilter,RGBAIntegerFormat,UnsignedIntType} from 'three'
import {free} from './free.js'

// A face of four corners told once. Drawn from vertices, each corner
// carries the face's normal, colour, surface and the fields its material
// reads flat, four times over, in fields the card takes in steps of four
// bytes: 176 bytes a far wall, of which 48 are its own. Told once, the
// face is a record of six texels of four 32-bit numbers, 96 bytes:
//   one for each corner: where it is (three floats, as they were) and its
//     uv (two halves in one number);
//   one for what the four share: the normal's three bytes; the colour's
//     three and the surface's kind; its glow and shade (two halves); the
//     cell of the tile that hides it;
//   one of the material's own fields, eight halves (the walls': bay and
//     house, island/index.js).
// The index stays as it was, so the faces are drawn in the same order and
// the same runs (perf/runs.js): a vertex's number says which face it is of
// and which corner (render/wash.vert, RECORDS), and the shader reads the
// same numbers to the bit. A geometry holds no vertices then, only its
// index and the records, on the card as a texture.
// ROW records to a row of the texture.
export const ROW = 128, TEXELS = 6

// A geometry of faces as records, in place: recorded(geometry, own) where
// own names the material's fields, eight halves between them. Every four
// vertices must be a face whose corners share all but place and uv
// (build.js, Layer.quad); one that is not is left as it is. Returns
// whether it was recorded. Its arrays are let go: nothing else may read them.
export function recorded(geometry,own = []) {
  const {position,normal,color,surface,uv,cell} = geometry.attributes, more = own.map(name => geometry.attributes[name])
  const n = position?.count ?? 0, halves = a => a?.isFloat16BufferAttribute && !a.isInterleavedBufferAttribute
  if (!n || n%4 || !(position.array instanceof Float32Array) || !(normal?.array instanceof Int8Array) || !(color?.array instanceof Uint8Array) ||
    ![surface,uv,...more,...cell ? [cell] : []].every(halves) || more.reduce((sum,a) => sum+a.itemSize,0) !== 8) return false
  const same = (a,i) => { for (let k = 0, size = a.itemSize, v = a.array; k < size; k++) if (v[size*i+k] !== v[size*(i+1)+k] || v[size*i+k] !== v[size*(i+2)+k] || v[size*i+k] !== v[size*(i+3)+k]) return false; return true }
  const shared = [normal,color,surface,...more,...cell ? [cell] : []]
  for (let i = 0; i < n; i += 4) {
    if (!shared.every(a => same(a,i))) return false
    const kind = DataUtils.fromHalfFloat(surface.array[3*i]), at = cell ? DataUtils.fromHalfFloat(cell.array[i]) : 0
    if (!(Number.isInteger(kind) && kind >= 0 && kind <= 255 && Number.isInteger(at) && at >= 0)) return false
  }
  const faces = n/4, data = new Uint32Array(4*TEXELS*ROW*Math.ceil(faces/ROW))
  const place = new Uint32Array(position.array.buffer,position.array.byteOffset,3*n), half = uv.array, shine = surface.array
  const tail = new Uint16Array(8)
  for (let f = 0, o = 0; f < faces; f++, o += 4*TEXELS) {
    const i = 4*f
    for (let c = 0; c < 4; c++) {
      data.set(place.subarray(3*(i+c),3*(i+c)+3),o+4*c)
      data[o+4*c+3] = half[2*(i+c)] | half[2*(i+c)+1] << 16
    }
    data[o+16] = normal.array[3*i] & 255 | (normal.array[3*i+1] & 255) << 8 | (normal.array[3*i+2] & 255) << 16
    data[o+17] = color.array[3*i] | color.array[3*i+1] << 8 | color.array[3*i+2] << 16 | DataUtils.fromHalfFloat(shine[3*i]) << 24
    data[o+18] = shine[3*i+1] | shine[3*i+2] << 16
    data[o+19] = cell ? DataUtils.fromHalfFloat(cell.array[i]) : 0
    let k = 0
    for (const a of more) for (let j = 0; j < a.itemSize; j++) tail[k++] = a.array[a.itemSize*i+j]
    for (let j = 0; j < 4; j++) data[o+20+j] = tail[2*j] | tail[2*j+1] << 16
  }
  // Its bounds, while the corners are at hand.
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  if (!geometry.boundingSphere) geometry.computeBoundingSphere()
  for (const name of Object.keys(geometry.attributes)) {
    free(geometry.attributes[name].array)
    geometry.deleteAttribute(name)
  }
  geometry.userData.records = data
  return true
}

// The bytes a geometry's records hold on the card.
export const weight = geometry => { const r = geometry?.userData.records; return !r ? 0 : r.isTexture ? 16*r.image.width*r.image.height : r.byteLength }

function discard(texture) {
  free(texture.image.data)
  texture.image.data = null
  texture.onUpdate = null
}

// A geometry's records as the texture its material reads them from, made
// the first time it is asked for and let go with the geometry; null for
// a geometry of vertices. The numbers go back as they reach the card.
export function records(geometry) {
  const r = geometry.userData.records
  if (!r || r.isTexture) return r ?? null
  const texture = new DataTexture(r,TEXELS*ROW,r.length/(4*TEXELS*ROW),RGBAIntegerFormat,UnsignedIntType)
  texture.name = 'Faces told once'
  texture.minFilter = texture.magFilter = NearestFilter
  texture.onUpdate = discard
  texture.needsUpdate = true
  geometry.addEventListener('dispose',() => texture.dispose())
  return geometry.userData.records = texture
}
